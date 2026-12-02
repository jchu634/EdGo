package com.edgo.widgets

import android.content.Context
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.lang.ref.WeakReference

class EdGoWidgetsModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("EdGoWidgets")

    Events("onWidgetSyncCompleted")

    OnCreate {
      activeModuleRef = WeakReference(this@EdGoWidgetsModule)
    }

    OnDestroy {
      if (activeModuleRef?.get() === this@EdGoWidgetsModule) {
        activeModuleRef = null
      }
    }

    Function("syncConfig") { configJson: String ->
      val appCtx = context.applicationContext
      val root = JSONObject(configJson)

      val rawCourses = root.optJSONArray("courses")
      if (rawCourses != null) {
        val courses = buildList(rawCourses.length()) {
          for (i in 0 until rawCourses.length()) {
            val entry = rawCourses.optJSONObject(i) ?: continue
            val id = entry.optInt("id", -1)
            if (id <= 0) continue
            add(
              WidgetCourse(
                id = id,
                code = entry.optString("code", ""),
                name = entry.optString("name", ""),
                status = entry.optString("status", "active"),
              ),
            )
          }
        }
        WidgetPreferences.saveCourses(appCtx, courses)
      }

      val rawNotif = root.optJSONObject("notifications")
      if (rawNotif != null) {
        val existing = WidgetPreferences.getNotificationConfig(appCtx)
        WidgetPreferences.saveNotificationConfig(
          appCtx,
          NotificationConfig(
            enabled = if (rawNotif.has("enabled")) rawNotif.optBoolean("enabled", existing.enabled) else existing.enabled,
            frequency = rawNotif.optString("frequency", existing.frequency).ifEmpty { existing.frequency },
            sleepHoursEnabled = if (rawNotif.has("sleepHoursEnabled")) {
              rawNotif.optBoolean("sleepHoursEnabled", existing.sleepHoursEnabled)
            } else {
              existing.sleepHoursEnabled
            },
            sleepHoursStart = if (rawNotif.has("sleepHoursStart")) {
              rawNotif.optInt("sleepHoursStart", existing.sleepHoursStart)
            } else {
              existing.sleepHoursStart
            },
            sleepHoursEnd = if (rawNotif.has("sleepHoursEnd")) {
              rawNotif.optInt("sleepHoursEnd", existing.sleepHoursEnd)
            } else {
              existing.sleepHoursEnd
            },
          ),
        )
      }

      if (root.has("lastNotifiedTimestamp") && !root.isNull("lastNotifiedTimestamp")) {
        val lastNotified = root.optLong("lastNotifiedTimestamp", 0L)
        if (lastNotified > 0L) {
          WidgetPreferences.setLastNotifiedTimestamp(appCtx, lastNotified)
        }
      }

      if (root.has("themePreference") && !root.isNull("themePreference")) {
        val themePreference = root.optString("themePreference", "")
        if (themePreference.isNotEmpty()) {
          WidgetPreferences.saveThemePreference(appCtx, themePreference)
        }
      }
    }

    Function("refreshWidgets") {
      WidgetUpdater.refreshAllWidgets(context.applicationContext)
    }

    Function("clearSession") {
      val appCtx = context.applicationContext
      val cleared = WidgetPreferences.clearUserSessionData(appCtx)
      WidgetSyncWorker.cancelFallback(appCtx)
      WidgetUpdater.refreshAllWidgets(appCtx)
      cleared
    }

    Function("tryReserveNotificationSlot") { nowMs: Double, jsLastNotifiedMs: Double ->
      WidgetPreferences.tryReserveNotificationSlot(
        context.applicationContext,
        nowMs.toLong(),
        jsLastNotifiedMs.toLong(),
      ).toDouble()
    }

    Function("completeNotificationSlot") { token: Double, timestampMs: Double ->
      WidgetPreferences.completeNotificationSlot(
        context.applicationContext,
        token.toLong(),
        timestampMs.toLong(),
      )
    }

    Function("releaseNotificationSlot") { token: Double ->
      WidgetPreferences.releaseNotificationSlot(
        context.applicationContext,
        token.toLong(),
      )
    }

    Function("getLastNotifiedTimestamp") {
      WidgetPreferences.getLastNotifiedTimestamp(context.applicationContext).toDouble()
    }

    Function("getWidgetStatus") {
      val appCtx = context.applicationContext
      val status = WidgetPreferences.getSyncStatus(appCtx)
      mapOf(
        "activeWidgetCount" to WidgetUpdater.getActiveWidgetCount(appCtx),
        "lastSyncAt" to status.lastSyncAt.toDouble(),
        "lastSyncStatus" to status.lastSyncStatus,
        "lastSyncNewThreads" to status.lastSyncNewThreads,
        "lastNotifiedTimestamp" to status.lastNotifiedTimestamp.toDouble(),
      )
    }

    AsyncFunction("triggerBackgroundSync") Coroutine { force: Boolean ->
      val appCtx = context.applicationContext
      withContext(Dispatchers.IO) {
        val outcome = WidgetBackgroundSyncEngine.sync(
          context = appCtx,
          force = force,
          isBroadcastFastPath = false,
        )
        mapOf(
          "executed" to outcome.executed,
          "status" to outcome.status,
          "syncedCourses" to outcome.syncedCourses,
          "upsertedThreads" to outcome.upsertedThreads,
          "newThreadsCount" to outcome.newThreadsCount,
          "notified" to outcome.notified,
        )
      }
    }
  }

  private fun emitSyncCompleted(
    status: String,
    syncedCourses: Int,
    newThreadsCount: Int,
    notified: Boolean,
  ) {
    try {
      sendEvent(
        "onWidgetSyncCompleted",
        mapOf(
          "status" to status,
          "syncedCourses" to syncedCourses,
          "newThreadsCount" to newThreadsCount,
          "notified" to notified,
        ),
      )
    } catch (_: Exception) {
      // RN bridge may not be attached in headless background execution
    }
  }

  companion object {
    @Volatile
    private var activeModuleRef: WeakReference<EdGoWidgetsModule>? = null

    internal fun notifyJsSyncCompleted(
      status: String,
      syncedCourses: Int,
      newThreadsCount: Int,
      notified: Boolean,
    ) {
      activeModuleRef?.get()?.emitSyncCompleted(
        status = status,
        syncedCourses = syncedCourses,
        newThreadsCount = newThreadsCount,
        notified = notified,
      )
    }
  }
}
