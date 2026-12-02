package com.edgo.widgets

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.view.View
import android.widget.RemoteViews

internal object WidgetUpdater {
  const val ACTION_REFRESH = "com.edgo.widgets.ACTION_REFRESH"
  const val EXTRA_WIDGET_ID = "com.edgo.widgets.EXTRA_WIDGET_ID"

  private const val COMPACT_ROW_LIMIT = 3

  fun getActiveWidgetCount(context: Context): Int {
    val appContext = context.applicationContext
    val mgr = AppWidgetManager.getInstance(appContext)
    val recentIds = mgr.getAppWidgetIds(ComponentName(appContext, RecentThreadsWidgetProvider::class.java))
    val compactIds = mgr.getAppWidgetIds(ComponentName(appContext, CompactThreadsWidgetProvider::class.java))
    return recentIds.size + compactIds.size
  }

  fun refreshAllWidgets(context: Context, isSyncing: Boolean = false) {
    val appContext = context.applicationContext
    val mgr = AppWidgetManager.getInstance(appContext)

    val recentIds = mgr.getAppWidgetIds(ComponentName(appContext, RecentThreadsWidgetProvider::class.java))
    for (widgetId in recentIds) {
      updateRecentThreadsWidget(appContext, mgr, widgetId, isSyncing)
    }
    if (recentIds.isNotEmpty()) {
      @Suppress("DEPRECATION")
      mgr.notifyAppWidgetViewDataChanged(recentIds, R.id.widget_list)
    }

    val compactIds = mgr.getAppWidgetIds(ComponentName(appContext, CompactThreadsWidgetProvider::class.java))
    for (widgetId in compactIds) {
      updateCompactThreadsWidget(appContext, mgr, widgetId, isSyncing)
    }
  }

  fun updateRecentThreadsWidget(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetId: Int,
    isSyncing: Boolean = false,
  ) {
    val appContext = context.applicationContext
    val sessionGen = WidgetPreferences.getSessionGeneration(appContext)
    val views = RemoteViews(appContext.packageName, R.layout.widget_recent_threads)

    val themePref = WidgetPreferences.getThemePreference(appContext)
    val isDark = WidgetFormatting.isDarkTheme(appContext, themePref)
    val courseIdFilter = WidgetPreferences.getWidgetCourseId(appContext, appWidgetId)
    val courseMap = WidgetPreferences.getCourseMap(appContext)
    val selectedCourse = if (courseIdFilter > 0) courseMap[courseIdFilter] else null
    val syncStatus = WidgetPreferences.getSyncStatus(appContext)
    val hasApiKey = !SecureStoreTokenReader.readApiKey(appContext).isNullOrBlank()

    // Background & empty state text styling
    views.setInt(
      R.id.widget_root,
      "setBackgroundResource",
      if (isDark) R.drawable.widget_bg_dark else R.drawable.widget_bg_light,
    )
    views.setTextColor(R.id.widget_empty, WidgetFormatting.secondaryTextColor(isDark))

    // Header text
    val headerTitle = selectedCourse?.code?.ifBlank { selectedCourse.name }
      ?: appContext.getString(R.string.widget_title_default)
    views.setTextViewText(R.id.widget_title, headerTitle)

    val subtitleText = when {
      isSyncing -> appContext.getString(R.string.widget_syncing)
      !hasApiKey -> "Sign in to sync"
      else -> WidgetFormatting.formatRelativeSyncTime(syncStatus.lastSyncAt)
    }
    views.setTextViewText(R.id.widget_subtitle, subtitleText)

    // Header tap -> open course or home
    val headerUri = if (courseIdFilter > 0) "edgo://courses/$courseIdFilter" else "edgo://"
    val headerPendingIntent = PendingIntent.getActivity(
      appContext,
      10_000 + appWidgetId,
      WidgetNotificationHelper.buildAppDeepLinkIntent(appContext, headerUri),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    views.setOnClickPendingIntent(R.id.widget_header, headerPendingIntent)
    views.setOnClickPendingIntent(R.id.widget_empty, headerPendingIntent)

    // Refresh button tap
    val refreshIntent = Intent(appContext, RecentThreadsWidgetProvider::class.java).apply {
      action = ACTION_REFRESH
      putExtra(EXTRA_WIDGET_ID, appWidgetId)
    }
    val refreshPendingIntent = PendingIntent.getBroadcast(
      appContext,
      20_000 + appWidgetId,
      refreshIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    views.setOnClickPendingIntent(R.id.widget_refresh_btn, refreshPendingIntent)

    // RemoteViewsService adapter for scrollable ListView
    val serviceIntent = Intent(appContext, RecentThreadsRemoteViewsService::class.java).apply {
      putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
      // Unique URI prevents Android from reusing the same Factory across different widget instances
      data = Uri.parse("edgo-widget://recent/$appWidgetId/$courseIdFilter/$themePref")
    }
    @Suppress("DEPRECATION")
    views.setRemoteAdapter(R.id.widget_list, serviceIntent)
    views.setEmptyView(R.id.widget_list, R.id.widget_empty)

    val emptyMsg = if (hasApiKey) {
      appContext.getString(R.string.widget_empty_no_threads)
    } else {
      appContext.getString(R.string.widget_empty_signed_out)
    }
    views.setTextViewText(R.id.widget_empty, emptyMsg)

    // Explicit Activity template PendingIntent for ListView row fill-in intents
    val launchComponent = appContext.packageManager
      .getLaunchIntentForPackage(appContext.packageName)
      ?.component
    val itemTemplateIntent = Intent(Intent.ACTION_VIEW).apply {
      if (launchComponent != null) {
        component = launchComponent
      } else {
        setPackage(appContext.packageName)
      }
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    val mutableFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
    } else {
      PendingIntent.FLAG_UPDATE_CURRENT
    }
    val itemTemplatePendingIntent = PendingIntent.getActivity(
      appContext,
      30_000 + appWidgetId,
      itemTemplateIntent,
      mutableFlags,
    )
    views.setPendingIntentTemplate(R.id.widget_list, itemTemplatePendingIntent)

    WidgetPreferences.runIfSessionActive(appContext, sessionGen) {
      appWidgetManager.updateAppWidget(appWidgetId, views)
    }
  }

  fun updateCompactThreadsWidget(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetId: Int,
    isSyncing: Boolean = false,
  ) {
    val appContext = context.applicationContext
    val sessionGen = WidgetPreferences.getSessionGeneration(appContext)
    val views = RemoteViews(appContext.packageName, R.layout.widget_compact_threads)

    val themePref = WidgetPreferences.getThemePreference(appContext)
    val isDark = WidgetFormatting.isDarkTheme(appContext, themePref)
    val courseIdFilter = WidgetPreferences.getWidgetCourseId(appContext, appWidgetId)
    val courseMap = WidgetPreferences.getCourseMap(appContext)
    val selectedCourse = if (courseIdFilter > 0) courseMap[courseIdFilter] else null
    val syncStatus = WidgetPreferences.getSyncStatus(appContext)
    val hasApiKey = !SecureStoreTokenReader.readApiKey(appContext).isNullOrBlank()

    views.setInt(
      R.id.widget_root,
      "setBackgroundResource",
      if (isDark) R.drawable.widget_bg_dark else R.drawable.widget_bg_light,
    )

    val headerTitle = selectedCourse?.code?.ifBlank { selectedCourse.name } ?: "EdGo · Latest"
    views.setTextViewText(R.id.widget_title, headerTitle)

    val subtitleText = when {
      isSyncing -> appContext.getString(R.string.widget_syncing)
      !hasApiKey -> "Sign in"
      else -> WidgetFormatting.formatShortSyncTime(syncStatus.lastSyncAt)
    }
    views.setTextViewText(R.id.widget_subtitle, subtitleText)

    // Header tap -> open course or home
    val headerUri = if (courseIdFilter > 0) "edgo://courses/$courseIdFilter" else "edgo://"
    val headerPendingIntent = PendingIntent.getActivity(
      appContext,
      40_000 + appWidgetId,
      WidgetNotificationHelper.buildAppDeepLinkIntent(appContext, headerUri),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    views.setOnClickPendingIntent(R.id.widget_header, headerPendingIntent)
    views.setOnClickPendingIntent(R.id.widget_empty, headerPendingIntent)

    // Refresh button tap
    val refreshIntent = Intent(appContext, CompactThreadsWidgetProvider::class.java).apply {
      action = ACTION_REFRESH
      putExtra(EXTRA_WIDGET_ID, appWidgetId)
    }
    val refreshPendingIntent = PendingIntent.getBroadcast(
      appContext,
      50_000 + appWidgetId,
      refreshIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    views.setOnClickPendingIntent(R.id.widget_refresh_btn, refreshPendingIntent)

    val rowIds = intArrayOf(R.id.compact_row_0, R.id.compact_row_1, R.id.compact_row_2)
    val accentIds = intArrayOf(R.id.compact_accent_0, R.id.compact_accent_1, R.id.compact_accent_2)
    val titleIds = intArrayOf(R.id.compact_title_0, R.id.compact_title_1, R.id.compact_title_2)
    val metaIds = intArrayOf(R.id.compact_meta_0, R.id.compact_meta_1, R.id.compact_meta_2)

    val threads = if (hasApiKey) {
      WidgetPreferences.runIfSessionActive(appContext, sessionGen) {
        ThreadsDatabaseHelper.queryRecentThreads(appContext, courseIdFilter, COMPACT_ROW_LIMIT)
      } ?: return
    } else {
      emptyList()
    }

    val primaryColor = WidgetFormatting.primaryTextColor(isDark)
    val secondaryColor = WidgetFormatting.secondaryTextColor(isDark)
    val itemBgRes = if (isDark) R.drawable.widget_item_bg_dark else R.drawable.widget_item_bg_light

    if (threads.isEmpty()) {
      for (rowId in rowIds) {
        views.setViewVisibility(rowId, View.GONE)
      }
      views.setViewVisibility(R.id.widget_empty, View.VISIBLE)
      views.setTextColor(R.id.widget_empty, secondaryColor)
      views.setTextViewText(
        R.id.widget_empty,
        if (hasApiKey) appContext.getString(R.string.widget_empty_no_threads)
        else appContext.getString(R.string.widget_empty_signed_out),
      )
    } else {
      views.setViewVisibility(R.id.widget_empty, View.GONE)
      val nowMs = System.currentTimeMillis()
      for (i in 0 until COMPACT_ROW_LIMIT) {
        if (i < threads.size) {
          val t = threads[i]
          val course = courseMap[t.courseId]
          val courseCode = course?.code?.ifBlank { course.name } ?: "Course"
          val relTime = WidgetFormatting.formatRelativeIsoTime(t.updatedAt ?: t.createdAt, nowMs)
          val metaParts = mutableListOf(courseCode)
          if (!relTime.isNullOrEmpty()) metaParts.add(relTime)
          if (t.replyCount > 0) metaParts.add("${t.replyCount} replies")

          views.setViewVisibility(rowIds[i], View.VISIBLE)
          views.setInt(rowIds[i], "setBackgroundResource", itemBgRes)
          views.setInt(accentIds[i], "setColorFilter", WidgetFormatting.colourForCourse(t.courseId))
          views.setTextViewText(titleIds[i], t.title)
          views.setTextColor(titleIds[i], primaryColor)
          views.setTextViewText(metaIds[i], metaParts.joinToString(" · "))
          views.setTextColor(metaIds[i], secondaryColor)

          val threadUri = "edgo://courses/${t.courseId}/${t.number}"
          val rowPi = PendingIntent.getActivity(
            appContext,
            60_000 + appWidgetId * 10 + i,
            WidgetNotificationHelper.buildAppDeepLinkIntent(appContext, threadUri),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
          )
          views.setOnClickPendingIntent(rowIds[i], rowPi)
        } else {
          views.setViewVisibility(rowIds[i], View.GONE)
        }
      }
    }

    WidgetPreferences.runIfSessionActive(appContext, sessionGen) {
      if (threads.isEmpty() || !WidgetPreferences.isThreadsCleanupPending(appContext)) {
        appWidgetManager.updateAppWidget(appWidgetId, views)
      }
    }
  }
}
