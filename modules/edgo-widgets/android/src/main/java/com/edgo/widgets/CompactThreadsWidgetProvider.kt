package com.edgo.widgets

import android.appwidget.AppWidgetManager
import android.content.Context

/**
 * Compact 3-thread glanceable home screen widget that also triggers resilient
 * background sync updates to EdGo's SQLite DB and posts new-thread notifications.
 */
class CompactThreadsWidgetProvider : BaseThreadsWidgetProvider() {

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
}
