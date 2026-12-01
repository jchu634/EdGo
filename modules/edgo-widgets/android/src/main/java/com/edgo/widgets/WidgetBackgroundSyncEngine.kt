package com.edgo.widgets

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.util.Log
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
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

internal object WidgetBackgroundSyncEngine {
  private const val TAG = "EdGoWidgetSync"
  private const val AUTO_SYNC_DEBOUNCE_MS = 15L * 60L * 1000L
  private const val THREADS_PER_COURSE = 30
  private const val MAX_FALLBACK_ARCHIVED_COURSES = 5
  private const val FAST_PATH_TIMEOUT_SECONDS = 8L
  private const val WORKER_TIMEOUT_SECONDS = 25L

  private val syncInFlight = AtomicBoolean(false)

  fun isSyncRunning(): Boolean = syncInFlight.get()

  fun shouldRunAutoSync(context: Context, nowMs: Long = System.currentTimeMillis()): Boolean {
    if (syncInFlight.get()) return false
    val status = WidgetPreferences.getSyncStatus(context)
    if (status.lastSyncAt <= 0L) return true
    return (nowMs - status.lastSyncAt) >= AUTO_SYNC_DEBOUNCE_MS
  }

  fun sync(
    context: Context,
    force: Boolean = false,
    isBroadcastFastPath: Boolean = false,
  ): WidgetSyncOutcome {
    val appContext = context.applicationContext
    val nowMs = System.currentTimeMillis()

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

    try {
      val apiKey = SecureStoreTokenReader.readApiKey(appContext)
      if (apiKey.isNullOrBlank()) {
        WidgetPreferences.recordSyncResult(appContext, nowMs, "no_api_key", 0)
        WidgetUpdater.refreshAllWidgets(appContext)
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

      if (!isNetworkConnected(appContext)) {
        WidgetPreferences.recordSyncResult(appContext, WidgetPreferences.getSyncStatus(appContext).lastSyncAt, "offline", 0)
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

      // Refresh course list when possible, falling back to cached courses
      var courses = WidgetPreferences.getCourses(appContext)
      try {
        val fetched = EdApiClient.fetchCourses(apiKey)
        if (fetched.isNotEmpty()) {
          WidgetPreferences.saveCourses(appContext, fetched)
          courses = fetched
        }
      } catch (err: Exception) {
        Log.w(TAG, "Failed to refresh course list; using cached courses", err)
      }

      if (courses.isEmpty()) {
        WidgetPreferences.recordSyncResult(appContext, nowMs, "no_courses", 0)
        WidgetUpdater.refreshAllWidgets(appContext)
        return WidgetSyncOutcome(
          executed = true,
          status = "no_courses",
          syncedCourses = 0,
          upsertedThreads = 0,
          newThreadsCount = 0,
          notified = false,
          needsRetry = false,
        )
      }

      val targetCourses = selectCoursesToSync(appContext, courses)
      val timeoutSeconds = if (isBroadcastFastPath) FAST_PATH_TIMEOUT_SECONDS else WORKER_TIMEOUT_SECONDS
      val poolSize = targetCourses.size.coerceIn(1, 4)
      val executor = Executors.newFixedThreadPool(poolSize)

      var syncedCount = 0
      var totalUpserted = 0
      var timedOut = false
      val discoveries = mutableListOf<CourseNewThreads>()

      try {
        val tasks = targetCourses.map { course ->
          Callable<Pair<WidgetCourse, List<ApiThread>?>> {
            try {
              val threads = EdApiClient.fetchThreads(apiKey, course.id, THREADS_PER_COURSE)
              course to threads
            } catch (err: EdApiException) {
              if (err.isAccessError) {
                Log.w(TAG, "Skipping inaccessible course ${course.id}: ${err.message}")
              } else {
                Log.e(TAG, "API error syncing course ${course.id}: ${err.message}")
              }
              course to null
            } catch (err: Exception) {
              Log.e(TAG, "Error fetching course ${course.id}", err)
              course to null
            }
          }
        }

        val futures = executor.invokeAll(tasks, timeoutSeconds, TimeUnit.SECONDS)
        for (future in futures) {
          if (future.isCancelled) {
            timedOut = true
            continue
          }
          val result = try {
            future.get()
          } catch (_: Exception) {
            null
          } ?: continue

          val (course, apiThreads) = result
          if (apiThreads == null) continue

          syncedCount += 1
          if (apiThreads.isEmpty()) continue

          val dbResult = ThreadsDatabaseHelper.syncCourseThreads(
            context = appContext,
            courseId = course.id,
            apiThreads = apiThreads,
            nowMs = nowMs,
          )
          totalUpserted += dbResult.upsertedCount
          if (dbResult.newThreads.isNotEmpty()) {
            discoveries.add(CourseNewThreads(course, dbResult.newThreads))
          }
        }
      } finally {
        executor.shutdownNow()
      }

      val totalNewThreads = discoveries.sumOf { it.threads.size }
      var notified = false

      if (totalNewThreads > 0) {
        val notifConfig = WidgetPreferences.getNotificationConfig(appContext)
        val lastNotified = WidgetPreferences.getLastNotifiedTimestamp(appContext)
        val completedAt = System.currentTimeMillis()
        if (NotificationPolicy.shouldSendNotification(notifConfig, lastNotified, completedAt)) {
          val posted = WidgetNotificationHelper.postNewThreadsNotification(appContext, discoveries)
          if (posted) {
            WidgetPreferences.setLastNotifiedTimestamp(appContext, completedAt)
            notified = true
          }
        }
      }

      val statusLabel = when {
        syncedCount == 0 && timedOut -> "timeout"
        syncedCount == 0 -> "error"
        timedOut -> "partial_timeout"
        else -> "ok"
      }

      WidgetPreferences.recordSyncResult(
        context = appContext,
        timestampMs = System.currentTimeMillis(),
        status = statusLabel,
        newThreadsCount = totalNewThreads,
      )

      WidgetUpdater.refreshAllWidgets(appContext)
      EdGoWidgetsModule.notifyJsSyncCompleted(
        status = statusLabel,
        syncedCourses = syncedCount,
        newThreadsCount = totalNewThreads,
        notified = notified,
      )

      return WidgetSyncOutcome(
        executed = true,
        status = statusLabel,
        syncedCourses = syncedCount,
        upsertedThreads = totalUpserted,
        newThreadsCount = totalNewThreads,
        notified = notified,
        needsRetry = timedOut,
      )
    } catch (err: Exception) {
      Log.e(TAG, "Background sync failed", err)
      WidgetPreferences.recordSyncResult(
        appContext,
        WidgetPreferences.getSyncStatus(appContext).lastSyncAt,
        "error: ${err.message ?: err.javaClass.simpleName}",
        0,
      )
      WidgetUpdater.refreshAllWidgets(appContext)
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

  private fun isNetworkConnected(context: Context): Boolean {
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
