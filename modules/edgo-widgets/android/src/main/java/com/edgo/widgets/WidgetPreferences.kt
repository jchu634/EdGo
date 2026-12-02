package com.edgo.widgets

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

internal data class WidgetCourse(
  val id: Int,
  val code: String,
  val name: String,
  val status: String,
)

internal data class WidgetSyncStatus(
  val lastSyncAt: Long,
  val lastSyncStatus: String,
  val lastSyncNewThreads: Int,
  val lastNotifiedTimestamp: Long,
)

internal data class PendingNotificationThread(
  val id: Int,
  val courseId: Int,
  val number: Int,
  val title: String,
  val createdAt: String,
)

internal object WidgetPreferences {
  private const val PREFS_NAME = "edgo_widget_prefs"
  private const val MAX_PENDING_NOTIFICATIONS = 100

  private const val KEY_COURSES_JSON = "courses_json"
  private const val KEY_NOTIF_ENABLED = "notif_enabled"
  private const val KEY_NOTIF_FREQUENCY = "notif_frequency"
  private const val KEY_NOTIF_SLEEP_ENABLED = "notif_sleep_enabled"
  private const val KEY_NOTIF_SLEEP_START = "notif_sleep_start"
  private const val KEY_NOTIF_SLEEP_END = "notif_sleep_end"
  private const val KEY_NOTIF_LAST_NOTIFIED = "notif_last_notified"
  private const val KEY_PENDING_NOTIFICATIONS = "pending_notifications_json"
  private const val KEY_THEME_PREFERENCE = "theme_preference"
  private const val KEY_LAST_SYNC_AT = "last_sync_at"
  private const val KEY_LAST_DEBOUNCE_AT = "last_debounce_at"
  private const val KEY_LAST_SYNC_STATUS = "last_sync_status"
  private const val KEY_LAST_SYNC_NEW_THREADS = "last_sync_new_threads"
  private const val KEY_WIDGET_COURSE_PREFIX = "widget_course_"
  private const val KEY_SESSION_GENERATION = "session_generation"
  private const val KEY_THREADS_CLEANUP_PENDING = "threads_cleanup_pending"
  private const val CLEANUP_SENTINEL_FILE = "edgo_widget_cleanup_pending"
  private const val NOTIFICATION_RESERVATION_TTL_MS = 30_000L

  const val ALL_COURSES_ID = -1

  private val sessionLock = Any()
  private val inMemoryCleanupPendingPackages = mutableSetOf<String>()
  private var nextNotificationReservationToken: Long = 1L
  private var activeNotificationReservationToken: Long = 0L
  private var activeNotificationReservationSessionGen: Long = -1L
  private var jsNotificationReservedUntilMs: Long = 0L

  private fun packageKey(context: Context): String =
    context.applicationContext.packageName

  private fun cleanupSentinelFile(context: Context): File =
    File(context.applicationContext.filesDir, CLEANUP_SENTINEL_FILE)

  private fun prefs(context: Context): SharedPreferences =
    context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

  fun saveCourses(context: Context, courses: List<WidgetCourse>) {
    val arr = JSONArray()
    for (c in courses) {
      arr.put(
        JSONObject()
          .put("id", c.id)
          .put("code", c.code)
          .put("name", c.name)
          .put("status", c.status),
      )
    }
    prefs(context).edit().putString(KEY_COURSES_JSON, arr.toString()).apply()
  }

  fun getCourses(context: Context): List<WidgetCourse> {
    val raw = prefs(context).getString(KEY_COURSES_JSON, null) ?: return emptyList()
    return try {
      val arr = JSONArray(raw)
      buildList(arr.length()) {
        for (i in 0 until arr.length()) {
          val obj = arr.optJSONObject(i) ?: continue
          val id = obj.optInt("id", -1)
          if (id <= 0) continue
          add(
            WidgetCourse(
              id = id,
              code = obj.optString("code", ""),
              name = obj.optString("name", ""),
              status = obj.optString("status", "active"),
            ),
          )
        }
      }
    } catch (_: Exception) {
      emptyList()
    }
  }

  fun getCourseMap(context: Context): Map<Int, WidgetCourse> =
    getCourses(context).associateBy { it.id }

  fun saveNotificationConfig(context: Context, config: NotificationConfig) {
    prefs(context).edit()
      .putBoolean(KEY_NOTIF_ENABLED, config.enabled)
      .putString(KEY_NOTIF_FREQUENCY, config.frequency)
      .putBoolean(KEY_NOTIF_SLEEP_ENABLED, config.sleepHoursEnabled)
      .putInt(KEY_NOTIF_SLEEP_START, config.sleepHoursStart)
      .putInt(KEY_NOTIF_SLEEP_END, config.sleepHoursEnd)
      .apply()
  }

  fun getNotificationConfig(context: Context): NotificationConfig {
    val p = prefs(context)
    return NotificationConfig(
      enabled = p.getBoolean(KEY_NOTIF_ENABLED, true),
      frequency = p.getString(KEY_NOTIF_FREQUENCY, "hourly") ?: "hourly",
      sleepHoursEnabled = p.getBoolean(KEY_NOTIF_SLEEP_ENABLED, true),
      sleepHoursStart = p.getInt(KEY_NOTIF_SLEEP_START, 23),
      sleepHoursEnd = p.getInt(KEY_NOTIF_SLEEP_END, 6),
    )
  }

  fun getLastNotifiedTimestamp(context: Context): Long =
    prefs(context).getLong(KEY_NOTIF_LAST_NOTIFIED, 0L)

  fun setLastNotifiedTimestamp(context: Context, timestampMs: Long) {
    val current = getLastNotifiedTimestamp(context)
    val merged = maxOf(current, timestampMs)
    prefs(context).edit().putLong(KEY_NOTIF_LAST_NOTIFIED, merged).apply()
  }

  fun saveThemePreference(context: Context, themePreference: String) {
    val normalized = when (themePreference) {
      "light", "dark", "system" -> themePreference
      else -> "system"
    }
    prefs(context).edit().putString(KEY_THEME_PREFERENCE, normalized).apply()
  }

  fun getThemePreference(context: Context): String =
    prefs(context).getString(KEY_THEME_PREFERENCE, "system") ?: "system"

  fun getPendingNotifications(context: Context): List<PendingNotificationThread> {
    val raw = prefs(context).getString(KEY_PENDING_NOTIFICATIONS, null) ?: return emptyList()
    return try {
      val arr = JSONArray(raw)
      buildList(arr.length()) {
        for (i in 0 until arr.length()) {
          val obj = arr.optJSONObject(i) ?: continue
          val id = obj.optInt("id", -1)
          val courseId = obj.optInt("courseId", -1)
          if (id <= 0 || courseId <= 0) continue
          add(
            PendingNotificationThread(
              id = id,
              courseId = courseId,
              number = obj.optInt("number", 0),
              title = obj.optString("title", ""),
              createdAt = obj.optString("createdAt", ""),
            ),
          )
        }
      }
    } catch (_: Exception) {
      emptyList()
    }
  }

  private fun savePendingNotifications(context: Context, threads: List<PendingNotificationThread>) {
    if (threads.isEmpty()) {
      prefs(context).edit().remove(KEY_PENDING_NOTIFICATIONS).apply()
      return
    }
    val arr = JSONArray()
    for (t in threads) {
      arr.put(
        JSONObject()
          .put("id", t.id)
          .put("courseId", t.courseId)
          .put("number", t.number)
          .put("title", t.title)
          .put("createdAt", t.createdAt),
      )
    }
    prefs(context).edit().putString(KEY_PENDING_NOTIFICATIONS, arr.toString()).apply()
  }

  fun addPendingNotifications(context: Context, threads: List<PendingNotificationThread>) {
    if (threads.isEmpty()) return
    val merged = LinkedHashMap<Int, PendingNotificationThread>()
    for (existing in getPendingNotifications(context)) {
      merged[existing.id] = existing
    }
    for (incoming in threads) {
      if (incoming.id > 0 && incoming.courseId > 0) {
        merged[incoming.id] = incoming
      }
    }
    val bounded = merged.values
      .sortedByDescending { WidgetFormatting.parseIsoTimestampMs(it.createdAt) ?: 0L }
      .take(MAX_PENDING_NOTIFICATIONS)
    savePendingNotifications(context, bounded)
  }

  fun removePendingNotifications(context: Context, threadIds: Set<Int>) {
    if (threadIds.isEmpty()) return
    val remaining = getPendingNotifications(context).filterNot { threadIds.contains(it.id) }
    savePendingNotifications(context, remaining)
  }

  fun clearPendingNotifications(context: Context) {
    prefs(context).edit().remove(KEY_PENDING_NOTIFICATIONS).apply()
  }

  fun recordSyncResult(
    context: Context,
    timestampMs: Long,
    status: String,
    newThreadsCount: Int,
    debounceTimestampMs: Long? = timestampMs,
  ) {
    val editor = prefs(context).edit()
      .putLong(KEY_LAST_SYNC_AT, timestampMs)
      .putString(KEY_LAST_SYNC_STATUS, status)
      .putInt(KEY_LAST_SYNC_NEW_THREADS, newThreadsCount)
    if (debounceTimestampMs != null) {
      editor.putLong(KEY_LAST_DEBOUNCE_AT, debounceTimestampMs)
    }
    editor.apply()
  }

  fun getLastDebounceAt(context: Context): Long =
    prefs(context).getLong(KEY_LAST_DEBOUNCE_AT, 0L)

  fun getSyncStatus(context: Context): WidgetSyncStatus {
    val p = prefs(context)
    return WidgetSyncStatus(
      lastSyncAt = p.getLong(KEY_LAST_SYNC_AT, 0L),
      lastSyncStatus = p.getString(KEY_LAST_SYNC_STATUS, "never") ?: "never",
      lastSyncNewThreads = p.getInt(KEY_LAST_SYNC_NEW_THREADS, 0),
      lastNotifiedTimestamp = p.getLong(KEY_NOTIF_LAST_NOTIFIED, 0L),
    )
  }

  fun getWidgetCourseId(context: Context, appWidgetId: Int): Int =
    prefs(context).getInt(KEY_WIDGET_COURSE_PREFIX + appWidgetId, ALL_COURSES_ID)

  fun setWidgetCourseId(context: Context, appWidgetId: Int, courseId: Int) {
    prefs(context).edit().putInt(KEY_WIDGET_COURSE_PREFIX + appWidgetId, courseId).apply()
  }

  fun removeWidgetCourseId(context: Context, appWidgetId: Int) {
    prefs(context).edit().remove(KEY_WIDGET_COURSE_PREFIX + appWidgetId).apply()
  }

  fun getAllPinnedCourseIds(context: Context): Set<Int> {
    val all = prefs(context).all
    val result = mutableSetOf<Int>()
    for ((key, value) in all) {
      if (key.startsWith(KEY_WIDGET_COURSE_PREFIX) && value is Int && value > 0) {
        result.add(value)
      }
    }
    return result
  }

  fun getSessionGeneration(context: Context): Long = synchronized(sessionLock) {
    prefs(context).getLong(KEY_SESSION_GENERATION, 0L)
  }

  fun isSessionActive(context: Context, expectedGeneration: Long): Boolean = synchronized(sessionLock) {
    prefs(context).getLong(KEY_SESSION_GENERATION, 0L) == expectedGeneration
  }

  fun <T> runIfSessionActive(
    context: Context,
    expectedGeneration: Long,
    block: () -> T,
  ): T? = synchronized(sessionLock) {
    if (prefs(context).getLong(KEY_SESSION_GENERATION, 0L) != expectedGeneration) {
      return null
    }
    block()
  }

  fun isThreadsCleanupPending(context: Context): Boolean = synchronized(sessionLock) {
    inMemoryCleanupPendingPackages.contains(packageKey(context)) ||
      prefs(context).getBoolean(KEY_THREADS_CLEANUP_PENDING, false) ||
      cleanupSentinelFile(context).exists()
  }

  fun ensureThreadsCleanupCompleted(
    context: Context,
    clearThreads: (Context) -> Boolean = { ThreadsDatabaseHelper.clearAllThreads(it) },
  ): Boolean = synchronized(sessionLock) {
    val p = prefs(context)
    val pkg = packageKey(context)
    val prefsPending = p.getBoolean(KEY_THREADS_CLEANUP_PENDING, false)
    val sentinel = cleanupSentinelFile(context)
    val sentinelPending = sentinel.exists()
    val inMemoryPending = inMemoryCleanupPendingPackages.contains(pkg)
    if (!prefsPending && !sentinelPending && !inMemoryPending) {
      return true
    }
    if ((sentinelPending || inMemoryPending) && !prefsPending) {
      // A prior clearUserSessionData failed to persist prefs (and possibly sentinel); retry full reset.
      return clearUserSessionData(context, clearThreads)
    }
    val cleared = clearThreads(context)
    if (cleared) {
      val committed = p.edit().putBoolean(KEY_THREADS_CLEANUP_PENDING, false).commit()
      if (committed) {
        inMemoryCleanupPendingPackages.remove(pkg)
        try {
          sentinel.delete()
        } catch (_: Exception) {
        }
      }
    }
    cleared
  }

  fun <T> runWithCleanThreads(
    context: Context,
    clearThreads: (Context) -> Boolean = { ThreadsDatabaseHelper.clearAllThreads(it) },
    block: () -> T,
  ): T? = synchronized(sessionLock) {
    if (!ensureThreadsCleanupCompleted(context, clearThreads)) {
      return null
    }
    block()
  }

  fun tryReserveNotificationSlot(
    context: Context,
    nowMs: Long = System.currentTimeMillis(),
    jsLastNotifiedMs: Long = 0L,
  ): Long = synchronized(sessionLock) {
    val config = getNotificationConfig(context)
    val nativeLast = getLastNotifiedTimestamp(context)
    val effectiveLast = maxOf(nativeLast, jsLastNotifiedMs)
    if (effectiveLast > nativeLast) {
      setLastNotifiedTimestamp(context, effectiveLast)
    }
    if (jsNotificationReservedUntilMs > nowMs) {
      return 0L
    }
    if (!NotificationPolicy.shouldSendNotification(config, effectiveLast, nowMs)) {
      return 0L
    }
    val token = nextNotificationReservationToken++
    activeNotificationReservationToken = token
    activeNotificationReservationSessionGen = prefs(context).getLong(KEY_SESSION_GENERATION, 0L)
    jsNotificationReservedUntilMs = nowMs + NOTIFICATION_RESERVATION_TTL_MS
    token
  }

  fun completeNotificationSlot(
    context: Context,
    token: Long,
    timestampMs: Long,
  ): Boolean = synchronized(sessionLock) {
    val currentGen = prefs(context).getLong(KEY_SESSION_GENERATION, 0L)
    if (
      token <= 0L ||
      token != activeNotificationReservationToken ||
      activeNotificationReservationSessionGen != currentGen
    ) {
      return false
    }
    activeNotificationReservationToken = 0L
    activeNotificationReservationSessionGen = -1L
    jsNotificationReservedUntilMs = 0L
    if (timestampMs > 0L) {
      setLastNotifiedTimestamp(context, timestampMs)
    }
    true
  }

  fun releaseNotificationSlot(context: Context, token: Long): Boolean = synchronized(sessionLock) {
    val currentGen = prefs(context).getLong(KEY_SESSION_GENERATION, 0L)
    if (
      token <= 0L ||
      token != activeNotificationReservationToken ||
      activeNotificationReservationSessionGen != currentGen
    ) {
      return false
    }
    activeNotificationReservationToken = 0L
    activeNotificationReservationSessionGen = -1L
    jsNotificationReservedUntilMs = 0L
    true
  }

  fun isNotificationSlotReserved(nowMs: Long): Boolean = synchronized(sessionLock) {
    jsNotificationReservedUntilMs > nowMs
  }

  fun clearUserSessionData(
    context: Context,
    clearThreads: (Context) -> Boolean = { ThreadsDatabaseHelper.clearAllThreads(it) },
  ): Boolean = synchronized(sessionLock) {
    activeNotificationReservationToken = 0L
    activeNotificationReservationSessionGen = -1L
    jsNotificationReservedUntilMs = 0L

    val pkg = packageKey(context)
    inMemoryCleanupPendingPackages.add(pkg)

    val sentinel = cleanupSentinelFile(context)
    val sentinelReady = try {
      sentinel.parentFile?.mkdirs()
      sentinel.exists() || sentinel.createNewFile()
    } catch (_: Exception) {
      false
    }

    val p = prefs(context)
    val nextGeneration = p.getLong(KEY_SESSION_GENERATION, 0L) + 1L
    val committed = p.edit()
      .putLong(KEY_SESSION_GENERATION, nextGeneration)
      .putBoolean(KEY_THREADS_CLEANUP_PENDING, true)
      .remove(KEY_COURSES_JSON)
      .remove(KEY_PENDING_NOTIFICATIONS)
      .remove(KEY_NOTIF_LAST_NOTIFIED)
      .putLong(KEY_LAST_SYNC_AT, 0L)
      .putLong(KEY_LAST_DEBOUNCE_AT, 0L)
      .putString(KEY_LAST_SYNC_STATUS, "signed_out")
      .putInt(KEY_LAST_SYNC_NEW_THREADS, 0)
      .commit()
    if (!committed) {
      clearThreads(context)
      return false
    }
    val cleared = clearThreads(context)
    if (cleared) {
      val clearedCommitted = p.edit().putBoolean(KEY_THREADS_CLEANUP_PENDING, false).commit()
      if (clearedCommitted) {
        inMemoryCleanupPendingPackages.remove(pkg)
        if (sentinelReady) {
          try {
            sentinel.delete()
          } catch (_: Exception) {
          }
        }
      }
    }
    cleared
  }
}
