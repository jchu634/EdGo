import { Context, Effect, Layer } from "effect";
import { MissingApiKeyError } from "@/src/lib/effect/errors";
import { getApiKey as getStoredApiKey } from "@/src/lib/storage";

export interface SessionServiceShape {
  /** Returns the current in-memory API key (hydrating lazily from SecureStore if needed). */
  readonly getApiKey: () => Effect.Effect<string, MissingApiKeyError>;
  /** Returns the current in-memory API key or null without failing. */
  readonly getOptionalApiKey: () => Effect.Effect<string | null>;
  /** Updates the in-memory API key and bumps sessionEpoch when the session changes. */
  readonly setApiKey: (apiKey: string | null) => Effect.Effect<number>;
  /** Returns the monotonic session epoch synchronously. */
  readonly getSessionEpochSync: () => number;
  /** Returns the monotonic session epoch as an Effect. */
  readonly getSessionEpoch: () => Effect.Effect<number>;
  /** Clears the in-memory API key and increments the session epoch. */
  readonly invalidateSession: () => Effect.Effect<number>;
}

export class SessionService extends Context.Service<
  SessionService,
  SessionServiceShape
>()("EdGo/SessionService") {}

interface SessionStore {
  apiKey: string | null;
  hydrated: boolean;
  epoch: number;
}

/**
 * Shared live session state across the foreground ManagedRuntime and background
 * tasks so sign-out/sign-in immediately invalidates in-flight sync work and
 * eliminates per-request SecureStore IPC.
 */
const liveSessionStore: SessionStore = {
  apiKey: null,
  hydrated: false,
  epoch: 0,
};

export function getLiveSessionEpoch(): number {
  return liveSessionStore.epoch;
}

export function setLiveSessionApiKey(apiKey: string | null): number {
  const changed =
    !liveSessionStore.hydrated || liveSessionStore.apiKey !== apiKey;
  liveSessionStore.apiKey = apiKey;
  liveSessionStore.hydrated = true;
  if (changed) {
    liveSessionStore.epoch += 1;
  }
  return liveSessionStore.epoch;
}

export function invalidateLiveSession(): number {
  liveSessionStore.apiKey = null;
  liveSessionStore.hydrated = true;
  liveSessionStore.epoch += 1;
  return liveSessionStore.epoch;
}

export function makeSessionService(options?: {
  store?: SessionStore;
  loadStoredApiKey?: () => Promise<string | null>;
}): SessionServiceShape {
  const store = options?.store ?? {
    apiKey: null,
    hydrated: false,
    epoch: 0,
  };
  const loadStoredApiKey = options?.loadStoredApiKey ?? getStoredApiKey;

  const getOptionalApiKey = (): Effect.Effect<string | null> =>
    Effect.gen(function* () {
      if (store.hydrated) {
        return store.apiKey;
      }
      const fetched = yield* Effect.tryPromise({
        try: () => loadStoredApiKey(),
        catch: () => null,
      }).pipe(Effect.catch(() => Effect.succeed(null)));

      // Only populate if nobody explicitly updated the session while reading SecureStore
      if (!store.hydrated) {
        store.apiKey = fetched;
        store.hydrated = true;
      }
      return store.apiKey;
    });

  const getApiKey = (): Effect.Effect<string, MissingApiKeyError> =>
    getOptionalApiKey().pipe(
      Effect.flatMap((key) =>
        key ? Effect.succeed(key) : Effect.fail(new MissingApiKeyError({})),
      ),
    );

  const setApiKey = (apiKey: string | null): Effect.Effect<number> =>
    Effect.sync(() => {
      const changed = !store.hydrated || store.apiKey !== apiKey;
      store.apiKey = apiKey;
      store.hydrated = true;
      if (changed) {
        store.epoch += 1;
      }
      return store.epoch;
    });

  const invalidateSession = (): Effect.Effect<number> =>
    Effect.sync(() => {
      store.apiKey = null;
      store.hydrated = true;
      store.epoch += 1;
      return store.epoch;
    });

  return {
    getApiKey,
    getOptionalApiKey,
    setApiKey,
    getSessionEpochSync: () => store.epoch,
    getSessionEpoch: () => Effect.sync(() => store.epoch),
    invalidateSession,
  };
}

export const LiveSessionServiceLayer = Layer.sync(SessionService, () =>
  makeSessionService({
    store: liveSessionStore,
    loadStoredApiKey: getStoredApiKey,
  }),
);

export function makeTestSessionLayer(initial?: {
  apiKey?: string | null;
  epoch?: number;
  loadStoredApiKey?: () => Promise<string | null>;
}) {
  const store: SessionStore = {
    apiKey: initial?.apiKey ?? null,
    hydrated: initial?.apiKey !== undefined,
    epoch: initial?.epoch ?? 0,
  };
  const service = makeSessionService({
    store,
    loadStoredApiKey: initial?.loadStoredApiKey ?? (async () => store.apiKey),
  });
  return {
    service,
    layer: Layer.succeed(SessionService, service),
  };
}
