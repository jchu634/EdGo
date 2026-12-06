import { Effect, Layer } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import type { Draft } from "@/src/lib/drafts";
import { EdApiClientLayer } from "@/src/lib/effect/edApiClient";
import { AccessError, NetworkError } from "@/src/lib/effect/errors";
import { makeTestSessionLayer } from "@/src/lib/effect/session";
import {
  applyCommentEditToDetail,
  applyThreadEditToDetail,
  editComment,
  editThread,
  insertCommentIntoDetail,
  normalizeMutationComment,
  postComment,
  postThread,
  submitWithDraftFallback,
} from "@/src/lib/mutations";
import type { ThreadDetail } from "@/src/lib/thread-detail";

interface RecordedRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown> | undefined;
}

function makeMockHttpLayer(
  handler: (entry: RecordedRequest) => {
    status: number;
    json?: unknown;
    text?: string;
  },
) {
  const recorded: RecordedRequest[] = [];
  const client = HttpClient.make((request) =>
    Effect.sync(() => {
      const bodyText =
        request.body._tag === "Uint8Array"
          ? new TextDecoder().decode(request.body.body)
          : undefined;
      const entry: RecordedRequest = {
        method: request.method,
        url: request.url,
        headers: request.headers as Record<string, string>,
        body: bodyText
          ? (JSON.parse(bodyText) as Record<string, unknown>)
          : undefined,
      };
      recorded.push(entry);
      const { status, json, text } = handler(entry);
      const webResponse = new Response(
        json !== undefined ? JSON.stringify(json) : (text ?? ""),
        {
          status,
          headers:
            json !== undefined
              ? { "content-type": "application/json" }
              : { "content-type": "text/plain" },
        },
      );
      return HttpClientResponse.fromWeb(request, webResponse);
    }),
  );
  const { layer: sessionLayer } = makeTestSessionLayer({
    apiKey: "test-token-123",
  });
  return {
    layer: EdApiClientLayer.pipe(
      Layer.provide(
        Layer.merge(Layer.succeed(HttpClient.HttpClient, client), sessionLayer),
      ),
    ),
    recorded,
  };
}

describe("mutations", () => {
  test("postThread sends POST /api/courses/<id>/threads matching edapi shape", async () => {
    const { layer, recorded } = makeMockHttpLayer(() => ({
      status: 200,
      json: {
        status: "ok",
        bot: { validation: { warnings: [], errors: [] } },
        thread: {
          id: 9001,
          user_id: 7,
          course_id: 42,
          number: 120,
          type: "question",
          title: "Help with Lab 3",
          content:
            '<document version="2.0"><paragraph>Stuck on Q2</paragraph></document>',
          document: "Stuck on Q2",
          category: "Labs",
          subcategory: "Lab 3",
          subsubcategory: "",
          is_pinned: false,
          is_private: true,
          is_anonymous: false,
          is_megathread: false,
          anonymous_comments: false,
          created_at: "2026-12-01T00:00:00Z",
          updated_at: null,
        },
      },
    }));

    const res = await Effect.runPromise(
      postThread(42, {
        type: "question",
        title: "Help with Lab 3",
        category: "Labs",
        subcategory: "Lab 3",
        subsubcategory: "",
        content:
          '<document version="2.0"><paragraph>Stuck on Q2</paragraph></document>',
        is_pinned: false,
        is_private: true,
        is_anonymous: false,
        is_megathread: false,
        anonymous_comments: false,
      }).pipe(Effect.provide(layer)),
    );

    expect(res.thread.id).toBe(9001);
    expect(res.thread.number).toBe(120);
    expect(recorded).toHaveLength(1);
    expect(recorded[0].method).toBe("POST");
    expect(recorded[0].url).toBe("https://edstem.org/api/courses/42/threads");
    expect(recorded[0].headers.authorization).toBe("Bearer test-token-123");
    expect(recorded[0].body).toEqual({
      thread: {
        type: "question",
        title: "Help with Lab 3",
        category: "Labs",
        subcategory: "Lab 3",
        subsubcategory: "",
        content:
          '<document version="2.0"><paragraph>Stuck on Q2</paragraph></document>',
        is_pinned: false,
        is_private: true,
        is_anonymous: false,
        is_megathread: false,
        anonymous_comments: false,
      },
    });
  });

  test("editThread sends PUT /api/threads/<id> and decodes PutThreadResponse without vote/is_seen/comments", async () => {
    const { layer, recorded } = makeMockHttpLayer(() => ({
      status: 200,
      json: {
        status: "ok",
        thread: {
          id: 9001,
          user_id: 7,
          course_id: 42,
          editor_id: 7,
          accepted_id: null,
          duplicate_id: null,
          number: 120,
          type: "post",
          title: "Updated Title",
          content:
            '<document version="2.0"><paragraph>Updated body</paragraph></document>',
          document: "Updated body",
          category: "General",
          subcategory: "",
          subsubcategory: "",
          flag_count: 0,
          star_count: 1,
          view_count: 5,
          unique_view_count: 3,
          vote_count: 2,
          reply_count: 0,
          unresolved_count: 0,
          is_locked: false,
          is_pinned: false,
          is_private: false,
          is_endorsed: false,
          is_answered: false,
          is_student_answered: false,
          is_staff_answered: false,
          is_archived: false,
          is_anonymous: false,
          is_megathread: false,
          anonymous_comments: false,
          approved_status: "approved",
          created_at: "2026-12-01T00:00:00Z",
          updated_at: "2026-12-01T01:00:00Z",
          deleted_at: null,
          pinned_at: null,
          anonymous_id: 0,
        },
      },
    }));

    const res = await Effect.runPromise(
      editThread(9001, {
        type: "post",
        title: "Updated Title",
        content:
          '<document version="2.0"><paragraph>Updated body</paragraph></document>',
        category: "General",
      }).pipe(Effect.provide(layer)),
    );

    expect(res.status).toBe("ok");
    expect(res.thread.title).toBe("Updated Title");
    expect(recorded[0].method).toBe("PUT");
    expect(recorded[0].url).toBe("https://edstem.org/api/threads/9001");
    expect(recorded[0].body).toEqual({
      thread: {
        type: "post",
        title: "Updated Title",
        category: "General",
        content:
          '<document version="2.0"><paragraph>Updated body</paragraph></document>',
      },
    });
  });

  test("postComment sends POST /api/threads/<id>/comments for answers, comments, and replies", async () => {
    const { layer, recorded } = makeMockHttpLayer((req) => {
      const comment = (req.body as { comment: Record<string, unknown> })
        .comment;
      return {
        status: 200,
        json: {
          comment: {
            id: 500 + recorded.length,
            user_id: 7,
            course_id: 42,
            thread_id: 9001,
            parent_id: comment.parent_id ?? null,
            type: comment.type,
            content: comment.content,
            is_anonymous: comment.is_anonymous,
            is_private: comment.is_private,
            created_at: "2026-12-01T02:00:00Z",
          },
        },
      };
    });

    // 1. Top-level answer (parent_id omitted)
    await Effect.runPromise(
      postComment(9001, {
        type: "answer",
        content:
          '<document version="2.0"><paragraph>Here is the answer</paragraph></document>',
        is_anonymous: false,
        is_private: false,
      }).pipe(Effect.provide(layer)),
    );

    // 2. Nested reply (parent_id included, type coerced to "comment")
    await Effect.runPromise(
      postComment(9001, {
        type: "answer",
        content:
          '<document version="2.0"><paragraph>Follow up</paragraph></document>',
        is_anonymous: true,
        is_private: false,
        parent_id: 501,
      }).pipe(Effect.provide(layer)),
    );

    expect(recorded).toHaveLength(2);
    expect(recorded[0].method).toBe("POST");
    expect(recorded[0].url).toBe(
      "https://edstem.org/api/threads/9001/comments",
    );
    expect(recorded[0].body).toEqual({
      comment: {
        type: "answer",
        content:
          '<document version="2.0"><paragraph>Here is the answer</paragraph></document>',
        is_anonymous: false,
        is_private: false,
      },
    });
    expect(
      "parent_id" in (recorded[0].body as { comment: object }).comment,
    ).toBe(false);

    expect(recorded[1].body).toEqual({
      comment: {
        type: "comment",
        content:
          '<document version="2.0"><paragraph>Follow up</paragraph></document>',
        is_anonymous: true,
        is_private: false,
        parent_id: 501,
      },
    });
  });

  test("editComment sends PUT /api/comments/<id> and surfaces server error messages", async () => {
    const { layer, recorded } = makeMockHttpLayer((req) => {
      if (req.url.endsWith("/777")) {
        return {
          status: 403,
          json: { code: "forbidden", message: "You cannot edit this comment" },
        };
      }
      const comment = (req.body as { comment: Record<string, unknown> })
        .comment;
      return {
        status: 200,
        json: {
          status: "ok",
          comment: {
            id: 501,
            user_id: 7,
            thread_id: 9001,
            type: "comment",
            content: comment.content,
            is_anonymous: false,
            is_private: false,
            created_at: "2026-12-01T02:00:00Z",
            updated_at: "2026-12-01T03:00:00Z",
          },
        },
      };
    });

    const ok = await Effect.runPromise(
      editComment(501, {
        content:
          '<document version="2.0"><paragraph>Fixed typo</paragraph></document>',
        type: "comment",
        is_anonymous: false,
        is_private: false,
      }).pipe(Effect.provide(layer)),
    );
    expect(ok.comment.id).toBe(501);
    expect(recorded[0].method).toBe("PUT");
    expect(recorded[0].url).toBe("https://edstem.org/api/comments/501");

    await expect(
      Effect.runPromise(
        editComment(777, {
          content:
            '<document version="2.0"><paragraph>Nope</paragraph></document>',
        }).pipe(Effect.provide(layer)),
      ),
    ).rejects.toThrow(/You cannot edit this comment/);
  });

  test("local thread detail merge helpers handle thread edit, nested replies, comment edits, and comment/answer switching", () => {
    const baseDetail: ThreadDetail = {
      id: 9001,
      user_id: 7,
      number: 120,
      type: "question",
      title: "Original",
      content: '<document version="2.0"><paragraph>Old</paragraph></document>',
      document: "Old",
      category: "General",
      subcategory: "",
      subsubcategory: "",
      star_count: 1,
      view_count: 10,
      unique_view_count: 8,
      vote_count: 2,
      reply_count: 1,
      is_pinned: false,
      is_answered: false,
      is_student_answered: false,
      is_staff_answered: false,
      is_anonymous: false,
      created_at: "2026-12-01T00:00:00Z",
      updated_at: null,
      is_starred: true,
      vote: 1,
      is_seen: true,
      comments: [
        normalizeMutationComment(
          {
            id: 10,
            user_id: 7,
            thread_id: 9001,
            type: "comment",
            content:
              '<document version="2.0"><paragraph>Top comment</paragraph></document>',
            is_anonymous: false,
            is_private: false,
            created_at: "2026-12-01T00:10:00Z",
          },
          42,
        ),
      ],
      answers: [],
    };

    // 1. Edit thread preserves vote, is_starred, comments
    const editedThread = applyThreadEditToDetail(baseDetail, {
      id: 9001,
      user_id: 7,
      number: 120,
      type: "question",
      title: "New Title",
      content: '<document version="2.0"><paragraph>New</paragraph></document>',
      category: "Labs",
      is_pinned: true,
      is_anonymous: false,
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T01:00:00Z",
    });
    expect(editedThread.title).toBe("New Title");
    expect(editedThread.is_starred).toBe(true);
    expect(editedThread.vote).toBe(1);
    expect(editedThread.comments).toHaveLength(1);

    // 2. Insert nested reply under comment #10
    const reply = normalizeMutationComment(
      {
        id: 11,
        user_id: 8,
        thread_id: 9001,
        parent_id: 10,
        type: "comment",
        content:
          '<document version="2.0"><paragraph>Nested</paragraph></document>',
        is_anonymous: false,
        is_private: false,
        created_at: "2026-12-01T00:20:00Z",
      },
      42,
    );
    const withReply = insertCommentIntoDetail(editedThread, reply);
    expect(withReply.reply_count).toBe(2);
    expect(withReply.comments[0].comments).toHaveLength(1);
    expect(withReply.comments[0].comments[0].id).toBe(11);

    // 3. Edit comment #10 (omitting replies in response) preserves nested reply #11
    const editedComment = normalizeMutationComment(
      {
        id: 10,
        user_id: 7,
        thread_id: 9001,
        type: "comment",
        content:
          '<document version="2.0"><paragraph>Edited top</paragraph></document>',
        is_anonymous: false,
        is_private: false,
        created_at: "2026-12-01T00:10:00Z",
        updated_at: "2026-12-01T00:30:00Z",
      },
      42,
    );
    const afterCommentEdit = applyCommentEditToDetail(withReply, editedComment);
    expect(afterCommentEdit.comments[0].document).toBe("Edited top");
    expect(afterCommentEdit.comments[0].comments).toHaveLength(1);
    expect(afterCommentEdit.comments[0].comments[0].id).toBe(11);

    // 4. Switching top-level comment #10 to answer moves it to answers while keeping its replies
    const convertedToAnswer = normalizeMutationComment(
      {
        id: 10,
        user_id: 7,
        thread_id: 9001,
        type: "answer",
        content:
          '<document version="2.0"><paragraph>Now an answer</paragraph></document>',
        is_anonymous: false,
        is_private: false,
        created_at: "2026-12-01T00:10:00Z",
      },
      42,
    );
    const afterTypeSwitch = applyCommentEditToDetail(
      afterCommentEdit,
      convertedToAnswer,
    );
    expect(afterTypeSwitch.comments).toHaveLength(0);
    expect(afterTypeSwitch.answers).toHaveLength(1);
    expect(afterTypeSwitch.answers[0].id).toBe(10);
    expect(afterTypeSwitch.answers[0].comments).toHaveLength(1);
  });

  test("submitWithDraftFallback retries 3 times on network failures, then notifies and returns message to drafts", async () => {
    let attempts = 0;
    const retryAttempts: number[] = [];
    const savedDrafts: Draft[] = [];
    const deletedKeys: string[] = [];
    let notified = false;

    const draft: Draft = {
      key: "draft:edit-comment:42:9001:501",
      kind: "edit-comment",
      courseId: 42,
      threadId: 9001,
      threadNumber: 120,
      threadTitle: "Test thread",
      commentId: 501,
      commentType: "comment",
      body: "Updated comment body",
      editorMode: "markdown",
      isAnonymous: false,
      isPrivate: false,
      updatedAt: 1000,
    };

    const outcome = await submitWithDraftFallback(
      async () => {
        attempts += 1;
        throw new NetworkError({ message: "Network error editing comment" });
      },
      {
        draft,
        baseDelayMs: 1,
        onRetry: (attempt) => {
          retryAttempts.push(attempt);
        },
        onNetworkFailure: async () => {
          notified = true;
        },
        saveDraftFn: (d) => savedDrafts.push(d),
        deleteDraftFn: (k) => deletedKeys.push(k),
      },
    );

    expect(outcome.status).toBe("returned_to_drafts");
    expect(attempts).toBe(4); // 1 initial attempt + 3 retries
    expect(retryAttempts).toEqual([1, 2, 3]);
    expect(notified).toBe(true);
    expect(savedDrafts).toHaveLength(1);
    expect(savedDrafts[0].key).toBe(draft.key);
    expect(savedDrafts[0].body).toBe(draft.body);
    expect(deletedKeys).toHaveLength(0);
  });

  test("submitWithDraftFallback succeeds on retry and deletes draft without notifying", async () => {
    let attempts = 0;
    const deletedKeys: string[] = [];
    const savedDrafts: Draft[] = [];
    let notified = false;

    const draft: Draft = {
      key: "draft:new-thread:42:abc",
      kind: "new-thread",
      draftId: "abc",
      courseId: 42,
      threadType: "question",
      title: "Help",
      category: "General",
      subcategory: "",
      subsubcategory: "",
      body: "Hello",
      editorMode: "markdown",
      isPrivate: false,
      isAnonymous: false,
      isPinned: false,
      isMegathread: false,
      anonymousComments: false,
      updatedAt: 1000,
    };

    const outcome = await submitWithDraftFallback(
      async () => {
        attempts += 1;
        if (attempts < 3) {
          throw new NetworkError({
            message: "503 Service Unavailable",
            status: 503,
          });
        }
        return { ok: true };
      },
      {
        draft,
        baseDelayMs: 1,
        onNetworkFailure: async () => {
          notified = true;
        },
        saveDraftFn: (d) => savedDrafts.push(d),
        deleteDraftFn: (k) => deletedKeys.push(k),
      },
    );

    expect(outcome.status).toBe("succeeded");
    if (outcome.status === "succeeded") {
      expect(outcome.result).toEqual({ ok: true });
    }
    expect(attempts).toBe(3);
    expect(notified).toBe(false);
    expect(savedDrafts).toHaveLength(0);
    expect(deletedKeys).toEqual([draft.key]);
  });

  test("submitWithDraftFallback does not retry non-network API errors like HTTP 403", async () => {
    let attempts = 0;
    let notified = false;

    const outcome = await submitWithDraftFallback(
      async () => {
        attempts += 1;
        throw new AccessError({
          message: "Forbidden",
          status: 403,
        });
      },
      {
        draft: {
          key: "draft:edit-thread:42:9001",
          kind: "edit-thread",
          courseId: 42,
          threadId: 9001,
          threadNumber: 120,
          threadType: "question",
          title: "T",
          category: "",
          subcategory: "",
          subsubcategory: "",
          body: "B",
          editorMode: "markdown",
          isPrivate: false,
          isAnonymous: false,
          isPinned: false,
          isMegathread: false,
          anonymousComments: false,
          updatedAt: 1000,
        },
        baseDelayMs: 1,
        onNetworkFailure: async () => {
          notified = true;
        },
        saveDraftFn: () => {},
        deleteDraftFn: () => {},
      },
    );

    expect(outcome.status).toBe("failed");
    expect(attempts).toBe(1);
    expect(notified).toBe(false);
  });
});
