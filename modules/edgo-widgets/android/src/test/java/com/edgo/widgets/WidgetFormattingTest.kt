package com.edgo.widgets

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class WidgetFormattingTest {

  @Test
  fun courseColoursCycleDeterministically() {
    assertEquals(WidgetFormatting.colourForCourse(0), WidgetFormatting.colourForCourse(5))
    assertEquals(WidgetFormatting.colourForCourse(1), WidgetFormatting.colourForCourse(6))
    assertEquals(WidgetFormatting.colourForCourse(2), WidgetFormatting.colourForCourse(7))
    assertEquals(WidgetFormatting.colourForCourse(3), WidgetFormatting.colourForCourse(8))
    assertEquals(WidgetFormatting.colourForCourse(4), WidgetFormatting.colourForCourse(9))
  }

  @Test
  fun compactCountFormatsThousandsCleanly() {
    assertEquals("0", WidgetFormatting.formatCompactCount(0))
    assertEquals("999", WidgetFormatting.formatCompactCount(999))
    assertEquals("1k", WidgetFormatting.formatCompactCount(1000))
    assertEquals("1.5k", WidgetFormatting.formatCompactCount(1500))
    assertEquals("12k", WidgetFormatting.formatCompactCount(12400))
  }

  @Test
  fun isoTimestampParsingHandlesMicrosecondsAndOffsets() {
    val a = WidgetFormatting.parseIsoTimestampMs("2026-05-10T10:15:30.123456+00:00")
    val b = WidgetFormatting.parseIsoTimestampMs("2026-05-10T10:15:30Z")
    val c = WidgetFormatting.parseIsoTimestampMs("2026-05-10T20:15:30+10:00")
    assertNotNull(a)
    assertNotNull(b)
    assertNotNull(c)
    assertEquals(b, c)
    assertNull(WidgetFormatting.parseIsoTimestampMs("not-a-date"))
    assertNull(WidgetFormatting.parseIsoTimestampMs(null))
  }

  @Test
  fun relativeSyncTimeFormatting() {
    val now = 1_700_000_000_000L
    assertEquals("Tap refresh to sync", WidgetFormatting.formatRelativeSyncTime(0L, now))
    assertEquals("Updated just now", WidgetFormatting.formatRelativeSyncTime(now - 20_000L, now))
    assertEquals("Updated 5m ago", WidgetFormatting.formatRelativeSyncTime(now - 5 * 60_000L, now))
    assertEquals("Updated 2h ago", WidgetFormatting.formatRelativeSyncTime(now - 2 * 3_600_000L, now))
    assertEquals("Updated 3d ago", WidgetFormatting.formatRelativeSyncTime(now - 3 * 86_400_000L, now))
  }
}
