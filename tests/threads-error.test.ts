import { Effect, Layer } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { EdApiClientLayer } from "@/src/lib/effect/edApiClient";
import { AccessError } from "@/src/lib/effect/errors";
import { makeTestSessionLayer } from "@/src/lib/effect/session";
import { fetchThreadsFromApi, isThreadAccessError } from "@/src/lib/threads";

function makeEdApiLayer(status: number, json: unknown) {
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

describe("fetchThreadsFromApi error handling", () => {
  test("surfaces HTTP 403 Forbidden as an AccessError", async () => {
    const layer = makeEdApiLayer(403, {
      code: "unknown",
      message: "Forbidden",
    });

    let caught: unknown = null;
    try {
      await Effect.runPromise(
        fetchThreadsFromApi(1006, { apiKey: "test-token" }).pipe(
          Effect.provide(layer),
        ),
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(AccessError);
    expect(isThreadAccessError(caught)).toBe(true);
    expect(String((caught as Error).message)).toMatch(/Forbidden/);
  });

  test("surfaces HTTP 200 inline Forbidden body as an AccessError", async () => {
    const layer = makeEdApiLayer(200, {
      code: "unknown",
      message: "Forbidden",
    });

    let caught: unknown = null;
    try {
      await Effect.runPromise(
        fetchThreadsFromApi(1006, { apiKey: "test-token" }).pipe(
          Effect.provide(layer),
        ),
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(AccessError);
    expect(isThreadAccessError(caught)).toBe(true);
    expect(String((caught as Error).message)).toMatch(/Forbidden/);
  });
});
