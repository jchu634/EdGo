package com.edgo.widgets

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class EdApiClientParserTest {

  @Test
  fun parsesCoursesFromUserResponse() {
    val json = """
      {
        "courses": [
          { "course": { "id": 200, "code": "COMP2000", "name": "Algorithms", "status": "archived" } },
          { "course": { "id": 100, "code": "CS101", "name": "Intro CS", "status": "active" } }
        ]
      }
    """.trimIndent()

    val courses = EdApiClient.parseCoursesJson(json)
    assertEquals(2, courses.size)
    assertEquals(100, courses[0].id)
    assertEquals("CS101", courses[0].code)
    assertEquals("active", courses[0].status)
    assertEquals(200, courses[1].id)
    assertEquals("archived", courses[1].status)
  }

  @Test
  fun parsesThreadsWithEmbeddedAndFallbackUsers() {
    val json = """
      {
        "users": [
          { "id": 42, "name": "Ada Lovelace", "avatar": null }
        ],
        "threads": [
          {
            "id": 9001,
            "user_id": 42,
            "number": 12,
            "type": "question",
            "title": "Recursion help",
            "content": "<document><paragraph>Hi</paragraph></document>",
            "document": "Hi",
            "category": "Assignments",
            "subcategory": "",
            "subsubcategory": "",
            "star_count": 2,
            "view_count": 50,
            "vote_count": 4,
            "reply_count": 3,
            "is_pinned": true,
            "is_answered": true,
            "is_student_answered": false,
            "is_staff_answered": true,
            "is_anonymous": false,
            "is_starred": true,
            "vote": 1,
            "is_seen": false,
            "created_at": "2026-05-10T10:00:00Z",
            "updated_at": null,
            "user": null
          }
        ]
      }
    """.trimIndent()

    val threads = EdApiClient.parseThreadsJson(100, json)
    assertEquals(1, threads.size)
    val t = threads[0]
    assertEquals(9001, t.id)
    assertEquals(100, t.courseId)
    assertEquals(12, t.number)
    assertEquals("Recursion help", t.title)
    assertTrue(t.isPinned)
    assertTrue(t.isVoted)
    assertTrue(t.isStarred)
    assertFalse(t.isSeen)
    assertNull(t.updatedAt)
    assertTrue(t.userJson?.contains("Ada Lovelace") == true)
  }

  @Test(expected = EdApiException::class)
  fun throwsAccessErrorOnInlineForbiddenPayload() {
    EdApiClient.parseThreadsJson(100, """{"message": "Forbidden", "code": "forbidden"}""")
  }
}
