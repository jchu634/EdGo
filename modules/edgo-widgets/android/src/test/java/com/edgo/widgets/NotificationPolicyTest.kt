package com.edgo.widgets

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar
import java.util.TimeZone

class NotificationPolicyTest {
  private val utc: TimeZone = TimeZone.getTimeZone("UTC")

  private fun utcTime(year: Int, month: Int, day: Int, hour: Int, minute: Int = 0): Long {
    val cal = Calendar.getInstance(utc).apply {
      set(Calendar.YEAR, year)
      set(Calendar.MONTH, month - 1)
      set(Calendar.DAY_OF_MONTH, day)
      set(Calendar.HOUR_OF_DAY, hour)
      set(Calendar.MINUTE, minute)
      set(Calendar.SECOND, 0)
      set(Calendar.MILLISECOND, 0)
    }
    return cal.timeInMillis
  }

  @Test
  fun overnightSleepHoursWrapCorrectly() {
    val cfg = NotificationConfig(sleepHoursEnabled = true, sleepHoursStart = 23, sleepHoursEnd = 6)
    assertTrue(NotificationPolicy.isInSleepHours(cfg, utcTime(2026, 5, 10, 23, 15), utc))
    assertTrue(NotificationPolicy.isInSleepHours(cfg, utcTime(2026, 5, 11, 2, 0), utc))
    assertTrue(NotificationPolicy.isInSleepHours(cfg, utcTime(2026, 5, 11, 5, 59), utc))
    assertFalse(NotificationPolicy.isInSleepHours(cfg, utcTime(2026, 5, 11, 6, 0), utc))
    assertFalse(NotificationPolicy.isInSleepHours(cfg, utcTime(2026, 5, 11, 14, 0), utc))
    assertFalse(NotificationPolicy.isInSleepHours(cfg, utcTime(2026, 5, 11, 22, 59), utc))
  }

  @Test
  fun sameDaySleepHoursWindowWorks() {
    val cfg = NotificationConfig(sleepHoursEnabled = true, sleepHoursStart = 13, sleepHoursEnd = 15)
    assertFalse(NotificationPolicy.isInSleepHours(cfg, utcTime(2026, 5, 10, 12, 59), utc))
    assertTrue(NotificationPolicy.isInSleepHours(cfg, utcTime(2026, 5, 10, 13, 0), utc))
    assertTrue(NotificationPolicy.isInSleepHours(cfg, utcTime(2026, 5, 10, 14, 30), utc))
    assertFalse(NotificationPolicy.isInSleepHours(cfg, utcTime(2026, 5, 10, 15, 0), utc))
  }

  @Test
  fun hourlyAndFourHourFrequenciesRespectCooldown() {
    val now = utcTime(2026, 5, 10, 12, 0)
    val hourly = NotificationConfig(enabled = true, frequency = "hourly", sleepHoursEnabled = false)
    assertTrue(NotificationPolicy.shouldSendNotification(hourly, 0L, now, utc))
    assertFalse(NotificationPolicy.shouldSendNotification(hourly, now - 30 * 60_000L, now, utc))
    assertTrue(NotificationPolicy.shouldSendNotification(hourly, now - 60 * 60_000L, now, utc))

    val fourHour = NotificationConfig(enabled = true, frequency = "every_4_hours", sleepHoursEnabled = false)
    assertFalse(NotificationPolicy.shouldSendNotification(fourHour, now - 3 * 3_600_000L, now, utc))
    assertTrue(NotificationPolicy.shouldSendNotification(fourHour, now - 4 * 3_600_000L, now, utc))
  }

  @Test
  fun daily6pmOnlyFiresOncePerDayWithinWindow() {
    val cfg = NotificationConfig(enabled = true, frequency = "daily_6pm", sleepHoursEnabled = false)
    val noon = utcTime(2026, 5, 10, 12, 0)
    val sixPm = utcTime(2026, 5, 10, 18, 0)
    val sevenPm = utcTime(2026, 5, 10, 19, 0)
    val earlierToday = utcTime(2026, 5, 10, 17, 15)
    val yesterday = utcTime(2026, 5, 9, 18, 0)

    assertFalse(NotificationPolicy.shouldSendNotification(cfg, 0L, noon, utc))
    assertTrue(NotificationPolicy.shouldSendNotification(cfg, 0L, sixPm, utc))
    assertFalse(NotificationPolicy.shouldSendNotification(cfg, earlierToday, sixPm, utc))
    assertTrue(NotificationPolicy.shouldSendNotification(cfg, yesterday, sixPm, utc))
    assertFalse(NotificationPolicy.shouldSendNotification(cfg, 0L, sevenPm, utc))
  }

  @Test
  fun disabledNotificationsNeverSend() {
    val cfg = NotificationConfig(enabled = false, frequency = "hourly", sleepHoursEnabled = false)
    assertFalse(NotificationPolicy.shouldSendNotification(cfg, 0L, utcTime(2026, 5, 10, 12, 0), utc))
  }
}
