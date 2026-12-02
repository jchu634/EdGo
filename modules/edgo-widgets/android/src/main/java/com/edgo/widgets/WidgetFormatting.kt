package com.edgo.widgets

import android.content.Context
import android.content.res.Configuration
import android.graphics.Color
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

internal object WidgetFormatting {
  private val COURSE_COLOURS = intArrayOf(
    Color.parseColor("#16DB93"),
    Color.parseColor("#F72585"),
    Color.parseColor("#014D3A"),
    Color.parseColor("#6A66A3"),
    Color.parseColor("#FF7F11"),
  )

  private val FALLBACK_COURSE_COLOUR = Color.parseColor("#D1D5DB")

  fun colourForCourse(courseId: Int): Int {
    if (courseId < 0) return FALLBACK_COURSE_COLOUR
    val idx = Math.floorMod(courseId, COURSE_COLOURS.size)
    return COURSE_COLOURS[idx]
  }

  fun isDarkTheme(context: Context, themePreference: String): Boolean {
    return when (themePreference) {
      "dark" -> true
      "light" -> false
      else -> {
        val uiMode = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
        uiMode == Configuration.UI_MODE_NIGHT_YES
      }
    }
  }

  fun primaryTextColor(isDark: Boolean): Int =
    if (isDark) Color.parseColor("#FFFFFF") else Color.parseColor("#0F172A")

  fun secondaryTextColor(isDark: Boolean): Int =
    if (isDark) Color.parseColor("#CBD5E1") else Color.parseColor("#4B5563")

  fun iconTintColor(isDark: Boolean): Int =
    if (isDark) Color.parseColor("#FFFFFF") else Color.parseColor("#0F172A")

  fun formatCompactCount(count: Int): String {
    return when {
      count >= 10_000 -> "${count / 1_000}k"
      count >= 1_000 -> String.format(Locale.US, "%.1fk", count / 1_000.0).replace(".0k", "k")
      else -> count.toString()
    }
  }

  fun formatRelativeSyncTime(timestampMs: Long, nowMs: Long = System.currentTimeMillis()): String {
    if (timestampMs <= 0L) return "Tap refresh to sync"
    val diffMs = (nowMs - timestampMs).coerceAtLeast(0L)
    val minutes = diffMs / 60_000L
    val hours = minutes / 60L
    val days = hours / 24L
    return when {
      minutes < 1L -> "Updated just now"
      minutes < 60L -> "Updated ${minutes}m ago"
      hours < 24L -> "Updated ${hours}h ago"
      else -> "Updated ${days}d ago"
    }
  }

  fun formatShortSyncTime(timestampMs: Long, nowMs: Long = System.currentTimeMillis()): String {
    if (timestampMs <= 0L) return ""
    val diffMs = (nowMs - timestampMs).coerceAtLeast(0L)
    val minutes = diffMs / 60_000L
    val hours = minutes / 60L
    val days = hours / 24L
    return when {
      minutes < 1L -> "Just now"
      minutes < 60L -> "${minutes}m ago"
      hours < 24L -> "${hours}h ago"
      else -> "${days}d ago"
    }
  }

  fun parseIsoTimestampMs(iso: String?): Long? {
    if (iso.isNullOrBlank()) return null
    val trimmed = iso.trim()
    // Normalize fractional seconds beyond 3 digits (e.g. .123456+00:00 -> .123+00:00)
    val normalized = trimmed.replace(Regex("""(\.\d{3})\d+"""), "$1")
    val patterns = arrayOf(
      "yyyy-MM-dd'T'HH:mm:ss.SSSXXX",
      "yyyy-MM-dd'T'HH:mm:ssXXX",
      "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
      "yyyy-MM-dd'T'HH:mm:ss'Z'",
    )
    for (pattern in patterns) {
      try {
        val sdf = SimpleDateFormat(pattern, Locale.US).apply {
          timeZone = TimeZone.getTimeZone("UTC")
          isLenient = false
        }
        val parsed = sdf.parse(normalized)
        if (parsed != null) return parsed.time
      } catch (_: Exception) {
        // Try next format
      }
    }
    return null
  }

  fun formatRelativeIsoTime(iso: String?, nowMs: Long = System.currentTimeMillis()): String? {
    val ts = parseIsoTimestampMs(iso) ?: return null
    val diffMs = (nowMs - ts).coerceAtLeast(0L)
    val minutes = diffMs / 60_000L
    val hours = minutes / 60L
    val days = hours / 24L
    return when {
      minutes < 1L -> "now"
      minutes < 60L -> "${minutes}m"
      hours < 24L -> "${hours}h"
      days < 30L -> "${days}d"
      else -> "${days / 30L}mo"
    }
  }
}
