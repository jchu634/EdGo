package com.edgo.widgets

import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

internal data class ApiThread(
  val id: Int,
  val courseId: Int,
  val title: String,
  val number: Int,
  val userId: Int,
  val type: String,
  val content: String,
  val document: String,
  val category: String,
  val subcategory: String,
  val subsubcategory: String,
  val starCount: Int,
  val viewCount: Int,
  val voteCount: Int,
  val replyCount: Int,
  val isPinned: Boolean,
  val isAnswered: Boolean,
  val isStudentAnswered: Boolean,
  val isStaffAnswered: Boolean,
  val isAnonymous: Boolean,
  val isStarred: Boolean,
  val isVoted: Boolean,
  val isSeen: Boolean,
  val userJson: String?,
  val createdAt: String,
  val updatedAt: String?,
)

internal class EdApiException(
  message: String,
  val statusCode: Int,
) : IOException(message) {
  val isAccessError: Boolean
    get() = statusCode == 403 || statusCode == 404 || message?.trim()?.equals("forbidden", ignoreCase = true) == true

  val isRetryable: Boolean
    get() = statusCode == 408 || statusCode == 429 || statusCode >= 500
}

internal object EdApiClient {
  private const val BASE_URL = "https://edstem.org/api"
  private const val CONNECT_TIMEOUT_MS = 6_000
  private const val READ_TIMEOUT_MS = 8_000

  fun fetchCourses(apiKey: String): List<WidgetCourse> {
    val body = executeGet("$BASE_URL/user", apiKey)
    return parseCoursesJson(body)
  }

  fun fetchThreads(apiKey: String, courseId: Int, limit: Int = 30): List<ApiThread> {
    val body = executeGet("$BASE_URL/courses/$courseId/threads?sort=new&limit=$limit", apiKey)
    return parseThreadsJson(courseId, body)
  }

  internal fun parseCoursesJson(rawJson: String): List<WidgetCourse> {
    val root = JSONObject(rawJson)
    if (!root.has("courses")) {
      if (root.has("message")) {
        throw EdApiException(root.optString("message", "API error"), 403)
      }
      throw EdApiException("Malformed courses response", 502)
    }
    val arr = root.optJSONArray("courses") ?: return emptyList()
    return buildList(arr.length()) {
      for (i in 0 until arr.length()) {
        val entry = arr.optJSONObject(i) ?: continue
        val course = entry.optJSONObject("course") ?: continue
        val id = course.optInt("id", -1)
        if (id <= 0) continue
        add(
          WidgetCourse(
            id = id,
            code = course.optString("code", ""),
            name = course.optString("name", ""),
            status = course.optString("status", "active"),
          ),
        )
      }
    }.sortedBy { it.id }
  }

  internal fun parseThreadsJson(courseId: Int, rawJson: String): List<ApiThread> {
    val root = JSONObject(rawJson)
    if (!root.has("threads") && root.has("message")) {
      val msg = root.optString("message", "API error").trim()
      throw EdApiException(msg.ifEmpty { "API error" }, 403)
    }
    val usersById = mutableMapOf<Int, JSONObject>()
    val usersArr: JSONArray? = root.optJSONArray("users")
    if (usersArr != null) {
      for (i in 0 until usersArr.length()) {
        val u = usersArr.optJSONObject(i) ?: continue
        val uid = u.optInt("id", -1)
        if (uid >= 0) {
          usersById[uid] = sanitizeUserObject(u)
        }
      }
    }

    val threadsArr = root.optJSONArray("threads") ?: return emptyList()
    return buildList(threadsArr.length()) {
      for (i in 0 until threadsArr.length()) {
        val t = threadsArr.optJSONObject(i) ?: continue
        val id = t.optInt("id", -1)
        if (id <= 0) continue
        val userId = t.optInt("user_id", 0)
        val embeddedUser = if (t.isNull("user")) null else t.optJSONObject("user")
        val resolvedUser = embeddedUser?.let { sanitizeUserObject(it) } ?: usersById[userId]
        val updatedAt = if (t.isNull("updated_at")) null else t.optString("updated_at", "").ifEmpty { null }
        val voteVal = if (t.isNull("vote")) 0 else t.optInt("vote", 0)

        add(
          ApiThread(
            id = id,
            courseId = courseId,
            title = t.optString("title", ""),
            number = t.optInt("number", 0),
            userId = userId,
            type = t.optString("type", "post"),
            content = t.optString("content", ""),
            document = t.optString("document", ""),
            category = t.optString("category", ""),
            subcategory = t.optString("subcategory", ""),
            subsubcategory = t.optString("subsubcategory", ""),
            starCount = t.optInt("star_count", 0),
            viewCount = t.optInt("view_count", 0),
            voteCount = t.optInt("vote_count", 0),
            replyCount = t.optInt("reply_count", 0),
            isPinned = t.optBoolean("is_pinned", false),
            isAnswered = t.optBoolean("is_answered", false),
            isStudentAnswered = t.optBoolean("is_student_answered", false),
            isStaffAnswered = t.optBoolean("is_staff_answered", false),
            isAnonymous = t.optBoolean("is_anonymous", false),
            isStarred = t.optBoolean("is_starred", false),
            isVoted = voteVal == 1,
            isSeen = t.optBoolean("is_seen", false),
            userJson = resolvedUser?.toString(),
            createdAt = t.optString("created_at", ""),
            updatedAt = updatedAt,
          ),
        )
      }
    }
  }

  private fun sanitizeUserObject(raw: JSONObject): JSONObject {
    val obj = JSONObject()
    obj.put("id", raw.optInt("id", 0))
    obj.put("name", raw.optString("name", ""))
    if (raw.isNull("avatar")) {
      obj.put("avatar", JSONObject.NULL)
    } else {
      obj.put("avatar", raw.optString("avatar", ""))
    }
    return obj
  }

  private fun executeGet(urlString: String, apiKey: String): String {
    val conn = (URL(urlString).openConnection() as HttpURLConnection).apply {
      requestMethod = "GET"
      connectTimeout = CONNECT_TIMEOUT_MS
      readTimeout = READ_TIMEOUT_MS
      setRequestProperty("Authorization", "Bearer $apiKey")
      setRequestProperty("Accept", "application/json")
      useCaches = false
    }
    return try {
      val code = conn.responseCode
      val stream = if (code in 200..299) conn.inputStream else conn.errorStream
      val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
      if (code !in 200..299) {
        var message = "HTTP $code"
        if (text.isNotEmpty()) {
          try {
            val parsed = JSONObject(text)
            val m = parsed.optString("message", "").trim()
            if (m.isNotEmpty()) message = m
          } catch (_: Exception) {
            // Keep HTTP status message
          }
        }
        throw EdApiException(message, code)
      }
      text
    } finally {
      conn.disconnect()
    }
  }
}
