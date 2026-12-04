const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Effect, Layer } = require("effect");
const { HttpClient, HttpClientResponse } = require("effect/http");
const { loadTsModule } = require("./helpers/loadTsModule.cjs");

function loadThreads() {
  const schema = loadTsModule("src/lib/schema.ts");
  return loadTsModule("src/lib/threads.ts", {
    "@/src/lib/schema": schema,
    "@/src/db/schema": { threadsTable: {} },
    "@/src/lib/storage": {
      getApiKey: async () => "test-token",
    },
  });
}

function makeMockHttpLayer(status, json) {
  const client = HttpClient.make((request) =>
    Effect.sync(() => {
      const webResponse = new Response(JSON.stringify(json), {
        status,
        headers: { "content-type": "application/json" },
      });
      return HttpClientResponse.fromWeb(request, webResponse);
    }),
  );
  return Layer.succeed(HttpClient.HttpClient, client);
}

test("fetchThreadsFromApiEffect surfaces HTTP 403 Forbidden as an access ThreadApiError", async () => {
  const threads = loadThreads();
  const layer = makeMockHttpLayer(403, {
    code: "unknown",
    message: "Forbidden",
  });

  let caught = null;
  try {
    await Effect.runPromise(
      threads
        .fetchThreadsFromApiEffect(1006, { apiKey: "test-token" })
        .pipe(Effect.provide(layer)),
    );
  } catch (err) {
    caught = err;
  }

  assert.ok(caught);
  assert.equal(threads.isThreadAccessError(caught), true);
  assert.match(String(caught.message), /Forbidden/);
});

test("fetchThreadsFromApiEffect surfaces HTTP 200 inline Forbidden body as an access ThreadApiError", async () => {
  const threads = loadThreads();
  const layer = makeMockHttpLayer(200, {
    code: "unknown",
    message: "Forbidden",
  });

  let caught = null;
  try {
    await Effect.runPromise(
      threads
        .fetchThreadsFromApiEffect(1006, { apiKey: "test-token" })
        .pipe(Effect.provide(layer)),
    );
  } catch (err) {
    caught = err;
  }

  assert.ok(caught);
  assert.equal(threads.isThreadAccessError(caught), true);
  assert.match(String(caught.message), /Forbidden/);
});
