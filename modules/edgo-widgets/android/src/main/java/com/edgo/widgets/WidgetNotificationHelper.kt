package com.edgo.widgets

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

internal data class CourseNewThreads(
  val course: WidgetCourse,
  val threads: List<PendingNotificationThread>,
)

internal object WidgetNotificationHelper {
  private const val TAG = "EdGoWidgetNotif"
  const val CHANNEL_ID = "edgo_new_threads"
  private const val SUMMARY_NOTIFICATION_ID = 42_000

  fun postNewThreadsNotification(
    context: Context,
    discoveries: List<CourseNewThreads>,
  ): Boolean {
    if (discoveries.isEmpty()) return false
    val appContext = context.applicationContext

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      val granted = ContextCompat.checkSelfPermission(
        appContext,
        Manifest.permission.POST_NOTIFICATIONS,
      ) == PackageManager.PERMISSION_GRANTED
      if (!granted) {
        Log.d(TAG, "POST_NOTIFICATIONS permission not granted; skipping notification")
        return false
      }
    }

    val manager = NotificationManagerCompat.from(appContext)
    if (!manager.areNotificationsEnabled()) {
      return false
    }

    ensureNotificationChannel(appContext)

    val totalCount = discoveries.sumOf { it.threads.size }
    val first = discoveries.first()
    val latestThread = discoveries
      .flatMap { d -> d.threads.map { d.course to it } }
      .maxByOrNull { (_, t) -> WidgetFormatting.parseIsoTimestampMs(t.createdAt) ?: 0L }
      ?: (first.course to first.threads.first())

    val title: String
    val body: String
    val deepLinkUri: String
    val notificationId: Int

    if (discoveries.size == 1) {
      val course = first.course
      val threads = first.threads
      val courseLabel = course.code.ifBlank { course.name.ifBlank { "Course ${course.id}" } }
      if (threads.size == 1) {
        val t = threads.first()
        title = "New thread in $courseLabel"
        body = t.title.ifBlank { "1 new discussion thread" }
        deepLinkUri = "edgo://courses/${course.id}/${t.number}"
      } else {
        title = "New threads in $courseLabel"
        val preview = latestThread.second.title.trim()
        body = if (preview.isNotEmpty()) {
          "${threads.size} new discussion threads · $preview"
        } else {
          "${threads.size} new discussion threads"
        }
        deepLinkUri = "edgo://courses/${course.id}"
      }
      notificationId = SUMMARY_NOTIFICATION_ID + (course.id % 10_000)
    } else {
      val firstLabel = first.course.code.ifBlank { "Course ${first.course.id}" }
      val extraCourses = discoveries.size - 1
      title = "New threads in $firstLabel +$extraCourses more"
      val preview = latestThread.second.title.trim()
      body = if (preview.isNotEmpty()) {
        "$totalCount new discussion threads · $preview"
      } else {
        "$totalCount new discussion threads"
      }
      deepLinkUri = "edgo://"
      notificationId = SUMMARY_NOTIFICATION_ID
    }

    val openIntent = buildAppDeepLinkIntent(appContext, deepLinkUri)
    val pendingIntent = PendingIntent.getActivity(
      appContext,
      notificationId,
      openIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    val smallIconRes = resolveNotificationIcon(appContext)
    val notification = NotificationCompat.Builder(appContext, CHANNEL_ID)
      .setSmallIcon(smallIconRes)
      .setColor(Color.parseColor("#70069E"))
      .setContentTitle(title)
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .setPriority(NotificationCompat.PRIORITY_DEFAULT)
      .setCategory(NotificationCompat.CATEGORY_SOCIAL)
      .setAutoCancel(true)
      .setContentIntent(pendingIntent)
      .build()

    return try {
      manager.notify(notificationId, notification)
      true
    } catch (err: SecurityException) {
      Log.w(TAG, "SecurityException posting notification", err)
      false
    }
  }

  internal fun buildAppDeepLinkIntent(context: Context, uriString: String): Intent {
    val launchComponent = context.packageManager
      .getLaunchIntentForPackage(context.packageName)
      ?.component

    return Intent(Intent.ACTION_VIEW, Uri.parse(uriString)).apply {
      if (launchComponent != null) {
        component = launchComponent
      } else {
        setPackage(context.packageName)
      }
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
  }

  private fun ensureNotificationChannel(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
    if (nm.getNotificationChannel(CHANNEL_ID) != null) return
    val channel = NotificationChannel(
      CHANNEL_ID,
      context.getString(R.string.widget_notif_channel_name),
      NotificationManager.IMPORTANCE_DEFAULT,
    ).apply {
      description = context.getString(R.string.widget_notif_channel_desc)
    }
    nm.createNotificationChannel(channel)
  }

  private fun resolveNotificationIcon(context: Context): Int {
    val resId = context.resources.getIdentifier(
      "notification_icon",
      "drawable",
      context.packageName,
    )
    if (resId != 0) return resId
    val appIcon = context.applicationInfo.icon
    return if (appIcon != 0) appIcon else android.R.drawable.ic_dialog_info
  }
}
