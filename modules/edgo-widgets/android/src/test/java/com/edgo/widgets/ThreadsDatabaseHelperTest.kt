package com.edgo.widgets

import android.database.sqlite.SQLiteDatabase
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class ThreadsDatabaseHelperTest {

  @get:Rule
  val tempFolder = TemporaryFolder()

  private fun createMigratedEdGoDb(): File {
    val dbFile = tempFolder.newFile("edgo.db")
    val db = SQLiteDatabase.openOrCreateDatabase(dbFile, null)
    try {
      // Exact Drizzle migrations 0000..0007
      db.execSQL(
        """
        CREATE TABLE `threads` (
          `id` integer PRIMARY KEY NOT NULL,
          `course_id` integer NOT NULL,
          `title` text NOT NULL,
          `number` integer NOT NULL,
          `user_id` integer NOT NULL,
          `type` text NOT NULL,
          `content` text NOT NULL,
          `document` text DEFAULT '' NOT NULL,
          `category` text DEFAULT '' NOT NULL,
          `subcategory` text DEFAULT '' NOT NULL,
          `subsubcategory` text DEFAULT '' NOT NULL,
          `star_count` integer DEFAULT 0 NOT NULL,
          `view_count` integer DEFAULT 0 NOT NULL,
          `vote_count` integer DEFAULT 0 NOT NULL,
          `is_pinned` integer DEFAULT false NOT NULL,
          `is_answered` integer DEFAULT false NOT NULL,
          `is_student_answered` integer DEFAULT false NOT NULL,
          `is_staff_answered` integer DEFAULT false NOT NULL,
          `is_anonymous` integer DEFAULT false NOT NULL,
          `user` text
        );
        """.trimIndent(),
      )
      db.execSQL("CREATE INDEX `threads_course_id_idx` ON `threads` (`course_id`);")
      db.execSQL("ALTER TABLE `threads` ADD `reply_count` integer DEFAULT 0 NOT NULL;")
      db.execSQL("ALTER TABLE `threads` ADD `created_at` text NOT NULL DEFAULT '';")
      db.execSQL("ALTER TABLE `threads` ADD `updated_at` text;")
      db.execSQL("ALTER TABLE `threads` ADD `is_starred` integer DEFAULT false NOT NULL;")
      db.execSQL("ALTER TABLE `threads` ADD `is_voted` integer DEFAULT false NOT NULL;")
      db.execSQL("ALTER TABLE `threads` ADD `is_seen` integer DEFAULT false NOT NULL;")
      db.execSQL("ALTER TABLE `threads` ADD `is_hidden` integer DEFAULT false NOT NULL;")
    } finally {
      db.close()
    }
    return dbFile
  }

  private fun sampleThread(
    id: Int,
    courseId: Int,
    number: Int,
    title: String,
    createdAt: String,
    updatedAt: String? = null,
    isPinned: Boolean = false,
    replyCount: Int = 0,
    isSeen: Boolean = false,
  ) = ApiThread(
    id = id,
    courseId = courseId,
    title = title,
    number = number,
    userId = 1,
    type = "question",
    content = "<document/>",
    document = "",
    category = "General",
    subcategory = "",
    subsubcategory = "",
    starCount = 0,
    viewCount = 10,
    voteCount = 1,
    replyCount = replyCount,
    isPinned = isPinned,
    isAnswered = false,
    isStudentAnswered = false,
    isStaffAnswered = false,
    isAnonymous = false,
    isStarred = false,
    isVoted = false,
    isSeen = isSeen,
    userJson = """{"id":1,"name":"Student","avatar":null}""",
    createdAt = createdAt,
    updatedAt = updatedAt,
  )

  @Test
  fun syncsUpsertsDetectsNewThreadsPreservesSeenAndMarksHidden() {
    val dbFile = createMigratedEdGoDb()
    val nowMs = WidgetFormatting.parseIsoTimestampMs("2026-05-10T12:00:00Z")!!

    // Initial seed: one old thread (5 days ago) and one recent thread (1 hour ago)
    val seedResult = ThreadsDatabaseHelper.syncCourseThreads(
      dbFile = dbFile,
      courseId = 101,
      apiThreads = listOf(
        sampleThread(1, 101, 10, "Old seeded thread", "2026-05-05T10:00:00Z", isSeen = true),
        sampleThread(2, 101, 11, "Will be hidden later", "2026-05-05T11:00:00Z"),
        sampleThread(3, 101, 12, "Fresh seeded thread", "2026-05-10T11:00:00Z"),
      ),
      nowMs = nowMs,
    )
    assertEquals(3, seedResult.upsertedCount)
    // Only the <24h thread is considered new on initial seed
    assertEquals(listOf(3), seedResult.newThreads.map { it.id })

    // Second sync: thread #11 (id 2) disappeared from [10..13], thread #13 (id 4) is brand new,
    // and thread #10 (id 1) is updated with new title & replyCount (isSeen=false in API must NOT overwrite local is_seen=1)
    val updateResult = ThreadsDatabaseHelper.syncCourseThreads(
      dbFile = dbFile,
      courseId = 101,
      apiThreads = listOf(
        sampleThread(1, 101, 10, "Updated title", "2026-05-05T10:00:00Z", updatedAt = "2026-05-10T12:05:00Z", replyCount = 5, isSeen = false),
        sampleThread(3, 101, 12, "Fresh seeded thread", "2026-05-10T11:00:00Z"),
        sampleThread(4, 101, 13, "Brand new thread", "2026-05-10T11:55:00Z"),
      ),
      nowMs = nowMs,
    )
    assertEquals(listOf(4), updateResult.newThreads.map { it.id })

    // Add a thread in another course (202) to verify courseId filtering
    ThreadsDatabaseHelper.syncCourseThreads(
      dbFile = dbFile,
      courseId = 202,
      apiThreads = listOf(
        sampleThread(9, 202, 1, "Other course thread", "2026-05-10T11:59:00Z"),
      ),
      nowMs = nowMs,
    )

    // Query all courses: thread 2 must be hidden; order is COALESCE(updated_at, created_at) DESC
    val allRecent = ThreadsDatabaseHelper.queryRecentThreads(dbFile, WidgetPreferences.ALL_COURSES_ID, 10)
    assertEquals(listOf(1, 9, 4, 3), allRecent.map { it.id })
    assertEquals("Updated title", allRecent[0].title)
    assertEquals(5, allRecent[0].replyCount)
    assertTrue("is_seen should be preserved on upsert", allRecent[0].isSeen)

    // Query single course 202
    val onlyCourse202 = ThreadsDatabaseHelper.queryRecentThreads(dbFile, 202, 10)
    assertEquals(listOf(9), onlyCourse202.map { it.id })
  }

  @Test
  fun doesNotCreateMissingDatabaseFile() {
    val missing = File(tempFolder.root, "does-not-exist.db")
    val result = ThreadsDatabaseHelper.syncCourseThreads(
      dbFile = missing,
      courseId = 1,
      apiThreads = listOf(sampleThread(1, 1, 1, "Hi", "2026-05-10T10:00:00Z")),
    )
    assertEquals(0, result.upsertedCount)
    assertTrue(!missing.exists())
    assertTrue(ThreadsDatabaseHelper.queryRecentThreads(missing).isEmpty())
  }
}
