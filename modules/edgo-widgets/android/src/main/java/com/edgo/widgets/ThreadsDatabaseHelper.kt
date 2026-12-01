package com.edgo.widgets

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.util.Log
import java.io.File

internal data class WidgetThreadRow(
  val id: Int,
  val courseId: Int,
  val number: Int,
  val title: String,
  val category: String,
  val replyCount: Int,
  val viewCount: Int,
  val voteCount: Int,
  val isPinned: Boolean,
  val isAnswered: Boolean,
  val isStaffAnswered: Boolean,
  val isSeen: Boolean,
  val createdAt: String,
  val updatedAt: String?,
)

internal enum class CourseSyncDbStatus {
  OK,
  SCHEMA_NOT_READY,
  FAILED,
}

internal data class CourseSyncDbResult(
  val upsertedCount: Int,
  val newThreads: List<ApiThread>,
  val status: CourseSyncDbStatus = CourseSyncDbStatus.OK,
)

/**
 * Direct SQLite reader/writer for expo-sqlite's `edgo.db` located at `<filesDir>/SQLite/edgo.db`.
 * Never creates an unmigrated database file; respects Drizzle's exact `threads` schema.
 */
internal object ThreadsDatabaseHelper {
  private const val TAG = "EdGoWidgetDb"
  private const val DB_DIR_NAME = "SQLite"
  private const val DB_FILE_NAME = "edgo.db"
  private const val BUSY_TIMEOUT_MS = 5_000
  private const val FRESH_THREAD_WINDOW_MS = 24L * 60L * 60L * 1000L

  fun getDatabaseFile(context: Context): File =
    File(File(context.applicationContext.filesDir, DB_DIR_NAME), DB_FILE_NAME)

  fun queryRecentThreads(
    context: Context,
    courseIdFilter: Int = WidgetPreferences.ALL_COURSES_ID,
    limit: Int = 25,
  ): List<WidgetThreadRow> {
    if (!WidgetPreferences.ensureThreadsCleanupCompleted(context)) {
      return emptyList()
    }
    val activeCourseIds = if (courseIdFilter <= 0) {
      WidgetPreferences.getCourses(context)
        .asSequence()
        .filter { it.status != "archived" }
        .map { it.id }
        .toSet()
    } else {
      null
    }
    return queryRecentThreads(getDatabaseFile(context), courseIdFilter, limit, activeCourseIds)
  }

  internal fun queryRecentThreads(
    dbFile: File,
    courseIdFilter: Int = WidgetPreferences.ALL_COURSES_ID,
    limit: Int = 25,
    activeCourseIds: Set<Int>? = null,
  ): List<WidgetThreadRow> {
    if (!dbFile.exists() || !dbFile.isFile) return emptyList()
    if (courseIdFilter <= 0 && activeCourseIds != null && activeCourseIds.isEmpty()) {
      return emptyList()
    }
    var db: SQLiteDatabase? = null
    return try {
      db = SQLiteDatabase.openDatabase(
        dbFile.path,
        null,
        SQLiteDatabase.OPEN_READONLY,
      )
      configureBusyTimeout(db)
      val columns = getThreadsTableColumns(db)
      if (!columns.contains("id") || !columns.contains("title") || !columns.contains("created_at")) {
        return emptyList()
      }

      val hasHidden = columns.contains("is_hidden")
      val hasReplyCount = columns.contains("reply_count")
      val hasUpdatedAt = columns.contains("updated_at")
      val hasSeen = columns.contains("is_seen")

      val whereParts = mutableListOf<String>()
      val args = mutableListOf<String>()
      if (hasHidden) {
        whereParts.add("is_hidden = 0")
      }
      if (courseIdFilter > 0) {
        whereParts.add("course_id = ?")
        args.add(courseIdFilter.toString())
      } else if (activeCourseIds != null) {
        val placeholders = activeCourseIds.joinToString(",") { "?" }
        whereParts.add("course_id IN ($placeholders)")
        for (id in activeCourseIds) {
          args.add(id.toString())
        }
      }
      val whereClause = if (whereParts.isEmpty()) "" else "WHERE ${whereParts.joinToString(" AND ")}"
      val orderExpr = if (hasUpdatedAt) "COALESCE(updated_at, created_at)" else "created_at"
      val replyCol = if (hasReplyCount) "reply_count" else "0"
      val seenCol = if (hasSeen) "is_seen" else "0"
      val updatedCol = if (hasUpdatedAt) "updated_at" else "NULL"

      val sql = """
        SELECT
          id, course_id, number, title, category,
          $replyCol, view_count, vote_count,
          is_pinned, is_answered, is_staff_answered, $seenCol,
          created_at, $updatedCol
        FROM threads
        $whereClause
        ORDER BY $orderExpr DESC
        LIMIT ?
      """.trimIndent()
      args.add(limit.coerceIn(1, 50).toString())

      val rows = mutableListOf<WidgetThreadRow>()
      db.rawQuery(sql, args.toTypedArray()).use { cursor ->
        while (cursor.moveToNext()) {
          rows.add(
            WidgetThreadRow(
              id = cursor.getInt(0),
              courseId = cursor.getInt(1),
              number = cursor.getInt(2),
              title = cursor.getString(3) ?: "",
              category = cursor.getString(4) ?: "",
              replyCount = cursor.getInt(5),
              viewCount = cursor.getInt(6),
              voteCount = cursor.getInt(7),
              isPinned = cursor.getInt(8) != 0,
              isAnswered = cursor.getInt(9) != 0,
              isStaffAnswered = cursor.getInt(10) != 0,
              isSeen = cursor.getInt(11) != 0,
              createdAt = cursor.getString(12) ?: "",
              updatedAt = if (cursor.isNull(13)) null else cursor.getString(13),
            ),
          )
        }
      }
      rows
    } catch (err: Exception) {
      Log.w(TAG, "Failed to query recent threads from edgo.db", err)
      emptyList()
    } finally {
      try {
        db?.close()
      } catch (_: Exception) {
      }
    }
  }

  fun syncCourseThreads(
    context: Context,
    courseId: Int,
    apiThreads: List<ApiThread>,
    nowMs: Long = System.currentTimeMillis(),
  ): CourseSyncDbResult {
    if (!WidgetPreferences.ensureThreadsCleanupCompleted(context)) {
      return CourseSyncDbResult(
        upsertedCount = 0,
        newThreads = emptyList(),
        status = CourseSyncDbStatus.FAILED,
      )
    }
    return syncCourseThreads(getDatabaseFile(context), courseId, apiThreads, nowMs)
  }

  internal fun syncCourseThreads(
    dbFile: File,
    courseId: Int,
    apiThreads: List<ApiThread>,
    nowMs: Long = System.currentTimeMillis(),
  ): CourseSyncDbResult {
    if (apiThreads.isEmpty()) {
      return CourseSyncDbResult(
        upsertedCount = 0,
        newThreads = emptyList(),
        status = CourseSyncDbStatus.OK,
      )
    }
    if (!dbFile.exists() || !dbFile.isFile) {
      return CourseSyncDbResult(
        upsertedCount = 0,
        newThreads = emptyList(),
        status = CourseSyncDbStatus.SCHEMA_NOT_READY,
      )
    }

    var db: SQLiteDatabase? = null
    return try {
      db = SQLiteDatabase.openDatabase(
        dbFile.path,
        null,
        SQLiteDatabase.OPEN_READWRITE,
      )
      configureBusyTimeout(db)

      val columns = getThreadsTableColumns(db)
      val requiredColumns = setOf(
        "id", "course_id", "title", "number", "user_id", "type", "content", "document",
        "category", "subcategory", "subsubcategory",
        "star_count", "view_count", "vote_count", "reply_count",
        "is_pinned", "is_answered", "is_student_answered", "is_staff_answered", "is_anonymous",
        "user", "created_at", "updated_at", "is_starred", "is_voted", "is_seen", "is_hidden",
      )
      if (!columns.containsAll(requiredColumns)) {
        Log.w(TAG, "edgo.db threads table is not yet migrated to expected schema; skipping native write")
        return CourseSyncDbResult(
          upsertedCount = 0,
          newThreads = emptyList(),
          status = CourseSyncDbStatus.SCHEMA_NOT_READY,
        )
      }

      val courseAlreadySeeded = hasAnyRowsForCourse(db, courseId)
      val existingIds = findExistingThreadIds(db, apiThreads.map { it.id })

      val newThreads = if (courseAlreadySeeded) {
        apiThreads.filter { !existingIds.contains(it.id) }
      } else {
        // First time syncing this course: only consider recently created threads as new
        // so initial seeding doesn't spam notifications for months-old threads.
        val cutoffMs = nowMs - FRESH_THREAD_WINDOW_MS
        apiThreads.filter { t ->
          val createdMs = WidgetFormatting.parseIsoTimestampMs(t.createdAt)
          createdMs != null && createdMs >= cutoffMs
        }
      }

      val upsertSql = """
        INSERT INTO threads (
          id, course_id, title, number, user_id, type, content, document,
          category, subcategory, subsubcategory,
          star_count, view_count, vote_count, reply_count,
          is_pinned, is_answered, is_student_answered, is_staff_answered, is_anonymous,
          user, created_at, updated_at, is_starred, is_voted, is_seen, is_hidden
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, 0
        )
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          number = excluded.number,
          type = excluded.type,
          content = excluded.content,
          document = excluded.document,
          category = excluded.category,
          subcategory = excluded.subcategory,
          subsubcategory = excluded.subsubcategory,
          star_count = excluded.star_count,
          view_count = excluded.view_count,
          vote_count = excluded.vote_count,
          reply_count = excluded.reply_count,
          is_pinned = excluded.is_pinned,
          is_answered = excluded.is_answered,
          is_student_answered = excluded.is_student_answered,
          is_staff_answered = excluded.is_staff_answered,
          is_anonymous = excluded.is_anonymous,
          user = excluded.user,
          created_at = excluded.created_at,
          updated_at = excluded.updated_at,
          is_starred = excluded.is_starred,
          is_voted = excluded.is_voted,
          is_hidden = excluded.is_hidden
      """.trimIndent()

      db.beginTransactionNonExclusive()
      try {
        val stmt = db.compileStatement(upsertSql)
        try {
          for (t in apiThreads) {
            stmt.clearBindings()
            stmt.bindLong(1, t.id.toLong())
            stmt.bindLong(2, courseId.toLong())
            stmt.bindString(3, t.title)
            stmt.bindLong(4, t.number.toLong())
            stmt.bindLong(5, t.userId.toLong())
            stmt.bindString(6, t.type)
            stmt.bindString(7, t.content)
            stmt.bindString(8, t.document)
            stmt.bindString(9, t.category)
            stmt.bindString(10, t.subcategory)
            stmt.bindString(11, t.subsubcategory)
            stmt.bindLong(12, t.starCount.toLong())
            stmt.bindLong(13, t.viewCount.toLong())
            stmt.bindLong(14, t.voteCount.toLong())
            stmt.bindLong(15, t.replyCount.toLong())
            stmt.bindLong(16, if (t.isPinned) 1L else 0L)
            stmt.bindLong(17, if (t.isAnswered) 1L else 0L)
            stmt.bindLong(18, if (t.isStudentAnswered) 1L else 0L)
            stmt.bindLong(19, if (t.isStaffAnswered) 1L else 0L)
            stmt.bindLong(20, if (t.isAnonymous) 1L else 0L)
            if (t.userJson != null) stmt.bindString(21, t.userJson) else stmt.bindNull(21)
            stmt.bindString(22, t.createdAt)
            if (t.updatedAt != null) stmt.bindString(23, t.updatedAt) else stmt.bindNull(23)
            stmt.bindLong(24, if (t.isStarred) 1L else 0L)
            stmt.bindLong(25, if (t.isVoted) 1L else 0L)
            stmt.bindLong(26, if (t.isSeen) 1L else 0L)
            stmt.executeInsert()
          }
        } finally {
          stmt.close()
        }

        markHiddenThreadsInTransaction(db, courseId, apiThreads)
        db.setTransactionSuccessful()
      } finally {
        db.endTransaction()
      }

      CourseSyncDbResult(
        upsertedCount = apiThreads.size,
        newThreads = newThreads,
        status = CourseSyncDbStatus.OK,
      )
    } catch (err: Exception) {
      Log.e(TAG, "Failed to sync threads for course $courseId into edgo.db", err)
      CourseSyncDbResult(
        upsertedCount = 0,
        newThreads = emptyList(),
        status = CourseSyncDbStatus.FAILED,
      )
    } finally {
      try {
        db?.close()
      } catch (_: Exception) {
      }
    }
  }

  fun clearAllThreads(context: Context): Boolean = clearAllThreads(getDatabaseFile(context))

  internal fun clearAllThreads(dbFile: File): Boolean {
    if (!dbFile.exists() || !dbFile.isFile) return true
    var db: SQLiteDatabase? = null
    return try {
      db = SQLiteDatabase.openDatabase(
        dbFile.path,
        null,
        SQLiteDatabase.OPEN_READWRITE,
      )
      configureBusyTimeout(db)
      if (getThreadsTableColumns(db).isNotEmpty()) {
        db.delete("threads", null, null)
      }
      true
    } catch (err: Exception) {
      Log.w(TAG, "Failed to clear threads from edgo.db", err)
      false
    } finally {
      try {
        db?.close()
      } catch (_: Exception) {
      }
    }
  }

  fun findSeenOrHiddenThreadIds(context: Context, ids: Collection<Int>): Set<Int> {
    if (!WidgetPreferences.ensureThreadsCleanupCompleted(context)) {
      return emptySet()
    }
    return findSeenOrHiddenThreadIds(getDatabaseFile(context), ids)
  }

  internal fun findSeenOrHiddenThreadIds(dbFile: File, ids: Collection<Int>): Set<Int> {
    if (ids.isEmpty() || !dbFile.exists() || !dbFile.isFile) return emptySet()
    var db: SQLiteDatabase? = null
    return try {
      db = SQLiteDatabase.openDatabase(
        dbFile.path,
        null,
        SQLiteDatabase.OPEN_READONLY,
      )
      configureBusyTimeout(db)
      val columns = getThreadsTableColumns(db)
      val predicates = mutableListOf<String>()
      if (columns.contains("is_seen")) predicates.add("is_seen != 0")
      if (columns.contains("is_hidden")) predicates.add("is_hidden != 0")
      if (predicates.isEmpty() || !columns.contains("id")) return emptySet()

      val condition = predicates.joinToString(" OR ")
      val idList = ids.distinct()
      val found = mutableSetOf<Int>()
      val chunkSize = 500
      var i = 0
      while (i < idList.size) {
        val chunk = idList.subList(i, minOf(i + chunkSize, idList.size))
        val placeholders = chunk.joinToString(",") { "?" }
        val args = chunk.map { it.toString() }.toTypedArray()
        db.rawQuery("SELECT id FROM threads WHERE id IN ($placeholders) AND ($condition)", args).use { cursor ->
          while (cursor.moveToNext()) {
            found.add(cursor.getInt(0))
          }
        }
        i += chunkSize
      }
      found
    } catch (err: Exception) {
      Log.w(TAG, "Failed to query seen/hidden thread IDs from edgo.db", err)
      emptySet()
    } finally {
      try {
        db?.close()
      } catch (_: Exception) {
      }
    }
  }

  private fun markHiddenThreadsInTransaction(
    db: SQLiteDatabase,
    courseId: Int,
    apiThreads: List<ApiThread>,
  ) {
    val nonPinned = apiThreads.filter { !it.isPinned }
    if (nonPinned.isEmpty()) return
    val minNum = nonPinned.minOf { it.number }
    val maxNum = nonPinned.maxOf { it.number }
    val returnedIds = apiThreads.map { it.id }
    if (returnedIds.isEmpty()) return

    val placeholders = returnedIds.joinToString(",") { "?" }
    val sql = """
      UPDATE threads
      SET is_hidden = 1
      WHERE course_id = ?
        AND is_hidden = 0
        AND is_pinned = 0
        AND number BETWEEN ? AND ?
        AND id NOT IN ($placeholders)
    """.trimIndent()
    val bindArgs = Array<Any>(3 + returnedIds.size) { idx ->
      when (idx) {
        0 -> courseId
        1 -> minNum
        2 -> maxNum
        else -> returnedIds[idx - 3]
      }
    }
    db.execSQL(sql, bindArgs)
  }

  private fun hasAnyRowsForCourse(db: SQLiteDatabase, courseId: Int): Boolean {
    db.rawQuery(
      "SELECT 1 FROM threads WHERE course_id = ? LIMIT 1",
      arrayOf(courseId.toString()),
    ).use { cursor ->
      return cursor.moveToFirst()
    }
  }

  private fun findExistingThreadIds(db: SQLiteDatabase, ids: List<Int>): Set<Int> {
    if (ids.isEmpty()) return emptySet()
    val found = mutableSetOf<Int>()
    val chunkSize = 500
    var i = 0
    while (i < ids.size) {
      val chunk = ids.subList(i, minOf(i + chunkSize, ids.size))
      val placeholders = chunk.joinToString(",") { "?" }
      val args = chunk.map { it.toString() }.toTypedArray()
      db.rawQuery("SELECT id FROM threads WHERE id IN ($placeholders)", args).use { cursor ->
        while (cursor.moveToNext()) {
          found.add(cursor.getInt(0))
        }
      }
      i += chunkSize
    }
    return found
  }

  private fun getThreadsTableColumns(db: SQLiteDatabase): Set<String> {
    val cols = mutableSetOf<String>()
    db.rawQuery("PRAGMA table_info(threads)", null).use { cursor ->
      val nameIndex = cursor.getColumnIndex("name")
      while (cursor.moveToNext()) {
        if (nameIndex >= 0) {
          cols.add(cursor.getString(nameIndex))
        }
      }
    }
    return cols
  }

  private fun configureBusyTimeout(db: SQLiteDatabase) {
    db.rawQuery("PRAGMA busy_timeout = $BUSY_TIMEOUT_MS", null).use {
      it.moveToFirst()
    }
  }
}
