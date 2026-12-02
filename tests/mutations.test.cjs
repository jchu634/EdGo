const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const { Effect, Layer } = require("effect");
const { HttpClient, HttpClientResponse } = require("effect/http");
const ts = require("typescript");

function loadTsModule(relPath, mocks = {}) {
  const filename = path.resolve(relPath);
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: filename,
  }).outputText;

  const mod = { exports: {} };
  vm.runInNewContext(code, {
    exports: mod.exports,
    module: mod,
    console,
    TextDecoder,
    TextEncoder,
    URL,
    Response,
    require: (id) => {
      if (id in mocks) return mocks[id];
      return require(id);
    },
  });
  return mod.exports;
}

function loadMutations() {
  const edDocument = loadTsModule("src/lib/edDocument.ts");
  const schema = loadTsModule("src/lib/schema.ts");

  return loadTsModule("src/lib/mutations.ts", {
    "@/src/lib/drafts": {
      saveDraft: () => {},
      deleteDraft: () => {},
    },
    "@/src/lib/edDocument": edDocument,
    "@/src/lib/schema": schema,
    "@/src/db/schema": { threadsTable: {} },
    "@/src/lib/storage": {
      getApiKey: async () => "test-token-123",
      cacheParsedXml: () => {},
      cacheThreadDetail: () => {},
      getCachedThreadDetail: () => null,
      getCurrentUserSummary: () => ({ id: 7, name: "Tester", avatar: null }),
    },
  });
}

function makeMockHttpLayer(handler) {
  const recorded = [];
  const client = HttpClient.make((request) =>
    Effect.sync(() => {
      const bodyText =
        request.body._tag === "Uint8Array"
          ? new TextDecoder().decode(request.body.body)
          : undefined;
      const entry = {
        method: request.method,
        url: request.url,
        headers: request.headers,
        body: bodyText ? JSON.parse(bodyText) : undefined,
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
  return {
    layer: Layer.succeed(HttpClient.HttpClient, client),
    recorded,
  };
}

test("postThreadEffect sends POST /api/courses/<id>/threads matching edapi shape", async () => {
  const mutations = loadMutations();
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
    mutations
      .postThreadEffect(42, {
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
      })
      .pipe(Effect.provide(layer)),
  );

  assert.equal(res.thread.id, 9001);
  assert.equal(res.thread.number, 120);
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].method, "POST");
  assert.equal(recorded[0].url, "https://edstem.org/api/courses/42/threads");
  assert.equal(recorded[0].headers.authorization, "Bearer test-token-123");
  assert.deepEqual(recorded[0].body, {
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

test("editThreadEffect sends PUT /api/threads/<id> and decodes PutThreadResponse without vote/is_seen/comments", async () => {
  const mutations = loadMutations();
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
    mutations
      .editThreadEffect(9001, {
        type: "post",
        title: "Updated Title",
        content:
          '<document version="2.0"><paragraph>Updated body</paragraph></document>',
        category: "General",
      })
      .pipe(Effect.provide(layer)),
  );

  assert.equal(res.status, "ok");
  assert.equal(res.thread.title, "Updated Title");
  assert.equal(recorded[0].method, "PUT");
  assert.equal(recorded[0].url, "https://edstem.org/api/threads/9001");
  assert.deepEqual(recorded[0].body, {
    thread: {
      type: "post",
      title: "Updated Title",
      category: "General",
      content:
        '<document version="2.0"><paragraph>Updated body</paragraph></document>',
    },
  });
});

test("postCommentEffect sends POST /api/threads/<id>/comments for answers, comments, and replies", async () => {
  const mutations = loadMutations();
  const { layer, recorded } = makeMockHttpLayer((req) => ({
    status: 200,
    json: {
      comment: {
        id: 500 + recorded.length,
        user_id: 7,
        course_id: 42,
        thread_id: 9001,
        parent_id: req.body.comment.parent_id ?? null,
        type: req.body.comment.type,
        content: req.body.comment.content,
        is_anonymous: req.body.comment.is_anonymous,
        is_private: req.body.comment.is_private,
        created_at: "2026-12-01T02:00:00Z",
      },
    },
  }));

  // 1. Top-level answer (parent_id omitted)
  await Effect.runPromise(
    mutations
      .postCommentEffect(9001, {
        type: "answer",
        content:
          '<document version="2.0"><paragraph>Here is the answer</paragraph></document>',
        is_anonymous: false,
        is_private: false,
      })
      .pipe(Effect.provide(layer)),
  );

  // 2. Nested reply (parent_id included, type coerced to "comment")
  await Effect.runPromise(
    mutations
      .postCommentEffect(9001, {
        type: "answer",
        content:
          '<document version="2.0"><paragraph>Follow up</paragraph></document>',
        is_anonymous: true,
        is_private: false,
        parent_id: 501,
      })
      .pipe(Effect.provide(layer)),
  );

  assert.equal(recorded.length, 2);
  assert.equal(recorded[0].method, "POST");
  assert.equal(recorded[0].url, "https://edstem.org/api/threads/9001/comments");
  assert.deepEqual(recorded[0].body, {
    comment: {
      type: "answer",
      content:
        '<document version="2.0"><paragraph>Here is the answer</paragraph></document>',
      is_anonymous: false,
      is_private: false,
    },
  });
  assert.equal("parent_id" in recorded[0].body.comment, false);

  assert.deepEqual(recorded[1].body, {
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

test("editCommentEffect sends PUT /api/comments/<id> and surfaces server error messages", async () => {
  const mutations = loadMutations();
  const { layer, recorded } = makeMockHttpLayer((req) => {
    if (req.url.endsWith("/777")) {
      return {
        status: 403,
        json: { code: "forbidden", message: "You cannot edit this comment" },
      };
    }
    return {
      status: 200,
      json: {
        status: "ok",
        comment: {
          id: 501,
          user_id: 7,
          thread_id: 9001,
          type: "comment",
          content: req.body.comment.content,
          is_anonymous: false,
          is_private: false,
          created_at: "2026-12-01T02:00:00Z",
          updated_at: "2026-12-01T03:00:00Z",
        },
      },
    };
  });

  const ok = await Effect.runPromise(
    mutations
      .editCommentEffect(501, {
        content:
          '<document version="2.0"><paragraph>Fixed typo</paragraph></document>',
        type: "comment",
        is_anonymous: false,
        is_private: false,
      })
      .pipe(Effect.provide(layer)),
  );
  assert.equal(ok.comment.id, 501);
  assert.equal(recorded[0].method, "PUT");
  assert.equal(recorded[0].url, "https://edstem.org/api/comments/501");

  await assert.rejects(
    Effect.runPromise(
      mutations
        .editCommentEffect(777, {
          content:
            '<document version="2.0"><paragraph>Nope</paragraph></document>',
        })
        .pipe(Effect.provide(layer)),
    ),
    /You cannot edit this comment/,
  );
});

test("local thread detail merge helpers handle thread edit, nested replies, comment edits, and comment/answer switching", () => {
  const mutations = loadMutations();

  const baseDetail = {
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
      mutations.normalizeMutationComment(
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
  const editedThread = mutations.applyThreadEditToDetail(baseDetail, {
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
  assert.equal(editedThread.title, "New Title");
  assert.equal(editedThread.is_starred, true);
  assert.equal(editedThread.vote, 1);
  assert.equal(editedThread.comments.length, 1);

  // 2. Insert nested reply under comment #10
  const reply = mutations.normalizeMutationComment(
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
  const withReply = mutations.insertCommentIntoDetail(editedThread, reply);
  assert.equal(withReply.reply_count, 2);
  assert.equal(withReply.comments[0].comments.length, 1);
  assert.equal(withReply.comments[0].comments[0].id, 11);

  // 3. Edit comment #10 (omitting replies in response) preserves nested reply #11
  const editedComment = mutations.normalizeMutationComment(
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
  const afterCommentEdit = mutations.applyCommentEditToDetail(
    withReply,
    editedComment,
  );
  assert.equal(afterCommentEdit.comments[0].document, "Edited top");
  assert.equal(afterCommentEdit.comments[0].comments.length, 1);
  assert.equal(afterCommentEdit.comments[0].comments[0].id, 11);

  // 4. Switching top-level comment #10 to answer moves it to answers while keeping its replies
  const convertedToAnswer = mutations.normalizeMutationComment(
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
  const afterTypeSwitch = mutations.applyCommentEditToDetail(
    afterCommentEdit,
    convertedToAnswer,
  );
  assert.equal(afterTypeSwitch.comments.length, 0);
  assert.equal(afterTypeSwitch.answers.length, 1);
  assert.equal(afterTypeSwitch.answers[0].id, 10);
  assert.equal(afterTypeSwitch.answers[0].comments.length, 1);
});

test("submitWithDraftFallback retries 3 times on network failures, then notifies and returns message to drafts", async () => {
  const mutations = loadMutations();
  let attempts = 0;
  const retryAttempts = [];
  const delays = [];
  const savedDrafts = [];
  const deletedKeys = [];
  let notified = false;

  const draft = {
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

  const outcome = await mutations.submitWithDraftFallback(
    async () => {
      attempts += 1;
      throw new mutations.EdApiError("Network error editing comment", {
        isNetworkError: true,
      });
    },
    {
      draft,
      baseDelayMs: 100,
      sleep: async (ms) => {
        delays.push(ms);
      },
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

  assert.equal(outcome.status, "returned_to_drafts");
  assert.equal(attempts, 4); // 1 initial attempt + 3 retries
  assert.deepEqual(retryAttempts, [1, 2, 3]);
  assert.deepEqual(delays, [100, 200, 400]);
  assert.equal(notified, true);
  assert.equal(savedDrafts.length, 1);
  assert.equal(savedDrafts[0].key, draft.key);
  assert.equal(savedDrafts[0].body, draft.body);
  assert.equal(deletedKeys.length, 0);
});

test("submitWithDraftFallback succeeds on retry and deletes draft without notifying", async () => {
  const mutations = loadMutations();
  let attempts = 0;
  const deletedKeys = [];
  const savedDrafts = [];
  let notified = false;

  const draft = {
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

  const outcome = await mutations.submitWithDraftFallback(
    async () => {
      attempts += 1;
      if (attempts < 3) {
        throw new mutations.EdApiError("503 Service Unavailable", {
          status: 503,
          isNetworkError: true,
        });
      }
      return { ok: true };
    },
    {
      draft,
      sleep: async () => {},
      onNetworkFailure: async () => {
        notified = true;
      },
      saveDraftFn: (d) => savedDrafts.push(d),
      deleteDraftFn: (k) => deletedKeys.push(k),
    },
  );

  assert.equal(outcome.status, "succeeded");
  assert.deepEqual(outcome.result, { ok: true });
  assert.equal(attempts, 3);
  assert.equal(notified, false);
  assert.equal(savedDrafts.length, 0);
  assert.deepEqual(deletedKeys, [draft.key]);
});

test("submitWithDraftFallback does not retry non-network API errors like HTTP 403", async () => {
  const mutations = loadMutations();
  let attempts = 0;
  let notified = false;

  const outcome = await mutations.submitWithDraftFallback(
    async () => {
      attempts += 1;
      throw new mutations.EdApiError("Forbidden", {
        status: 403,
        isNetworkError: false,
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
      sleep: async () => {},
      onNetworkFailure: async () => {
        notified = true;
      },
      saveDraftFn: () => {},
      deleteDraftFn: () => {},
    },
  );

  assert.equal(outcome.status, "failed");
  assert.equal(attempts, 1);
  assert.equal(notified, false);
});
