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
    // Built from the app's real drizzle/*.sql migrations (schema drift guard)
    val dbFile = File(tempFolder.root, "edgo.db")
    DrizzleMigrations.createMigratedDatabase(dbFile)
    return dbFile
  }

  private fun threadsTableInfo(dbFile: File): List<Triple<String, Boolean, String?>> {
    val db = SQLiteDatabase.openDatabase(dbFile.path, null, SQLiteDatabase.OPEN_READONLY)
    try {
      db.rawQuery("PRAGMA table_info(`threads`)", null).use { cursor ->
        val nameIdx = cursor.getColumnIndexOrThrow("name")
        val notNullIdx = cursor.getColumnIndexOrThrow("notnull")
        val defaultIdx = cursor.getColumnIndexOrThrow("dflt_value")
        val out = mutableListOf<Triple<String, Boolean, String?>>()
        while (cursor.moveToNext()) {
          val default = if (cursor.isNull(defaultIdx)) null else cursor.getString(defaultIdx)
          out.add(Triple(cursor.getString(nameIdx), cursor.getInt(notNullIdx) != 0, default))
        }
        return out
      }
    } finally {
      db.close()
    }
  }

  @Test
  fun drizzleSchemaContainsEveryColumnTheWidgetBinds() {
    val dbFile = createMigratedEdGoDb()
    val columns = threadsTableInfo(dbFile).map { it.first }.toSet()
    val missing = ThreadsDatabaseHelper.REQUIRED_THREAD_COLUMNS - columns
    assertTrue("drizzle/*.sql threads table is missing widget columns: $missing", missing.isEmpty())
  }

  @Test
  fun drizzleSchemaAddsNoNotNullColumnsWithoutDefaultsBeyondTheWidgetContract() {
    // The native upsert only binds REQUIRED_THREAD_COLUMNS; any extra NOT NULL column without a
    // default would make every widget write fail at runtime.
    val dbFile = createMigratedEdGoDb()
    val unsafe = threadsTableInfo(dbFile)
      .filter { (name, notNull, default) ->
        name !in ThreadsDatabaseHelper.REQUIRED_THREAD_COLUMNS && notNull && default == null
      }
      .map { it.first }
    assertTrue("Unsafe NOT NULL columns without defaults on threads: $unsafe", unsafe.isEmpty())
  }

  @Test
  fun preThreadDetailsSchemaStillSyncs() {
    // Users upgrading from builds before migration 0008 must keep working.
    val dbFile = File(tempFolder.root, "edgo-0007.db")
    DrizzleMigrations.createMigratedDatabase(dbFile, throughTag = "0007_ambitious_marten_broadcloak")
    val result = ThreadsDatabaseHelper.syncCourseThreads(
      dbFile = dbFile,
      courseId = 101,
      apiThreads = listOf(sampleThread(1, 101, 1, "Hi", "2026-05-10T10:00:00Z")),
    )
    assertEquals(CourseSyncDbStatus.OK, result.status)
    assertEquals(1, result.upsertedCount)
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
    assertEquals(CourseSyncDbStatus.SCHEMA_NOT_READY, result.status)
    assertTrue(!missing.exists())
    assertTrue(ThreadsDatabaseHelper.queryRecentThreads(missing).isEmpty())
  }

  @Test
  fun distinguishesOkSchemaNotReadyAndFailedDbWrites() {
    val dbFile = tempFolder.newFile("unmigrated.db")
    val db = SQLiteDatabase.openOrCreateDatabase(dbFile, null)
    try {
      db.execSQL("CREATE TABLE `threads` (`id` integer PRIMARY KEY NOT NULL, `title` text NOT NULL);")
    } finally {
      db.close()
    }

    val emptyOk = ThreadsDatabaseHelper.syncCourseThreads(dbFile, 101, emptyList())
    assertEquals(CourseSyncDbStatus.OK, emptyOk.status)

    val unmigrated = ThreadsDatabaseHelper.syncCourseThreads(
      dbFile = dbFile,
      courseId = 101,
      apiThreads = listOf(sampleThread(1, 101, 1, "Hi", "2026-05-10T10:00:00Z")),
    )
    assertEquals(CourseSyncDbStatus.SCHEMA_NOT_READY, unmigrated.status)
    assertEquals(0, unmigrated.upsertedCount)

    val corrupt = tempFolder.newFile("corrupt.db")
    corrupt.writeText("not-a-valid-sqlite-database")
    val failed = ThreadsDatabaseHelper.syncCourseThreads(
      dbFile = corrupt,
      courseId = 101,
      apiThreads = listOf(sampleThread(1, 101, 1, "Hi", "2026-05-10T10:00:00Z")),
    )
    assertEquals(CourseSyncDbStatus.FAILED, failed.status)
    assertEquals(0, failed.upsertedCount)
  }

  @Test
  fun filtersAggregateQueryToActiveCoursesBeforeLimitWhilePreservingArchivedSelection() {
    val dbFile = createMigratedEdGoDb()
    val nowMs = WidgetFormatting.parseIsoTimestampMs("2026-05-10T12:00:00Z")!!

    // Archived course 999 has the 3 newest threads
    ThreadsDatabaseHelper.syncCourseThreads(
      dbFile = dbFile,
      courseId = 999,
      apiThreads = listOf(
        sampleThread(10, 999, 1, "Archived 1", "2026-05-10T11:59:00Z"),
        sampleThread(11, 999, 2, "Archived 2", "2026-05-10T11:58:00Z"),
        sampleThread(12, 999, 3, "Archived 3", "2026-05-10T11:57:00Z"),
      ),
      nowMs = nowMs,
    )
    // Active course 101 has older threads
    ThreadsDatabaseHelper.syncCourseThreads(
      dbFile = dbFile,
      courseId = 101,
      apiThreads = listOf(
        sampleThread(20, 101, 1, "Active 1", "2026-05-10T11:00:00Z"),
        sampleThread(21, 101, 2, "Active 2", "2026-05-10T10:00:00Z"),
      ),
      nowMs = nowMs,
    )

    // Aggregate with activeCourseIds = {101} and limit 3 returns active threads, not archived
    val activeOnly = ThreadsDatabaseHelper.queryRecentThreads(
      dbFile = dbFile,
      courseIdFilter = WidgetPreferences.ALL_COURSES_ID,
      limit = 3,
      activeCourseIds = setOf(101),
    )
    assertEquals(listOf(20, 21), activeOnly.map { it.id })

    // No active courses -> returns empty list
    val noActive = ThreadsDatabaseHelper.queryRecentThreads(
      dbFile = dbFile,
      courseIdFilter = WidgetPreferences.ALL_COURSES_ID,
      limit = 3,
      activeCourseIds = emptySet(),
    )
    assertTrue(noActive.isEmpty())

    // Explicit positive courseId for archived course 999 still works
    val explicitArchived = ThreadsDatabaseHelper.queryRecentThreads(
      dbFile = dbFile,
      courseIdFilter = 999,
      limit = 3,
      activeCourseIds = setOf(101),
    )
    assertEquals(listOf(10, 11, 12), explicitArchived.map { it.id })

    // clearAllThreads removes all cached threads
    assertTrue(ThreadsDatabaseHelper.clearAllThreads(dbFile))
    assertTrue(ThreadsDatabaseHelper.queryRecentThreads(dbFile, 999, 10).isEmpty())
    assertTrue(ThreadsDatabaseHelper.queryRecentThreads(dbFile, 101, 10).isEmpty())
  }
}
