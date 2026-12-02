package com.edgo.widgets

import android.content.Context
import android.content.ContextWrapper
import android.content.SharedPreferences
import android.database.sqlite.SQLiteDatabase
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.io.File
import java.io.IOException
import java.util.Calendar
import java.util.TimeZone

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class WidgetBackgroundSyncEngineTest {

  private lateinit var context: Context

  @Before
  fun setUp() {
    context = RuntimeEnvironment.getApplication()
    WidgetPreferences.clearUserSessionData(context)
    WidgetPreferences.saveNotificationConfig(
      context,
      NotificationConfig(
        enabled = true,
        frequency = "hourly",
        sleepHoursEnabled = true,
        sleepHoursStart = 23,
        sleepHoursEnd = 6,
      ),
    )
  }

  private fun sampleThread(
    id: Int,
    courseId: Int,
    number: Int,
    title: String,
    createdAt: String = "2026-05-10T11:55:00Z",
  ) = ApiThread(
    id = id,
    courseId = courseId,
    title = title,
    number = number,
    userId = 1,
    type = "question",
    content = "<document/>",
    document = "",
    category = "General",
    subcategory = "",
    subsubcategory = "",
    starCount = 0,
    viewCount = 10,
    voteCount = 1,
    replyCount = 2,
    isPinned = false,
    isAnswered = false,
    isStudentAnswered = false,
    isStaffAnswered = false,
    isAnonymous = false,
    isStarred = false,
    isVoted = false,
    isSeen = false,
    userJson = null,
    createdAt = createdAt,
    updatedAt = null,
  )

  private fun createMigratedAppDb() {
    val dbFile = ThreadsDatabaseHelper.getDatabaseFile(context)
    dbFile.parentFile?.mkdirs()
    if (dbFile.exists()) dbFile.delete()
    val db = SQLiteDatabase.openOrCreateDatabase(dbFile, null)
    try {
      db.execSQL(
        """
        CREATE TABLE `threads` (
          `id` integer PRIMARY KEY NOT NULL,
          `course_id` integer NOT NULL,
          `title` text NOT NULL,
          `number` integer NOT NULL,
          `user_id` integer NOT NULL,
          `type` text NOT NULL,
          `content` text NOT NULL,
          `document` text DEFAULT '' NOT NULL,
          `category` text DEFAULT '' NOT NULL,
          `subcategory` text DEFAULT '' NOT NULL,
          `subsubcategory` text DEFAULT '' NOT NULL,
          `star_count` integer DEFAULT 0 NOT NULL,
          `view_count` integer DEFAULT 0 NOT NULL,
          `vote_count` integer DEFAULT 0 NOT NULL,
          `reply_count` integer DEFAULT 0 NOT NULL,
          `is_pinned` integer DEFAULT false NOT NULL,
          `is_answered` integer DEFAULT false NOT NULL,
          `is_student_answered` integer DEFAULT false NOT NULL,
          `is_staff_answered` integer DEFAULT false NOT NULL,
          `is_anonymous` integer DEFAULT false NOT NULL,
          `user` text,
          `created_at` text NOT NULL DEFAULT '',
          `updated_at` text,
          `is_starred` integer DEFAULT false NOT NULL,
          `is_voted` integer DEFAULT false NOT NULL,
          `is_seen` integer DEFAULT false NOT NULL,
          `is_hidden` integer DEFAULT false NOT NULL
        );
        """.trimIndent(),
      )
    } finally {
      db.close()
    }
  }

  private fun localTime(hour: Int, minute: Int = 0): Long {
    val cal = Calendar.getInstance(TimeZone.getDefault()).apply {
      set(Calendar.YEAR, 2026)
      set(Calendar.MONTH, Calendar.MAY)
      set(Calendar.DAY_OF_MONTH, 10)
      set(Calendar.HOUR_OF_DAY, hour)
      set(Calendar.MINUTE, minute)
      set(Calendar.SECOND, 0)
      set(Calendar.MILLISECOND, 0)
    }
    return cal.timeInMillis
  }

  @Test
  fun offlineReturnRefreshesWidgetsToClearSyncingState() {
    val refreshCalls = mutableListOf<Boolean>()
    val outcome = WidgetBackgroundSyncEngine.sync(
      context = context,
      force = true,
      isBroadcastFastPath = true,
      deps = SyncDependencies(
        readApiKey = { "test-key" },
        isConnected = { false },
        refreshWidgets = { _, isSyncing -> refreshCalls.add(isSyncing) },
      ),
    )

    assertEquals("offline", outcome.status)
    assertTrue(outcome.needsRetry)
    assertEquals(listOf(false), refreshCalls)
  }

  @Test
  fun timeoutDoesNotDebounceAutomaticFallbackRetry() {
    val courseA = WidgetCourse(101, "CS101", "Intro CS", "active")
    val courseB = WidgetCourse(102, "CS102", "Systems", "active")
    WidgetPreferences.saveCourses(context, listOf(courseA, courseB))

    val baseNow = localTime(12, 0)
    val fastPathOutcome = WidgetBackgroundSyncEngine.sync(
      context = context,
      force = false,
      isBroadcastFastPath = true,
      deps = SyncDependencies(
        nowMs = { baseNow },
        readApiKey = { "test-key" },
        isConnected = { true },
        fetchCourses = { listOf(courseA, courseB) },
        fetchThreads = { _, courseId, _ ->
          if (courseId == 102) {
            Thread.sleep(400)
          }
          listOf(sampleThread(courseId * 10, courseId, 1, "Thread $courseId"))
        },
        syncCourseThreads = { _, _, threads, _ ->
          CourseSyncDbResult(threads.size, emptyList(), CourseSyncDbStatus.OK)
        },
        refreshWidgets = { _, _ -> },
        notifyJs = { _, _, _, _ -> },
        fastPathTimeoutMs = 100L,
      ),
    )

    assertTrue(fastPathOutcome.needsRetry)
    assertTrue(fastPathOutcome.status == "partial_timeout" || fastPathOutcome.status == "timeout")

    // Automatic fallback (force = false) 5 seconds later must NOT be debounced
    val fallbackOutcome = WidgetBackgroundSyncEngine.sync(
      context = context,
      force = false,
      isBroadcastFastPath = false,
      deps = SyncDependencies(
        nowMs = { baseNow + 5_000L },
        readApiKey = { "test-key" },
        isConnected = { true },
        fetchCourses = { listOf(courseA, courseB) },
        fetchThreads = { _, courseId, _ ->
          listOf(sampleThread(courseId * 10, courseId, 1, "Thread $courseId"))
        },
        syncCourseThreads = { _, _, threads, _ ->
          CourseSyncDbResult(threads.size, emptyList(), CourseSyncDbStatus.OK)
        },
        refreshWidgets = { _, _ -> },
        notifyJs = { _, _, _, _ -> },
      ),
    )

    assertTrue(fallbackOutcome.executed)
    assertEquals("ok", fallbackOutcome.status)
    assertEquals(2, fallbackOutcome.syncedCourses)
    assertFalse(fallbackOutcome.needsRetry)

    // Subsequent auto-sync 1 minute later IS debounced after full success
    val debounced = WidgetBackgroundSyncEngine.sync(
      context = context,
      force = false,
      isBroadcastFastPath = true,
      deps = SyncDependencies(
        nowMs = { baseNow + 65_000L },
        readApiKey = { "test-key" },
        isConnected = { true },
        refreshWidgets = { _, _ -> },
      ),
    )
    assertFalse(debounced.executed)
    assertEquals("debounced", debounced.status)
  }

  @Test
  fun slowCourseListRequestRespectsDeadlineAndFallsBackToCachedCourses() {
    val cached = listOf(WidgetCourse(101, "CS101", "Intro CS", "active"))
    WidgetPreferences.saveCourses(context, cached)

    val startMs = System.currentTimeMillis()
    val baseNow = localTime(12, 0)
    val outcome = WidgetBackgroundSyncEngine.sync(
      context = context,
      force = false,
      isBroadcastFastPath = true,
      deps = SyncDependencies(
        nowMs = { baseNow },
        readApiKey = { "test-key" },
        isConnected = { true },
        fetchCourses = {
          Thread.sleep(2_000)
          cached
        },
        fetchThreads = { _, courseId, _ ->
          listOf(sampleThread(1, courseId, 1, "Cached course thread"))
        },
        syncCourseThreads = { _, _, threads, _ ->
          CourseSyncDbResult(threads.size, emptyList(), CourseSyncDbStatus.OK)
        },
        refreshWidgets = { _, _ -> },
        notifyJs = { _, _, _, _ -> },
        fastPathTimeoutMs = 200L,
      ),
    )
    val elapsedMs = System.currentTimeMillis() - startMs

    assertTrue("Sync should finish within fast-path deadline, took ${elapsedMs}ms", elapsedMs < 1_000L)
    assertEquals("partial_timeout", outcome.status)
    assertEquals(1, outcome.syncedCourses)
    assertTrue(outcome.needsRetry)
    assertTrue(WidgetBackgroundSyncEngine.shouldRunAutoSync(context, baseNow + 1_000L))
  }

  @Test
  fun courseRefreshHttp503WithCachedCoursesReportsPartialErrorAndNeedsRetry() {
    val cached = listOf(WidgetCourse(101, "CS101", "Intro CS", "active"))
    WidgetPreferences.saveCourses(context, cached)
    val baseNow = localTime(12, 0)

    val outcome = WidgetBackgroundSyncEngine.sync(
      context = context,
      force = false,
      isBroadcastFastPath = true,
      deps = SyncDependencies(
        nowMs = { baseNow },
        readApiKey = { "test-key" },
        isConnected = { true },
        fetchCourses = { throw EdApiException("Service Unavailable", 503) },
        fetchThreads = { _, courseId, _ ->
          listOf(sampleThread(1, courseId, 1, "Cached course thread"))
        },
        syncCourseThreads = { _, _, threads, _ ->
          CourseSyncDbResult(threads.size, emptyList(), CourseSyncDbStatus.OK)
        },
        refreshWidgets = { _, _ -> },
        notifyJs = { _, _, _, _ -> },
      ),
    )

    assertEquals("partial_error", outcome.status)
    assertEquals(1, outcome.syncedCourses)
    assertEquals(1, outcome.upsertedThreads)
    assertTrue(outcome.needsRetry)
    assertTrue(WidgetBackgroundSyncEngine.shouldRunAutoSync(context, baseNow + 1_000L))
  }

  @Test
  fun retryableHttp503RequestsRecoveryWhileAccessErrorDoesNot() {
    val course = WidgetCourse(101, "CS101", "Intro CS", "active")
    val baseNow = localTime(12, 0)

    val transientOutcome = WidgetBackgroundSyncEngine.sync(
      context = context,
      force = false,
      isBroadcastFastPath = true,
      deps = SyncDependencies(
        nowMs = { baseNow },
        readApiKey = { "test-key" },
        isConnected = { true },
        fetchCourses = { listOf(course) },
        fetchThreads = { _, _, _ -> throw EdApiException("Service Unavailable", 503) },
        refreshWidgets = { _, _ -> },
        notifyJs = { _, _, _, _ -> },
      ),
    )
    assertEquals("error", transientOutcome.status)
    assertTrue(transientOutcome.needsRetry)
    assertTrue(WidgetBackgroundSyncEngine.shouldRunAutoSync(context, baseNow + 1_000L))

    val accessOutcome = WidgetBackgroundSyncEngine.sync(
      context = context,
      force = false,
      isBroadcastFastPath = true,
      deps = SyncDependencies(
        nowMs = { baseNow + 2_000L },
        readApiKey = { "test-key" },
        isConnected = { true },
        fetchCourses = { listOf(course) },
        fetchThreads = { _, _, _ -> throw EdApiException("Forbidden", 403) },
        refreshWidgets = { _, _ -> },
        notifyJs = { _, _, _, _ -> },
      ),
    )
    assertEquals("error", accessOutcome.status)
    assertFalse(accessOutcome.needsRetry)
  }

  @Test
  fun propagatesDistinctDbWriteStatusesInsteadOfReportingOk() {
    val course = WidgetCourse(101, "CS101", "Intro CS", "active")
    val thread = sampleThread(1, 101, 1, "Hi")

    val schemaOutcome = WidgetBackgroundSyncEngine.sync(
      context = context,
      force = true,
      deps = SyncDependencies(
        readApiKey = { "test-key" },
        isConnected = { true },
        fetchCourses = { listOf(course) },
        fetchThreads = { _, _, _ -> listOf(thread) },
        syncCourseThreads = { _, _, _, _ ->
          CourseSyncDbResult(0, emptyList(), CourseSyncDbStatus.SCHEMA_NOT_READY)
        },
        refreshWidgets = { _, _ -> },
        notifyJs = { _, _, _, _ -> },
      ),
    )
    assertEquals("schema_not_ready", schemaOutcome.status)
    assertEquals(0, schemaOutcome.syncedCourses)
    assertEquals("schema_not_ready", WidgetPreferences.getSyncStatus(context).lastSyncStatus)

    val dbFailOutcome = WidgetBackgroundSyncEngine.sync(
      context = context,
      force = true,
      deps = SyncDependencies(
        readApiKey = { "test-key" },
        isConnected = { true },
        fetchCourses = { listOf(course) },
        fetchThreads = { _, _, _ -> listOf(thread) },
        syncCourseThreads = { _, _, _, _ ->
          CourseSyncDbResult(0, emptyList(), CourseSyncDbStatus.FAILED)
        },
        refreshWidgets = { _, _ -> },
        notifyJs = { _, _, _, _ -> },
      ),
    )
    assertEquals("db_error", dbFailOutcome.status)
    assertTrue(dbFailOutcome.needsRetry)
    assertEquals("db_error", WidgetPreferences.getSyncStatus(context).lastSyncStatus)
  }

  @Test
  fun persistsDiscoveredThreadsThroughSleepHoursAndFailedPostUntilNotificationSucceeds() {
    createMigratedAppDb()
    val course = WidgetCourse(101, "CS101", "Intro CS", "active")
    val overnightThread = sampleThread(501, 101, 42, "Late night question", "2026-05-10T01:00:00Z")

    val postedBatches = mutableListOf<List<CourseNewThreads>>()
    var allowPost = false

    // 1. Sync at 01:00 (inside default 23:00-06:00 sleep hours): thread saved to DB, notification suppressed
    val sleepSync = WidgetBackgroundSyncEngine.sync(
      context = context,
      force = true,
      deps = SyncDependencies(
        nowMs = { localTime(1, 0) },
        readApiKey = { "test-key" },
        isConnected = { true },
        fetchCourses = { listOf(course) },
        fetchThreads = { _, _, _ -> listOf(overnightThread) },
        postNotification = { _, batch ->
          postedBatches.add(batch)
          allowPost
        },
        refreshWidgets = { _, _ -> },
        notifyJs = { _, _, _, _ -> },
      ),
    )
    assertFalse(sleepSync.notified)
    assertTrue(postedBatches.isEmpty())
    assertEquals(listOf(501), WidgetPreferences.getPendingNotifications(context).map { it.id })

    // 2. Sync at 06:15 (outside sleep hours), but POST_NOTIFICATIONS denied -> remains pending
    val deniedSync = WidgetBackgroundSyncEngine.sync(
      context = context,
      force = true,
      deps = SyncDependencies(
        nowMs = { localTime(6, 15) },
        readApiKey = { "test-key" },
        isConnected = { true },
        fetchCourses = { listOf(course) },
        fetchThreads = { _, _, _ -> listOf(overnightThread) },
        postNotification = { _, batch ->
          postedBatches.add(batch)
          false
        },
        refreshWidgets = { _, _ -> },
        notifyJs = { _, _, _, _ -> },
      ),
    )
    assertFalse(deniedSync.notified)
    assertEquals(1, postedBatches.size)
    assertEquals(listOf(501), WidgetPreferences.getPendingNotifications(context).map { it.id })

    // 3. Sync at 06:30 after user grants notification permission -> posts and clears pending
    allowPost = true
    val deliveredSync = WidgetBackgroundSyncEngine.sync(
      context = context,
      force = true,
      deps = SyncDependencies(
        nowMs = { localTime(6, 30) },
        readApiKey = { "test-key" },
        isConnected = { true },
        fetchCourses = { listOf(course) },
        fetchThreads = { _, _, _ -> listOf(overnightThread) },
        postNotification = { _, batch ->
          postedBatches.add(batch)
          true
        },
        refreshWidgets = { _, _ -> },
        notifyJs = { _, _, _, _ -> },
      ),
    )
    assertTrue(deliveredSync.notified)
    assertEquals(2, postedBatches.size)
    assertEquals(listOf(501), postedBatches.last().flatMap { it.threads }.map { it.id })
    assertTrue(WidgetPreferences.getPendingNotifications(context).isEmpty())
  }

  @Test
  fun signOutClearsCachedThreadsAndPendingNotifications() {
    createMigratedAppDb()
    val course = WidgetCourse(101, "CS101", "Intro CS", "active")
    WidgetPreferences.saveCourses(context, listOf(course))
    ThreadsDatabaseHelper.syncCourseThreads(
      context = context,
      courseId = 101,
      apiThreads = listOf(sampleThread(777, 101, 7, "Private account A thread")),
    )
    WidgetPreferences.addPendingNotifications(
      context,
      listOf(PendingNotificationThread(777, 101, 7, "Private account A thread", "2026-05-10T11:55:00Z")),
    )

    assertEquals(1, ThreadsDatabaseHelper.queryRecentThreads(context, 101, 10).size)

    WidgetPreferences.clearUserSessionData(context)

    assertTrue(WidgetPreferences.getCourses(context).isEmpty())
    assertTrue(WidgetPreferences.getPendingNotifications(context).isEmpty())
    assertTrue(ThreadsDatabaseHelper.queryRecentThreads(context, 101, 10).isEmpty())
    assertEquals(0L, WidgetPreferences.getLastDebounceAt(context))
  }

  @Test
  fun metricQuantityStringsProvideAccessibleLabels() {
    assertEquals("1 reply", context.resources.getQuantityString(R.plurals.widget_replies_cd, 1, "1"))
    assertEquals("12 replies", context.resources.getQuantityString(R.plurals.widget_replies_cd, 12, "12"))
    assertEquals("1 view", context.resources.getQuantityString(R.plurals.widget_views_cd, 1, "1"))
    assertEquals("200 views", context.resources.getQuantityString(R.plurals.widget_views_cd, 200, "200"))
    assertEquals("1 vote", context.resources.getQuantityString(R.plurals.widget_votes_cd, 1, "1"))
    assertEquals("3 votes", context.resources.getQuantityString(R.plurals.widget_votes_cd, 3, "3"))
  }

  @Test
  fun emptyApiCoursesResponseClearsStaleCachedCourses() {
    WidgetPreferences.saveCourses(context, listOf(WidgetCourse(101, "CS101", "Intro CS", "active")))
    val outcome = WidgetBackgroundSyncEngine.sync(
      context = context,
      force = true,
      deps = SyncDependencies(
        readApiKey = { "test-key" },
        isConnected = { true },
        fetchCourses = { emptyList() },
        refreshWidgets = { _, _ -> },
      ),
    )
    assertEquals("no_courses", outcome.status)
    assertTrue(WidgetPreferences.getCourses(context).isEmpty())
  }

  @Test
  fun networkExceptionOnCourseFetchTriggersRetry() {
    val course = WidgetCourse(101, "CS101", "Intro CS", "active")
    val outcome = WidgetBackgroundSyncEngine.sync(
      context = context,
      force = false,
      deps = SyncDependencies(
        readApiKey = { "test-key" },
        isConnected = { true },
        fetchCourses = { listOf(course) },
        fetchThreads = { _, _, _ -> throw IOException("Connection reset") },
        refreshWidgets = { _, _ -> },
        notifyJs = { _, _, _, _ -> },
      ),
    )
    assertEquals("error", outcome.status)
    assertTrue(outcome.needsRetry)
  }

  @Test
  fun signOutDuringInFlightCourseFetchDoesNotPersistOldCoursesOrThreads() {
    createMigratedAppDb()
    val course = WidgetCourse(101, "CS101", "Intro CS", "active")
    var fetchThreadsCalled = false
    var syncDbCalled = false
    var postNotifCalled = false

    val outcome = WidgetBackgroundSyncEngine.sync(
      context = context,
      force = true,
      deps = SyncDependencies(
        nowMs = { localTime(12, 0) },
        readApiKey = { "account-a-key" },
        isConnected = { true },
        fetchCourses = {
          // Simulate sign-out completing while /api/user request is in flight
          WidgetPreferences.clearUserSessionData(context)
          listOf(course)
        },
        fetchThreads = { _, _, _ ->
          fetchThreadsCalled = true
          listOf(sampleThread(1, 101, 1, "Account A thread"))
        },
        syncCourseThreads = { ctx, courseId, threads, now ->
          syncDbCalled = true
          ThreadsDatabaseHelper.syncCourseThreads(ctx, courseId, threads, now)
        },
        postNotification = { _, _ ->
          postNotifCalled = true
          true
        },
        refreshWidgets = { _, _ -> },
        notifyJs = { _, _, _, _ -> },
      ),
    )

    assertFalse(outcome.executed)
    assertEquals("session_invalidated", outcome.status)
    assertFalse(outcome.needsRetry)
    assertFalse(fetchThreadsCalled)
    assertFalse(syncDbCalled)
    assertFalse(postNotifCalled)
    assertTrue(WidgetPreferences.getCourses(context).isEmpty())
    assertTrue(WidgetPreferences.getPendingNotifications(context).isEmpty())
    assertEquals("signed_out", WidgetPreferences.getSyncStatus(context).lastSyncStatus)
  }

  @Test
  fun signOutDuringInFlightThreadFetchPreventsDbWritesAndNotifications() {
    createMigratedAppDb()
    val course = WidgetCourse(101, "CS101", "Intro CS", "active")
    var syncDbCalled = false
    var postNotifCalled = false

    val outcome = WidgetBackgroundSyncEngine.sync(
      context = context,
      force = true,
      deps = SyncDependencies(
        nowMs = { localTime(12, 0) },
        readApiKey = { "account-a-key" },
        isConnected = { true },
        fetchCourses = { listOf(course) },
        fetchThreads = { _, _, _ ->
          // Simulate sign-out completing while thread request is in flight
          WidgetPreferences.clearUserSessionData(context)
          listOf(sampleThread(888, 101, 8, "Private account A thread", "2026-05-10T11:55:00Z"))
        },
        syncCourseThreads = { ctx, courseId, threads, now ->
          syncDbCalled = true
          ThreadsDatabaseHelper.syncCourseThreads(ctx, courseId, threads, now)
        },
        postNotification = { _, _ ->
          postNotifCalled = true
          true
        },
        refreshWidgets = { _, _ -> },
        notifyJs = { _, _, _, _ -> },
      ),
    )

    assertFalse(outcome.executed)
    assertEquals("session_invalidated", outcome.status)
    assertFalse(outcome.needsRetry)
    assertFalse(syncDbCalled)
    assertFalse(postNotifCalled)
    assertTrue(WidgetPreferences.getCourses(context).isEmpty())
    assertTrue(WidgetPreferences.getPendingNotifications(context).isEmpty())
    assertTrue(ThreadsDatabaseHelper.queryRecentThreads(context, 101, 10).isEmpty())
    assertEquals("signed_out", WidgetPreferences.getSyncStatus(context).lastSyncStatus)
  }

  @Test
  fun failedThreadDeleteOnSignOutBlocksReadsUntilRetryCleanupSucceeds() {
    createMigratedAppDb()
    val dbFile = ThreadsDatabaseHelper.getDatabaseFile(context)
    val course = WidgetCourse(101, "CS101", "Intro CS", "active")
    WidgetPreferences.saveCourses(context, listOf(course))
    ThreadsDatabaseHelper.syncCourseThreads(
      context = context,
      courseId = 101,
      apiThreads = listOf(sampleThread(901, 101, 1, "Account A secret thread")),
    )
    assertEquals(1, ThreadsDatabaseHelper.queryRecentThreads(context, 101, 10).size)

    // Simulate a SQLite failure during sign-out so the row remains on disk
    val cleared = WidgetPreferences.clearUserSessionData(context, clearThreads = { false })
    assertFalse(cleared)
    assertTrue(WidgetPreferences.isThreadsCleanupPending(context))

    // While the database remains unwritable (cleanup retry still fails), widget reads must return empty
    assertTrue(dbFile.setReadOnly())
    try {
      assertTrue(ThreadsDatabaseHelper.queryRecentThreads(context, 101, 10).isEmpty())
      assertTrue(WidgetPreferences.isThreadsCleanupPending(context))
    } finally {
      assertTrue(dbFile.setWritable(true))
    }

    // Once the database is writable again, the next widget read retries cleanup and clears the old row
    assertTrue(ThreadsDatabaseHelper.queryRecentThreads(context, 101, 10).isEmpty())
    assertFalse(WidgetPreferences.isThreadsCleanupPending(context))

    // Normal writes and reads work again for the next account
    WidgetPreferences.saveCourses(context, listOf(course))
    val syncResult = ThreadsDatabaseHelper.syncCourseThreads(
      context = context,
      courseId = 101,
      apiThreads = listOf(sampleThread(902, 101, 2, "Account B thread")),
    )
    assertEquals(CourseSyncDbStatus.OK, syncResult.status)
    assertEquals(listOf(902), ThreadsDatabaseHelper.queryRecentThreads(context, 101, 10).map { it.id })
  }

  @Test
  fun noApiKeyDoesNotAdvanceSyncDebounce() {
    val baseNow = localTime(12, 0)
    val signedOutOutcome = WidgetBackgroundSyncEngine.sync(
      context = context,
      force = false,
      deps = SyncDependencies(
        nowMs = { baseNow },
        readApiKey = { null },
        refreshWidgets = { _, _ -> },
      ),
    )

    assertEquals("no_api_key", signedOutOutcome.status)
    assertEquals(0L, WidgetPreferences.getLastDebounceAt(context))

    // Signing in 5 minutes later must not be debounced on the next automatic widget update
    assertTrue(WidgetBackgroundSyncEngine.shouldRunAutoSync(context, baseNow + 5L * 60_000L))
  }

  @Test
  fun clearUserSessionDataReturnsFalseWhenPrefsCommitFails() {
    val realPrefs = context.getSharedPreferences("edgo_widget_prefs", Context.MODE_PRIVATE)
    val failingPrefs = object : SharedPreferences by realPrefs {
      override fun edit(): SharedPreferences.Editor {
        val delegate = realPrefs.edit()
        return object : SharedPreferences.Editor by delegate {
          override fun putString(key: String?, value: String?): SharedPreferences.Editor = apply {
            delegate.putString(key, value)
          }
          override fun putInt(key: String?, value: Int): SharedPreferences.Editor = apply {
            delegate.putInt(key, value)
          }
          override fun putLong(key: String?, value: Long): SharedPreferences.Editor = apply {
            delegate.putLong(key, value)
          }
          override fun putBoolean(key: String?, value: Boolean): SharedPreferences.Editor = apply {
            delegate.putBoolean(key, value)
          }
          override fun remove(key: String?): SharedPreferences.Editor = apply {
            delegate.remove(key)
          }
          override fun commit(): Boolean = false
        }
      }
    }
    val failingContext = object : ContextWrapper(context) {
      override fun getApplicationContext(): Context = this
      override fun getSharedPreferences(name: String?, mode: Int): SharedPreferences = failingPrefs
    }

    var clearThreadsCalled = false
    val result = WidgetPreferences.clearUserSessionData(failingContext) {
      clearThreadsCalled = true
      true
    }

    assertFalse(result)
    assertTrue(clearThreadsCalled)
  }

  @Test
  fun failedCommitAndFailedThreadDeleteSurvivesRestartViaDurableSentinel() {
    createMigratedAppDb()
    val dbFile = ThreadsDatabaseHelper.getDatabaseFile(context)
    val course = WidgetCourse(101, "CS101", "Intro CS", "active")
    WidgetPreferences.saveCourses(context, listOf(course))
    ThreadsDatabaseHelper.syncCourseThreads(
      context = context,
      courseId = 101,
      apiThreads = listOf(sampleThread(930, 101, 1, "Account A row")),
    )
    assertEquals(1, ThreadsDatabaseHelper.queryRecentThreads(context, 101, 10).size)

    // Failing SharedPreferences wrapper that neither persists nor mutates realPrefs
    val realPrefs = context.getSharedPreferences("edgo_widget_prefs", Context.MODE_PRIVATE)
    val failingPrefs = object : SharedPreferences by realPrefs {
      override fun edit(): SharedPreferences.Editor {
        val delegate = realPrefs.edit()
        return object : SharedPreferences.Editor by delegate {
          override fun putString(key: String?, value: String?): SharedPreferences.Editor = this
          override fun putInt(key: String?, value: Int): SharedPreferences.Editor = this
          override fun putLong(key: String?, value: Long): SharedPreferences.Editor = this
          override fun putBoolean(key: String?, value: Boolean): SharedPreferences.Editor = this
          override fun remove(key: String?): SharedPreferences.Editor = this
          override fun commit(): Boolean = false
        }
      }
    }
    val failingContext = object : ContextWrapper(context) {
      override fun getApplicationContext(): Context = this
      override fun getSharedPreferences(name: String?, mode: Int): SharedPreferences = failingPrefs
    }

    // Both prefs commit and SQLite delete fail during sign-out
    assertFalse(WidgetPreferences.clearUserSessionData(failingContext) { false })
    // Simulate restart where SharedPreferences never persisted threads_cleanup_pending
    assertFalse(realPrefs.getBoolean("threads_cleanup_pending", false))
    assertTrue(WidgetPreferences.isThreadsCleanupPending(context))

    // Even after restart, if SQLite delete still fails, widget reads must NOT expose old rows
    assertTrue(dbFile.setReadOnly())
    try {
      assertTrue(ThreadsDatabaseHelper.queryRecentThreads(context, 101, 10).isEmpty())
      assertTrue(WidgetPreferences.isThreadsCleanupPending(context))
    } finally {
      assertTrue(dbFile.setWritable(true))
    }

    // Once writable, the next native read retries full reset, wipes old courses + rows, and clears sentinel
    assertTrue(ThreadsDatabaseHelper.queryRecentThreads(context, 101, 10).isEmpty())
    assertFalse(WidgetPreferences.isThreadsCleanupPending(context))
    assertTrue(WidgetPreferences.getCourses(context).isEmpty())
  }

  @Test
  fun sentinelCreationFailureWithFailedCommitAndDeleteFailsClosed() {
    createMigratedAppDb()
    val dbFile = ThreadsDatabaseHelper.getDatabaseFile(context)
    val course = WidgetCourse(101, "CS101", "Intro CS", "active")
    WidgetPreferences.saveCourses(context, listOf(course))
    ThreadsDatabaseHelper.syncCourseThreads(
      context = context,
      courseId = 101,
      apiThreads = listOf(sampleThread(931, 101, 1, "Account A secret row")),
    )
    assertEquals(1, ThreadsDatabaseHelper.queryRecentThreads(context, 101, 10).size)

    // Create a regular file to stand in for filesDir so sentinel.createNewFile() throws IOException
    val blockedFilesDir = File(context.cacheDir, "blocked_files_dir_${System.nanoTime()}")
    assertTrue(blockedFilesDir.createNewFile())
    try {
      val realPrefs = context.getSharedPreferences("edgo_widget_prefs", Context.MODE_PRIVATE)
      val failingPrefs = object : SharedPreferences by realPrefs {
        override fun edit(): SharedPreferences.Editor {
          val delegate = realPrefs.edit()
          return object : SharedPreferences.Editor by delegate {
            override fun putString(key: String?, value: String?): SharedPreferences.Editor = this
            override fun putInt(key: String?, value: Int): SharedPreferences.Editor = this
            override fun putLong(key: String?, value: Long): SharedPreferences.Editor = this
            override fun putBoolean(key: String?, value: Boolean): SharedPreferences.Editor = this
            override fun remove(key: String?): SharedPreferences.Editor = this
            override fun commit(): Boolean = false
          }
        }
      }
      val failingContext = object : ContextWrapper(context) {
        override fun getApplicationContext(): Context = this
        override fun getFilesDir(): File = blockedFilesDir
        override fun getSharedPreferences(name: String?, mode: Int): SharedPreferences = failingPrefs
      }

      // All three fail: sentinel creation, SharedPreferences commit, and SQLite delete
      assertFalse(WidgetPreferences.clearUserSessionData(failingContext) { false })
      assertFalse(realPrefs.getBoolean("threads_cleanup_pending", false))
      assertFalse(File(context.filesDir, "edgo_widget_cleanup_pending").exists())

      // Reads MUST fail closed while storage remains unwritable
      assertTrue(WidgetPreferences.isThreadsCleanupPending(failingContext))
      assertTrue(dbFile.setReadOnly())
      try {
        assertTrue(ThreadsDatabaseHelper.queryRecentThreads(context, 101, 10).isEmpty())
        assertTrue(WidgetPreferences.isThreadsCleanupPending(context))
      } finally {
        assertTrue(dbFile.setWritable(true))
      }

      // Once storage recovers, next native read retries full reset and wipes old courses + rows
      assertTrue(ThreadsDatabaseHelper.queryRecentThreads(context, 101, 10).isEmpty())
      assertFalse(WidgetPreferences.isThreadsCleanupPending(context))
      assertTrue(WidgetPreferences.getCourses(context).isEmpty())
    } finally {
      blockedFilesDir.delete()
    }
  }

  @Test
  fun sharedNotificationSlotPreventsConcurrentNativeAndJsPosts() {
    createMigratedAppDb()
    val course = WidgetCourse(101, "CS101", "Intro CS", "active")
    val thread = sampleThread(950, 101, 10, "Concurrent thread", "2026-05-10T11:55:00Z")
    val noon = localTime(12, 0)

    // JS reserves the notification slot at 12:00
    val token1 = WidgetPreferences.tryReserveNotificationSlot(context, noon, 0L)
    assertTrue(token1 > 0L)
    // A second concurrent reservation is rejected
    assertEquals(0L, WidgetPreferences.tryReserveNotificationSlot(context, noon + 1_000L, 0L))

    // Native sync at 12:00:05 while JS holds the slot must not post a duplicate notification
    var nativePosts = 0
    val blockedOutcome = WidgetBackgroundSyncEngine.sync(
      context = context,
      force = true,
      deps = SyncDependencies(
        nowMs = { noon + 5_000L },
        readApiKey = { "test-key" },
        isConnected = { true },
        fetchCourses = { listOf(course) },
        fetchThreads = { _, _, _ -> listOf(thread) },
        postNotification = { _, _ ->
          nativePosts += 1
          true
        },
        refreshWidgets = { _, _ -> },
        notifyJs = { _, _, _, _ -> },
      ),
    )
    assertFalse(blockedOutcome.notified)
    assertEquals(0, nativePosts)

    // Completing JS slot at 12:00:06 records cooldown so native still suppresses at 12:15
    assertTrue(WidgetPreferences.completeNotificationSlot(context, token1, noon + 6_000L))
    val withinCooldown = WidgetBackgroundSyncEngine.sync(
      context = context,
      force = true,
      deps = SyncDependencies(
        nowMs = { localTime(12, 15) },
        readApiKey = { "test-key" },
        isConnected = { true },
        fetchCourses = { listOf(course) },
        fetchThreads = { _, _, _ -> listOf(thread) },
        postNotification = { _, _ ->
          nativePosts += 1
          true
        },
        refreshWidgets = { _, _ -> },
        notifyJs = { _, _, _, _ -> },
      ),
    )
    assertFalse(withinCooldown.notified)
    assertEquals(0, nativePosts)

    // After the hourly cooldown elapses, native can post
    val afterCooldown = WidgetBackgroundSyncEngine.sync(
      context = context,
      force = true,
      deps = SyncDependencies(
        nowMs = { localTime(13, 10) },
        readApiKey = { "test-key" },
        isConnected = { true },
        fetchCourses = { listOf(course) },
        fetchThreads = { _, _, _ -> listOf(thread) },
        postNotification = { _, _ ->
          nativePosts += 1
          true
        },
        refreshWidgets = { _, _ -> },
        notifyJs = { _, _, _, _ -> },
      ),
    )
    assertTrue(afterCooldown.notified)
    assertEquals(1, nativePosts)
  }

  @Test
  fun staleReservationTokenCannotClearReplacementOrRestoreSignOutCooldown() {
    val noon = localTime(12, 0)
    val oldToken = WidgetPreferences.tryReserveNotificationSlot(context, noon, 0L)
    assertTrue(oldToken > 0L)

    // Sign-out invalidates the old reservation and clears cooldown
    WidgetPreferences.clearUserSessionData(context)

    // New session acquires a new reservation token
    val newToken = WidgetPreferences.tryReserveNotificationSlot(context, noon + 1_000L, 0L)
    assertTrue(newToken > 0L)
    assertTrue(newToken != oldToken)

    // Stale completion/release from the signed-out session must be ignored
    assertFalse(WidgetPreferences.completeNotificationSlot(context, oldToken, noon + 2_000L))
    assertFalse(WidgetPreferences.releaseNotificationSlot(context, oldToken))
    assertTrue(WidgetPreferences.isNotificationSlotReserved(noon + 2_000L))
    assertEquals(0L, WidgetPreferences.getLastNotifiedTimestamp(context))

    // Valid owner can release, and after expiry + replacement a late stale release cannot clear replacement
    assertTrue(WidgetPreferences.releaseNotificationSlot(context, newToken))
    val expiredToken = WidgetPreferences.tryReserveNotificationSlot(context, noon + 3_000L, 0L)
    assertTrue(expiredToken > 0L)
    val replacementToken = WidgetPreferences.tryReserveNotificationSlot(context, noon + 40_000L, 0L)
    assertTrue(replacementToken > 0L)
    assertFalse(WidgetPreferences.releaseNotificationSlot(context, expiredToken))
    assertTrue(WidgetPreferences.isNotificationSlotReserved(noon + 45_000L))
    assertTrue(WidgetPreferences.releaseNotificationSlot(context, replacementToken))
  }
}
