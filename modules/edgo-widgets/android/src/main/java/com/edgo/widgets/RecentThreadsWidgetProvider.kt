package com.edgo.widgets

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import java.util.concurrent.Executors

/**
 * Scrollable Recent Threads home screen widget that also acts as a resilient
 * background sync agent on every periodic widget update and manual refresh.
 */
class RecentThreadsWidgetProvider : AppWidgetProvider() {

  override fun onUpdate(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetIds: IntArray,
  ) {
    // Immediately render cached DB threads so the widget is never blank
    for (widgetId in appWidgetIds) {
      WidgetUpdater.updateRecentThreadsWidget(context, appWidgetManager, widgetId, isSyncing = false)
    }
    @Suppress("DEPRECATION")
    appWidgetManager.notifyAppWidgetViewDataChanged(appWidgetIds, R.id.widget_list)

    // Run lightweight background sync inside goAsync() so OEM Doze/App Standby
    // rules that cull WorkManager polling don't stop DB updates & notifications.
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
      Thread(r, "edgo-widget-sync").apply { isDaemon = true }
    }
  }
}
