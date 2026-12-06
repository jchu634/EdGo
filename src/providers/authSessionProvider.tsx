import type React from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { clearCourseSearch } from "@/src/lib/courseSearchStore";
import { clearAllDrafts } from "@/src/lib/drafts";
import { useAppRuntime } from "@/src/lib/effect/runtime";
import {
  invalidateLiveSession,
  SessionService,
  setLiveSessionApiKey,
} from "@/src/lib/effect/session";
import { ThreadStore } from "@/src/lib/effect/threadStore";
import {
  clearCourseCache,
  clearLastNotifiedTimestamp,
  clearApiKey as clearStoredApiKey,
  clearUserProfile,
  getApiKey as getStoredApiKey,
  isPendingWidgetSessionReset,
  setPendingWidgetSessionReset,
  setApiKey as setStoredApiKey,
} from "@/src/lib/storage";
import { clearParsedXmlCache } from "@/src/lib/threadDetailStore";
import { clearAndroidWidgetSession, syncWidgetConfig } from "@/src/lib/widgets";

interface AuthSessionContextValue {
  apiKey: string | null;
  setApiKey: (key: string) => Promise<void>;
  clearApiKey: () => Promise<void>;
}

const AuthSessionContext = createContext<AuthSessionContextValue>({
  apiKey: null,
  setApiKey: async () => {},
  clearApiKey: async () => {},
});

export function useAuthSession() {
  return useContext(AuthSessionContext);
}

/**
 * Owns the active Ed API token, Effect SessionService synchronization,
 * sign-in/sign-out lifecycle, and single-writer SQLite + widget session cleanup.
 */
export function AuthSessionProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  // AppRuntimeProvider always wraps AuthSessionProvider, so every SQLite write
  // on sign-out goes through the ThreadStore semaphore (single writer).
  const runtime = useAppRuntime();
  const [apiKey, setApiKeyState] = useState<string | null>(null);
  const [sessionLoaded, setSessionLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const key = await getStoredApiKey();
        if (cancelled) return;

        try {
          if (isPendingWidgetSessionReset()) {
            if (clearAndroidWidgetSession()) {
              setPendingWidgetSessionReset(false);
            }
          }
        } catch (err) {
          console.error(
            "[AuthSessionProvider] Failed to check pending widget reset:",
            err,
          );
        }

        setLiveSessionApiKey(key);
        void runtime.runPromise(
          SessionService.use((session) => session.setApiKey(key)),
        );
        if (key) {
          syncWidgetConfig(undefined, { refresh: true });
        }
        setApiKeyState(key);
      } catch (err) {
        console.error("[AuthSessionProvider] Failed to load API key:", err);
      } finally {
        if (!cancelled) {
          setSessionLoaded(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [runtime]);

  const handleSetApiKey = useCallback(
    async (key: string) => {
      // Always clear any prior native widget session before storing a new key so sign-in
      // fails closed even if a previous sign-out could not persist any reset marker.
      if (!clearAndroidWidgetSession()) {
        throw new Error(
          "Failed to clear previous session widget data before sign-in",
        );
      }
      try {
        setPendingWidgetSessionReset(false);
      } catch {
        // Storage may not be initialized yet
      }
      await setStoredApiKey(key);
      setLiveSessionApiKey(key);
      await runtime.runPromise(
        SessionService.use((session) => session.setApiKey(key)),
      );
      setApiKeyState(key);
      syncWidgetConfig(undefined, { refresh: true });
    },
    [runtime],
  );

  const handleClearApiKey = useCallback(async () => {
    try {
      setPendingWidgetSessionReset(true);
    } catch {
      // Storage may not be initialized yet
    }
    await clearStoredApiKey();
    invalidateLiveSession();
    try {
      await runtime.runPromise(ThreadStore.use((store) => store.clearAll()));
    } catch (err) {
      console.error("[AuthSessionProvider] Failed to clear thread store:", err);
      clearParsedXmlCache();
    }
    try {
      clearAllDrafts();
    } catch {
      // Storage may not be initialized yet
    }
    try {
      clearCourseCache();
      clearLastNotifiedTimestamp();
      clearUserProfile();
    } catch {
      // Storage may not be initialized yet
    }
    clearCourseSearch();
    setApiKeyState(null);
    let cleared = clearAndroidWidgetSession();
    if (!cleared) {
      cleared = clearAndroidWidgetSession();
    }
    try {
      setPendingWidgetSessionReset(!cleared);
    } catch {
      // Storage may not be initialized yet
    }
  }, [runtime]);

  const contextValue = useMemo(
    () => ({
      apiKey,
      setApiKey: handleSetApiKey,
      clearApiKey: handleClearApiKey,
    }),
    [apiKey, handleSetApiKey, handleClearApiKey],
  );

  if (!sessionLoaded) {
    return null;
  }

  return (
    <AuthSessionContext.Provider value={contextValue}>
      {children}
    </AuthSessionContext.Provider>
  );
}
