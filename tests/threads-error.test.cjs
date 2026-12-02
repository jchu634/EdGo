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
    URLSearchParams,
    Response,
    require: (id) => {
      if (id in mocks) return mocks[id];
      return require(id);
    },
  });
  return mod.exports;
}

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
