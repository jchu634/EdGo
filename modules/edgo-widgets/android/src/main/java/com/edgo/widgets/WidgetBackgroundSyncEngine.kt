package com.edgo.widgets

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.util.Log
import java.util.concurrent.Callable
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicBoolean

internal data class WidgetSyncOutcome(
  val executed: Boolean,
  val status: String,
  val syncedCourses: Int,
  val upsertedThreads: Int,
  val newThreadsCount: Int,
  val notified: Boolean,
  val needsRetry: Boolean,
)

internal data class SyncDependencies(
  val nowMs: () -> Long = { System.currentTimeMillis() },
  val nanoTime: () -> Long = { System.nanoTime() },
  val readApiKey: (Context) -> String? = { SecureStoreTokenReader.readApiKey(it) },
  val isConnected: (Context) -> Boolean = { WidgetBackgroundSyncEngine.isNetworkConnected(it) },
  val fetchCourses: (String) -> List<WidgetCourse> = { EdApiClient.fetchCourses(it) },
  val fetchThreads: (String, Int, Int) -> List<ApiThread> = { apiKey, courseId, limit ->
    EdApiClient.fetchThreads(apiKey, courseId, limit)
  },
  val syncCourseThreads: (Context, Int, List<ApiThread>, Long) -> CourseSyncDbResult = { ctx, courseId, threads, now ->
    ThreadsDatabaseHelper.syncCourseThreads(ctx, courseId, threads, now)
  },
  val findSeenOrHiddenThreadIds: (Context, Collection<Int>) -> Set<Int> = { ctx, ids ->
    ThreadsDatabaseHelper.findSeenOrHiddenThreadIds(ctx, ids)
  },
  val postNotification: (Context, List<CourseNewThreads>) -> Boolean = { ctx, discoveries ->
    WidgetNotificationHelper.postNewThreadsNotification(ctx, discoveries)
  },
  val refreshWidgets: (Context, Boolean) -> Unit = { ctx, isSyncing ->
    WidgetUpdater.refreshAllWidgets(ctx, isSyncing)
  },
  val notifyJs: (String, Int, Int, Boolean) -> Unit = { status, synced, newCount, notified ->
    EdGoWidgetsModule.notifyJsSyncCompleted(status, synced, newCount, notified)
  },
  val fastPathTimeoutMs: Long = 8_000L,
  val workerTimeoutMs: Long = 25_000L,
)

private sealed class CourseFetchResult {
  data class Success(val course: WidgetCourse, val threads: List<ApiThread>) : CourseFetchResult()
  data class AccessError(val course: WidgetCourse) : CourseFetchResult()
  data class RetryableError(val course: WidgetCourse) : CourseFetchResult()
  data class FatalError(val course: WidgetCourse) : CourseFetchResult()
}

internal object WidgetBackgroundSyncEngine {
  private const val TAG = "EdGoWidgetSync"
  private const val AUTO_SYNC_DEBOUNCE_MS = 15L * 60L * 1000L
  private const val THREADS_PER_COURSE = 30
  private const val MAX_FALLBACK_ARCHIVED_COURSES = 5

  private val syncInFlight = AtomicBoolean(false)

  fun isSyncRunning(): Boolean = syncInFlight.get()

  fun shouldRunAutoSync(context: Context, nowMs: Long = System.currentTimeMillis()): Boolean {
    if (syncInFlight.get()) return false
    val lastDebounceAt = WidgetPreferences.getLastDebounceAt(context)
    if (lastDebounceAt <= 0L) return true
    return (nowMs - lastDebounceAt) >= AUTO_SYNC_DEBOUNCE_MS
  }

  fun sync(
    context: Context,
    force: Boolean = false,
    isBroadcastFastPath: Boolean = false,
    deps: SyncDependencies = SyncDependencies(),
  ): WidgetSyncOutcome {
    val appContext = context.applicationContext
    val nowMs = deps.nowMs()

    if (!force && !shouldRunAutoSync(appContext, nowMs)) {
      return WidgetSyncOutcome(
        executed = false,
        status = "debounced",
        syncedCourses = 0,
        upsertedThreads = 0,
        newThreadsCount = 0,
        notified = false,
        needsRetry = false,
      )
    }

    if (!syncInFlight.compareAndSet(false, true)) {
      return WidgetSyncOutcome(
        executed = false,
        status = "already_running",
        syncedCourses = 0,
        upsertedThreads = 0,
        newThreadsCount = 0,
        notified = false,
        needsRetry = false,
      )
    }

    val sessionGen = WidgetPreferences.getSessionGeneration(appContext)

    try {
      val apiKey = deps.readApiKey(appContext)
      if (apiKey.isNullOrBlank()) {
        WidgetPreferences.runIfSessionActive(appContext, sessionGen) {
          WidgetPreferences.recordSyncResult(appContext, nowMs, "no_api_key", 0, debounceTimestampMs = null)
        } ?: return sessionInvalidatedOutcome()
        deps.refreshWidgets(appContext, false)
        return WidgetSyncOutcome(
          executed = true,
          status = "no_api_key",
          syncedCourses = 0,
          upsertedThreads = 0,
          newThreadsCount = 0,
          notified = false,
          needsRetry = false,
        )
      }

      if (!deps.isConnected(appContext)) {
        WidgetPreferences.runIfSessionActive(appContext, sessionGen) {
          WidgetPreferences.recordSyncResult(
            appContext,
            WidgetPreferences.getSyncStatus(appContext).lastSyncAt,
            "offline",
            0,
            debounceTimestampMs = null,
          )
        } ?: return sessionInvalidatedOutcome()
        deps.refreshWidgets(appContext, false)
        return WidgetSyncOutcome(
          executed = false,
          status = "offline",
          syncedCourses = 0,
          upsertedThreads = 0,
          newThreadsCount = 0,
          notified = false,
          needsRetry = true,
        )
      }

      val timeoutMs = if (isBroadcastFastPath) deps.fastPathTimeoutMs else deps.workerTimeoutMs
      val deadlineNanos = deps.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeoutMs)

      // Refresh course list within the same deadline budget, falling back to cached courses.
      var courses = WidgetPreferences.runIfSessionActive(appContext, sessionGen) {
        WidgetPreferences.getCourses(appContext)
      } ?: return sessionInvalidatedOutcome()
      var courseFetchTimedOut = false
      var courseFetchRetryableError = false
      val courseExecutor = Executors.newSingleThreadExecutor()
      try {
        val remainingForCoursesNanos = (deadlineNanos - deps.nanoTime()).coerceAtLeast(0L)
        val courseBudgetNanos = if (courses.isNotEmpty() && isBroadcastFastPath) {
          minOf(remainingForCoursesNanos, TimeUnit.MILLISECONDS.toNanos((timeoutMs / 2L).coerceAtLeast(1L)))
        } else {
          remainingForCoursesNanos
        }
        if (courseBudgetNanos > 0L) {
          val courseFuture = courseExecutor.submit(Callable { deps.fetchCourses(apiKey) })
          try {
            val fetched = courseFuture.get(courseBudgetNanos, TimeUnit.NANOSECONDS)
            WidgetPreferences.runIfSessionActive(appContext, sessionGen) {
              WidgetPreferences.saveCourses(appContext, fetched)
            } ?: return sessionInvalidatedOutcome()
            courses = fetched
          } catch (_: TimeoutException) {
            courseFuture.cancel(true)
            courseFetchTimedOut = true
            Log.w(TAG, "Timed out refreshing course list; using cached courses")
          } catch (err: ExecutionException) {
            val cause = err.cause
            if (cause is EdApiException) {
              if (cause.isRetryable) courseFetchRetryableError = true
            } else {
              courseFetchRetryableError = true
            }
            Log.w(TAG, "Failed to refresh course list; using cached courses", cause ?: err)
          } catch (err: Exception) {
            courseFetchRetryableError = true
            Log.w(TAG, "Failed to refresh course list; using cached courses", err)
          }
        } else {
          courseFetchTimedOut = true
        }
      } finally {
        courseExecutor.shutdownNow()
      }

      if (!WidgetPreferences.isSessionActive(appContext, sessionGen)) {
        return sessionInvalidatedOutcome()
      }

      if (courses.isEmpty()) {
        val statusLabel = when {
          courseFetchTimedOut -> "timeout"
          courseFetchRetryableError -> "error"
          else -> "no_courses"
        }
        val shouldRetry = courseFetchTimedOut || courseFetchRetryableError
        WidgetPreferences.runIfSessionActive(appContext, sessionGen) {
          val prevSyncAt = WidgetPreferences.getSyncStatus(appContext).lastSyncAt
          WidgetPreferences.recordSyncResult(
            context = appContext,
            timestampMs = if (shouldRetry) prevSyncAt else nowMs,
            status = statusLabel,
            newThreadsCount = 0,
            debounceTimestampMs = if (shouldRetry) null else nowMs,
          )
        } ?: return sessionInvalidatedOutcome()
        deps.refreshWidgets(appContext, false)
        return WidgetSyncOutcome(
          executed = true,
          status = statusLabel,
          syncedCourses = 0,
          upsertedThreads = 0,
          newThreadsCount = 0,
          notified = false,
          needsRetry = shouldRetry,
        )
      }

      val targetCourses = selectCoursesToSync(appContext, courses)
      val poolSize = targetCourses.size.coerceIn(1, 4)
      val executor = Executors.newFixedThreadPool(poolSize)

      var syncedCount = 0
      var totalUpserted = 0
      var timedOut = false
      var hasRetryableFailure = false
      var schemaNotReady = false
      var dbWriteFailed = false
      val newlyDiscovered = mutableListOf<PendingNotificationThread>()

      try {
        val remainingNanos = deadlineNanos - deps.nanoTime()
        if (remainingNanos <= 0L) {
          timedOut = true
        } else {
          val tasks = targetCourses.map { course ->
            Callable<CourseFetchResult> {
              try {
                val threads = deps.fetchThreads(apiKey, course.id, THREADS_PER_COURSE)
                CourseFetchResult.Success(course, threads)
              } catch (err: EdApiException) {
                when {
                  err.isAccessError -> {
                    Log.w(TAG, "Skipping inaccessible course ${course.id}: ${err.message}")
                    CourseFetchResult.AccessError(course)
                  }
                  err.isRetryable -> {
                    Log.w(TAG, "Retryable API error syncing course ${course.id}: ${err.message}")
                    CourseFetchResult.RetryableError(course)
                  }
                  else -> {
                    Log.e(TAG, "API error syncing course ${course.id}: ${err.message}")
                    CourseFetchResult.FatalError(course)
                  }
                }
              } catch (err: Exception) {
                Log.e(TAG, "Error fetching course ${course.id}", err)
                CourseFetchResult.RetryableError(course)
              }
            }
          }

          val futures = executor.invokeAll(tasks, remainingNanos, TimeUnit.NANOSECONDS)
          for (future in futures) {
            if (future.isCancelled) {
              timedOut = true
              continue
            }
            val result = try {
              future.get()
            } catch (_: Exception) {
              hasRetryableFailure = true
              null
            } ?: continue

            when (result) {
              is CourseFetchResult.Success -> {
                val course = result.course
                val apiThreads = result.threads
                if (apiThreads.isEmpty()) {
                  if (!WidgetPreferences.isSessionActive(appContext, sessionGen)) {
                    return sessionInvalidatedOutcome()
                  }
                  syncedCount += 1
                  continue
                }
                val dbResult = WidgetPreferences.runIfSessionActive(appContext, sessionGen) {
                  deps.syncCourseThreads(appContext, course.id, apiThreads, nowMs)
                } ?: return sessionInvalidatedOutcome()
                when (dbResult.status) {
                  CourseSyncDbStatus.OK -> {
                    syncedCount += 1
                    totalUpserted += dbResult.upsertedCount
                    for (t in dbResult.newThreads) {
                      newlyDiscovered.add(
                        PendingNotificationThread(
                          id = t.id,
                          courseId = course.id,
                          number = t.number,
                          title = t.title,
                          createdAt = t.createdAt,
                        ),
                      )
                    }
                  }
                  CourseSyncDbStatus.SCHEMA_NOT_READY -> {
                    schemaNotReady = true
                  }
                  CourseSyncDbStatus.FAILED -> {
                    dbWriteFailed = true
                  }
                }
              }
              is CourseFetchResult.AccessError -> {
                // Non-retryable per-course permission error; skip quietly.
              }
              is CourseFetchResult.RetryableError -> {
                hasRetryableFailure = true
              }
              is CourseFetchResult.FatalError -> {
                // Non-retryable error (e.g. 401/400).
              }
            }
          }
        }
      } finally {
        executor.shutdownNow()
      }

      val totalNewThreads = newlyDiscovered.size
      val notified = WidgetPreferences.runIfSessionActive(appContext, sessionGen) {
        var didNotify = false
        val notifConfig = WidgetPreferences.getNotificationConfig(appContext)
        if (notifConfig.enabled) {
          if (newlyDiscovered.isNotEmpty()) {
            WidgetPreferences.addPendingNotifications(appContext, newlyDiscovered)
          }
          val allPending = WidgetPreferences.getPendingNotifications(appContext)
          if (allPending.isNotEmpty()) {
            val seenOrHiddenIds = deps.findSeenOrHiddenThreadIds(appContext, allPending.map { it.id })
            if (seenOrHiddenIds.isNotEmpty()) {
              WidgetPreferences.removePendingNotifications(appContext, seenOrHiddenIds)
            }
            val eligiblePending = allPending.filterNot { seenOrHiddenIds.contains(it.id) }
            if (eligiblePending.isNotEmpty()) {
              val lastNotified = WidgetPreferences.getLastNotifiedTimestamp(appContext)
              val completedAt = deps.nowMs()
              if (
                !WidgetPreferences.isNotificationSlotReserved(completedAt) &&
                NotificationPolicy.shouldSendNotification(notifConfig, lastNotified, completedAt)
              ) {
                val courseMap = courses.associateBy { it.id }
                val grouped = eligiblePending
                  .groupBy { it.courseId }
                  .map { (courseId, threads) ->
                    val course = courseMap[courseId] ?: WidgetCourse(courseId, "", "", "active")
                    CourseNewThreads(course, threads)
                  }
                val posted = deps.postNotification(appContext, grouped)
                if (posted) {
                  WidgetPreferences.setLastNotifiedTimestamp(appContext, completedAt)
                  WidgetPreferences.removePendingNotifications(
                    appContext,
                    eligiblePending.map { it.id }.toSet(),
                  )
                  didNotify = true
                }
              }
            }
          }
        } else {
          WidgetPreferences.clearPendingNotifications(appContext)
        }
        didNotify
      } ?: return sessionInvalidatedOutcome()

      val anyTimedOut = timedOut || courseFetchTimedOut
      val anyRetryableFailure = hasRetryableFailure || courseFetchRetryableError
      val needsRetry = anyTimedOut || anyRetryableFailure || dbWriteFailed
      val statusLabel = when {
        syncedCount == 0 && anyTimedOut -> "timeout"
        syncedCount == 0 && schemaNotReady && !dbWriteFailed && !anyRetryableFailure -> "schema_not_ready"
        syncedCount == 0 && dbWriteFailed -> "db_error"
        syncedCount == 0 -> "error"
        anyTimedOut -> "partial_timeout"
        anyRetryableFailure || dbWriteFailed || schemaNotReady -> "partial_error"
        else -> "ok"
      }

      WidgetPreferences.runIfSessionActive(appContext, sessionGen) {
        val completedAt = deps.nowMs()
        val prevSyncAt = WidgetPreferences.getSyncStatus(appContext).lastSyncAt
        val recordedSyncAt = if (syncedCount > 0) completedAt else prevSyncAt
        val debounceTs = if (!needsRetry && !schemaNotReady) completedAt else null

        WidgetPreferences.recordSyncResult(
          context = appContext,
          timestampMs = recordedSyncAt,
          status = statusLabel,
          newThreadsCount = totalNewThreads,
          debounceTimestampMs = debounceTs,
        )
      } ?: return sessionInvalidatedOutcome()

      deps.refreshWidgets(appContext, false)
      deps.notifyJs(statusLabel, syncedCount, totalNewThreads, notified)

      return WidgetSyncOutcome(
        executed = true,
        status = statusLabel,
        syncedCourses = syncedCount,
        upsertedThreads = totalUpserted,
        newThreadsCount = totalNewThreads,
        notified = notified,
        needsRetry = needsRetry,
      )
    } catch (err: Exception) {
      Log.e(TAG, "Background sync failed", err)
      WidgetPreferences.runIfSessionActive(appContext, sessionGen) {
        WidgetPreferences.recordSyncResult(
          appContext,
          WidgetPreferences.getSyncStatus(appContext).lastSyncAt,
          "error: ${err.message ?: err.javaClass.simpleName}",
          0,
          debounceTimestampMs = null,
        )
      } ?: return sessionInvalidatedOutcome()
      deps.refreshWidgets(appContext, false)
      return WidgetSyncOutcome(
        executed = true,
        status = "error",
        syncedCourses = 0,
        upsertedThreads = 0,
        newThreadsCount = 0,
        notified = false,
        needsRetry = true,
      )
    } finally {
      syncInFlight.set(false)
    }
  }

  private fun sessionInvalidatedOutcome() = WidgetSyncOutcome(
    executed = false,
    status = "session_invalidated",
    syncedCourses = 0,
    upsertedThreads = 0,
    newThreadsCount = 0,
    notified = false,
    needsRetry = false,
  )

  private fun selectCoursesToSync(
    context: Context,
    allCourses: List<WidgetCourse>,
  ): List<WidgetCourse> {
    val pinnedIds = WidgetPreferences.getAllPinnedCourseIds(context)
    val active = allCourses.filter { it.status != "archived" }
    val pinnedArchived = allCourses.filter { it.status == "archived" && pinnedIds.contains(it.id) }
    val combined = (active + pinnedArchived).distinctBy { it.id }
    if (combined.isNotEmpty()) return combined
    return allCourses.take(MAX_FALLBACK_ARCHIVED_COURSES)
  }

  internal fun isNetworkConnected(context: Context): Boolean {
    return try {
      val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        ?: return true
      val activeNetwork = cm.activeNetwork ?: return false
      val caps = cm.getNetworkCapabilities(activeNetwork) ?: return false
      caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    } catch (_: Exception) {
      true
    }
  }
}
