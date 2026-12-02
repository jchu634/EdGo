package com.edgo.widgets

import java.util.Calendar
import java.util.TimeZone

internal data class NotificationConfig(
  val enabled: Boolean = true,
  val frequency: String = "hourly",
  val sleepHoursEnabled: Boolean = true,
  val sleepHoursStart: Int = 23,
  val sleepHoursEnd: Int = 6,
)

internal object NotificationPolicy {
  private const val ONE_HOUR_MS = 3_600_000L
  private const val FOUR_HOURS_MS = 14_400_000L

  fun isInSleepHours(
    config: NotificationConfig,
    nowMs: Long = System.currentTimeMillis(),
    timeZone: TimeZone = TimeZone.getDefault(),
  ): Boolean {
    if (!config.sleepHoursEnabled) return false
    val start = config.sleepHoursStart
    val end = config.sleepHoursEnd
    if (start == end) return false

    val cal = Calendar.getInstance(timeZone).apply { timeInMillis = nowMs }
    val hour = cal.get(Calendar.HOUR_OF_DAY)

    return if (start > end) {
      hour >= start || hour < end
    } else {
      hour >= start && hour < end
    }
  }

  fun shouldSendNotification(
    config: NotificationConfig,
    lastNotifiedMs: Long,
    nowMs: Long = System.currentTimeMillis(),
    timeZone: TimeZone = TimeZone.getDefault(),
  ): Boolean {
    if (!config.enabled) return false
    if (isInSleepHours(config, nowMs, timeZone)) return false

    return when (config.frequency) {
      "hourly" -> nowMs - lastNotifiedMs >= ONE_HOUR_MS
      "every_4_hours" -> nowMs - lastNotifiedMs >= FOUR_HOURS_MS
      "daily_6pm" -> {
        val nowCal = Calendar.getInstance(timeZone).apply { timeInMillis = nowMs }
        val hour = nowCal.get(Calendar.HOUR_OF_DAY)
        if (hour < 17 || hour >= 19) return false
        if (lastNotifiedMs > 0L) {
          val lastCal = Calendar.getInstance(timeZone).apply { timeInMillis = lastNotifiedMs }
          val sameDay =
            lastCal.get(Calendar.YEAR) == nowCal.get(Calendar.YEAR) &&
              lastCal.get(Calendar.DAY_OF_YEAR) == nowCal.get(Calendar.DAY_OF_YEAR)
          if (sameDay) return false
        }
        true
      }
      else -> false
    }
  }
}
