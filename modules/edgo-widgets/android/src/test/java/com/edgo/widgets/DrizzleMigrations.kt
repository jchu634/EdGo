package com.edgo.widgets

import android.database.sqlite.SQLiteDatabase
import org.json.JSONObject
import java.io.File

/**
 * Builds test databases from the app's real Drizzle migrations (the `.sql` files in `drizzle/`)
 * instead of hand-written DDL, so any schema drift between the JS app and the
 * native widget code fails the Robolectric suite.
 */
internal object DrizzleMigrations {
  private const val BREAKPOINT = "--> statement-breakpoint"
  private const val DRIZZLE_DIR_PROPERTY = "edgo.drizzleDir"

  val drizzleDir: File by lazy { locateDrizzleDir() }

  private fun isDrizzleDir(dir: File): Boolean = File(dir, "meta/_journal.json").isFile

  private fun locateDrizzleDir(): File {
    System.getProperty(DRIZZLE_DIR_PROPERTY)?.let { configured ->
      val dir = File(configured)
      if (isDrizzleDir(dir)) return dir
    }
    var current: File? = File("").absoluteFile
    while (current != null) {
      val candidate = File(current, "drizzle")
      if (isDrizzleDir(candidate)) return candidate
      current = current.parentFile
    }
    throw IllegalStateException(
      "Could not locate drizzle/ migrations (set -D$DRIZZLE_DIR_PROPERTY or run from the repo)",
    )
  }

  /** Migration tags in journal order, e.g. `0000_slow_demogoblin`. */
  fun migrationTags(): List<String> {
    val entries = JSONObject(File(drizzleDir, "meta/_journal.json").readText()).getJSONArray("entries")
    return (0 until entries.length())
      .map { entries.getJSONObject(it) }
      .sortedBy { it.getInt("idx") }
      .map { it.getString("tag") }
  }

  fun statements(tag: String): List<String> =
    File(drizzleDir, "$tag.sql")
      .readText()
      .split(BREAKPOINT)
      .map { it.trim() }
      .filter { it.isNotEmpty() }

  /** Applies migrations in journal order, stopping after [throughTag] when given. */
  fun apply(db: SQLiteDatabase, throughTag: String? = null) {
    val tags = migrationTags()
    require(throughTag == null || throughTag in tags) { "Unknown migration tag: $throughTag" }
    for (tag in tags) {
      statements(tag).forEach(db::execSQL)
      if (tag == throughTag) return
    }
  }

  /** Creates (or replaces) [dbFile] with a fully migrated app schema. */
  fun createMigratedDatabase(dbFile: File, throughTag: String? = null) {
    dbFile.parentFile?.mkdirs()
    if (dbFile.exists()) dbFile.delete()
    val db = SQLiteDatabase.openOrCreateDatabase(dbFile, null)
    try {
      apply(db, throughTag)
    } finally {
      db.close()
    }
  }
}
