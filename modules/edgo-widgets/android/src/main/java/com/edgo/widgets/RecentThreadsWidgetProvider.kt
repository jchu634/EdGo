package com.edgo.widgets

import android.appwidget.AppWidgetManager
import android.content.Context

/**
 * Scrollable Recent Threads home screen widget that also acts as a resilient
 * background sync agent on every periodic widget update and manual refresh.
 */
class RecentThreadsWidgetProvider : BaseThreadsWidgetProvider() {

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
}
