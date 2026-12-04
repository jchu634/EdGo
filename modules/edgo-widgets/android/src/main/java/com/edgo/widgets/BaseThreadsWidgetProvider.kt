package com.edgo.widgets

import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import java.util.concurrent.Executors

/**
 * Shared base class for EdGo home screen widgets, handling refresh broadcasts,
 * cleanup on deletion/disable, and goAsync() background sync execution.
 */
abstract class BaseThreadsWidgetProvider : AppWidgetProvider() {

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

  protected fun runBroadcastSync(context: Context, force: Boolean) {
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
