package com.edgo.widgets

import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.view.View
import android.widget.RemoteViews
import android.widget.RemoteViewsService

class RecentThreadsRemoteViewsService : RemoteViewsService() {
  override fun onGetViewFactory(intent: Intent): RemoteViewsFactory {
    val appWidgetId = intent.getIntExtra(
      AppWidgetManager.EXTRA_APPWIDGET_ID,
      AppWidgetManager.INVALID_APPWIDGET_ID,
    )
    return RecentThreadsRemoteViewsFactory(applicationContext, appWidgetId)
  }
}

private class RecentThreadsRemoteViewsFactory(
  private val context: Context,
  private val appWidgetId: Int,
) : RemoteViewsService.RemoteViewsFactory {

  private var threads: List<WidgetThreadRow> = emptyList()
  private var courseMap: Map<Int, WidgetCourse> = emptyMap()
  private var isDark: Boolean = false
  private var loadedSessionGeneration: Long = -1L

  override fun onCreate() {
    loadData()
  }

  override fun onDataSetChanged() {
    loadData()
  }

  private fun loadData() {
    val sessionGen = WidgetPreferences.getSessionGeneration(context)
    val hasApiKey = !SecureStoreTokenReader.readApiKey(context).isNullOrBlank()
    isDark = WidgetFormatting.isDarkTheme(context, WidgetPreferences.getThemePreference(context))
    if (!hasApiKey) {
      courseMap = emptyMap()
      threads = emptyList()
      loadedSessionGeneration = sessionGen
      return
    }
    val courseFilter = WidgetPreferences.getWidgetCourseId(context, appWidgetId)
    val loaded = WidgetPreferences.runIfSessionActive(context, sessionGen) {
      if (!WidgetPreferences.ensureThreadsCleanupCompleted(context)) {
        return@runIfSessionActive null
      }
      val courses = WidgetPreferences.getCourseMap(context)
      val rows = ThreadsDatabaseHelper.queryRecentThreads(
        context = context,
        courseIdFilter = courseFilter,
        limit = 25,
      )
      courses to rows
    }
    if (loaded == null) {
      courseMap = emptyMap()
      threads = emptyList()
      loadedSessionGeneration = -1L
      return
    }
    courseMap = loaded.first
    threads = loaded.second
    loadedSessionGeneration = sessionGen
  }

  override fun onDestroy() {
    threads = emptyList()
    courseMap = emptyMap()
    loadedSessionGeneration = -1L
  }

  private fun isLoadedSessionValid(): Boolean {
    if (loadedSessionGeneration < 0L) return false
    return WidgetPreferences.runIfSessionActive(context, loadedSessionGeneration) {
      !WidgetPreferences.isThreadsCleanupPending(context)
    } ?: false
  }

  override fun getCount(): Int {
    if (threads.isEmpty() || !isLoadedSessionValid()) return 0
    return threads.size
  }

  override fun getViewAt(position: Int): RemoteViews {
    val rv = RemoteViews(context.packageName, R.layout.widget_recent_threads_item)
    if (!isLoadedSessionValid() || position < 0 || position >= threads.size) {
      rv.setViewVisibility(R.id.widget_item_root, View.GONE)
      return rv
    }

    val thread = threads[position]
    val course = courseMap[thread.courseId]
    val courseCode = course?.code?.ifBlank { course.name } ?: "Course"
    val relTime = WidgetFormatting.formatRelativeIsoTime(thread.updatedAt ?: thread.createdAt)
    val metaText = if (!relTime.isNullOrEmpty()) "$courseCode · $relTime" else courseCode

    val primaryColor = WidgetFormatting.primaryTextColor(isDark)
    val secondaryColor = WidgetFormatting.secondaryTextColor(isDark)
    val iconColor = WidgetFormatting.iconTintColor(isDark)
    val itemBgRes = if (isDark) R.drawable.widget_item_bg_dark else R.drawable.widget_item_bg_light

    rv.setInt(R.id.widget_item_root, "setBackgroundResource", itemBgRes)
    rv.setInt(R.id.widget_accent_bar, "setColorFilter", WidgetFormatting.colourForCourse(thread.courseId))

    rv.setViewVisibility(R.id.widget_item_pin, if (thread.isPinned) View.VISIBLE else View.GONE)
    rv.setTextViewText(R.id.widget_item_title, thread.title)
    rv.setTextColor(R.id.widget_item_title, primaryColor)

    rv.setTextViewText(R.id.widget_item_meta, metaText)
    rv.setTextColor(R.id.widget_item_meta, secondaryColor)

    if (thread.replyCount > 0) {
      val formattedReplies = WidgetFormatting.formatCompactCount(thread.replyCount)
      rv.setViewVisibility(R.id.widget_item_replies_group, View.VISIBLE)
      rv.setTextViewText(R.id.widget_item_replies, formattedReplies)
      rv.setContentDescription(
        R.id.widget_item_replies,
        context.resources.getQuantityString(R.plurals.widget_replies_cd, thread.replyCount, formattedReplies),
      )
      rv.setTextColor(R.id.widget_item_replies, primaryColor)
      rv.setInt(R.id.widget_item_replies_icon, "setColorFilter", iconColor)
    } else {
      rv.setViewVisibility(R.id.widget_item_replies_group, View.GONE)
    }

    val formattedViews = WidgetFormatting.formatCompactCount(thread.viewCount)
    rv.setTextViewText(R.id.widget_item_views, formattedViews)
    rv.setContentDescription(
      R.id.widget_item_views,
      context.resources.getQuantityString(R.plurals.widget_views_cd, thread.viewCount, formattedViews),
    )
    rv.setTextColor(R.id.widget_item_views, primaryColor)
    rv.setInt(R.id.widget_item_views_icon, "setColorFilter", iconColor)

    val formattedVotes = WidgetFormatting.formatCompactCount(thread.voteCount)
    rv.setTextViewText(R.id.widget_item_votes, formattedVotes)
    rv.setContentDescription(
      R.id.widget_item_votes,
      context.resources.getQuantityString(R.plurals.widget_votes_cd, thread.voteCount, formattedVotes),
    )
    rv.setTextColor(R.id.widget_item_votes, primaryColor)
    rv.setInt(R.id.widget_item_votes_icon, "setColorFilter", iconColor)

    val fillInIntent = Intent().apply {
      data = Uri.parse("edgo://courses/${thread.courseId}/${thread.number}")
    }
    rv.setOnClickFillInIntent(R.id.widget_item_root, fillInIntent)

    return rv
  }

  override fun getLoadingView(): RemoteViews? = null

  override fun getViewTypeCount(): Int = 1

  override fun getItemId(position: Int): Long =
    if (position in threads.indices) threads[position].id.toLong() else position.toLong()

  override fun hasStableIds(): Boolean = true
}
