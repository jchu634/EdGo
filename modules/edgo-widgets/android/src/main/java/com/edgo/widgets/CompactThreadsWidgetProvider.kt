package com.edgo.widgets

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import java.util.concurrent.Executors

/**
 * Compact 3-thread glanceable home screen widget that also triggers resilient
 * background sync updates to EdGo's SQLite DB and posts new-thread notifications.
 */
class CompactThreadsWidgetProvider : AppWidgetProvider() {

  override fun onUpdate(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetIds: IntArray,
  ) {
    for (widgetId in appWidgetIds) {
      WidgetUpdater.updateCompactThreadsWidget(context, appWidgetManager, widgetId, isSyncing = false)
    }

    if (WidgetBackgroundSyncEngine.shouldRunAutoSync(context)) {
      runBroadcastSync(context, force = false)
    }
  }

  override fun onReceive(context: Context, intent: Intent) {
    super.onReceive(context, intent)
    if (intent.action == WidgetUpdater.ACTION_REFRESH) {
      WidgetUpdater.refreshAllWidgets(context, isSyncing = true)
      runBroadcastSync(context, force = true)
    }
  }

  override fun onDeleted(context: Context, appWidgetIds: IntArray) {
    super.onDeleted(context, appWidgetIds)
    for (widgetId in appWidgetIds) {
      WidgetPreferences.removeWidgetCourseId(context, widgetId)
    }
  }

  override fun onDisabled(context: Context) {
    super.onDisabled(context)
    if (WidgetUpdater.getActiveWidgetCount(context) == 0) {
      WidgetSyncWorker.cancelFallback(context)
    }
  }

  private fun runBroadcastSync(context: Context, force: Boolean) {
    val pendingResult = goAsync()
    val appContext = context.applicationContext
    SYNC_EXECUTOR.execute {
      try {
        val outcome = WidgetBackgroundSyncEngine.sync(
          context = appContext,
          force = force,
          isBroadcastFastPath = true,
        )
        if (outcome.needsRetry) {
          WidgetSyncWorker.enqueueFallback(appContext, force = force)
        }
      } finally {
        pendingResult.finish()
      }
    }
  }

  companion object {
    private val SYNC_EXECUTOR = Executors.newSingleThreadExecutor { r ->
      Thread(r, "edgo-compact-widget-sync").apply { isDaemon = true }
    }
  }
}
