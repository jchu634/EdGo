const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Effect, Layer } = require("effect");
const { HttpClient, HttpClientResponse } = require("effect/http");
const { registerEffectTestHooks } = require("./helpers/effectTestEnv.cjs");

registerEffectTestHooks();

const { EdApiClientLayer } = require("../src/lib/effect/edApiClient.ts");
const { AccessError } = require("../src/lib/effect/errors.ts");
const { makeTestSessionLayer } = require("../src/lib/effect/session.ts");
const {
  fetchThreadsFromApi,
  isThreadAccessError,
} = require("../src/lib/threads.ts");

function makeEdApiLayer(status, json) {
  const client = HttpClient.make((request) =>
    Effect.sync(() => {
      const webResponse = new Response(JSON.stringify(json), {
        status,
        headers: { "content-type": "application/json" },
      });
      return HttpClientResponse.fromWeb(request, webResponse);
    }),
  );
  const { layer: sessionLayer } = makeTestSessionLayer({
    apiKey: "test-token",
  });
  return EdApiClientLayer.pipe(
    Layer.provide(
      Layer.merge(Layer.succeed(HttpClient.HttpClient, client), sessionLayer),
    ),
  );
}

test("fetchThreadsFromApi surfaces HTTP 403 Forbidden as an AccessError", async () => {
  const layer = makeEdApiLayer(403, {
    code: "unknown",
    message: "Forbidden",
  });

  let caught = null;
  try {
    await Effect.runPromise(
      fetchThreadsFromApi(1006, { apiKey: "test-token" }).pipe(
        Effect.provide(layer),
      ),
    );
  } catch (err) {
    caught = err;
  }

  assert.ok(caught);
  assert.ok(caught instanceof AccessError);
  assert.equal(isThreadAccessError(caught), true);
  assert.match(String(caught.message), /Forbidden/);
});

test("fetchThreadsFromApi surfaces HTTP 200 inline Forbidden body as an AccessError", async () => {
  const layer = makeEdApiLayer(200, {
    code: "unknown",
    message: "Forbidden",
  });

  let caught = null;
  try {
    await Effect.runPromise(
      fetchThreadsFromApi(1006, { apiKey: "test-token" }).pipe(
        Effect.provide(layer),
      ),
    );
  } catch (err) {
    caught = err;
  }

  assert.ok(caught);
  assert.ok(caught instanceof AccessError);
  assert.equal(isThreadAccessError(caught), true);
  assert.match(String(caught.message), /Forbidden/);
});
