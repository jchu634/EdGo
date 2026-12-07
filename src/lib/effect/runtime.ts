import { Layer, ManagedRuntime } from "effect";
import { FetchHttpClient, type HttpClient } from "effect/http";
import {
  createContext,
  createElement,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
} from "react";
import {
  type EdApiClient,
  EdApiClientLayer,
} from "@/src/lib/effect/edApiClient";
import {
  LiveSessionServiceLayer,
  type SessionService,
} from "@/src/lib/effect/session";
import {
  makeThreadStoreLayer,
  type ThreadStore,
} from "@/src/lib/effect/threadStore";
import { type Db, useOptionalDb } from "@/src/providers/dbProvider";

export type AppServices = SessionService | EdApiClient | ThreadStore;
export type AppRuntime = ManagedRuntime.ManagedRuntime<AppServices, never>;

export function makeAppLayer(options: {
  readonly db: Db;
  readonly httpClientLayer?: Layer.Layer<HttpClient.HttpClient>;
  readonly sessionLayer?: Layer.Layer<SessionService>;
  readonly edApiClientLayer?: Layer.Layer<EdApiClient>;
  readonly threadStoreLayer?: Layer.Layer<ThreadStore>;
}): Layer.Layer<AppServices> {
  const sessionLayer = options.sessionLayer ?? LiveSessionServiceLayer;
  const httpClientLayer = options.httpClientLayer ?? FetchHttpClient.layer;

  const edApiClientLayer =
    options.edApiClientLayer ??
    EdApiClientLayer.pipe(
      Layer.provide(Layer.merge(httpClientLayer, sessionLayer)),
    );

  const threadStoreLayer =
    options.threadStoreLayer ??
    makeThreadStoreLayer(options.db).pipe(Layer.provide(sessionLayer));

  return Layer.mergeAll(sessionLayer, edApiClientLayer, threadStoreLayer);
}

export function makeAppRuntime(layer: Layer.Layer<AppServices>): AppRuntime {
  return ManagedRuntime.make(layer);
}

export function createLiveAppRuntime(db: Db): AppRuntime {
  return makeAppRuntime(makeAppLayer({ db }));
}

const AppRuntimeContext = createContext<AppRuntime | null>(null);

export function useAppRuntime(): AppRuntime {
  const runtime = useContext(AppRuntimeContext);
  if (!runtime) {
    throw new Error("useAppRuntime must be used within AppRuntimeProvider");
  }
  return runtime;
}

export function useOptionalAppRuntime(): AppRuntime | null {
  return useContext(AppRuntimeContext);
}

export function AppRuntimeProvider({
  children,
  runtime: injectedRuntime,
}: {
  children: ReactNode;
  runtime?: AppRuntime;
}) {
  const db = useOptionalDb();

  const ownedRuntime = useMemo(() => {
    if (injectedRuntime) return null;
    if (!db) {
      throw new Error(
        "AppRuntimeProvider requires either a runtime prop or DbProvider",
      );
    }
    return createLiveAppRuntime(db);
  }, [db, injectedRuntime]);

  useEffect(() => {
    if (!ownedRuntime) return;
    return () => {
      void ownedRuntime.dispose();
    };
  }, [ownedRuntime]);

  const activeRuntime = injectedRuntime ?? ownedRuntime;

  return createElement(
    AppRuntimeContext.Provider,
    { value: activeRuntime },
    children,
  );
}
