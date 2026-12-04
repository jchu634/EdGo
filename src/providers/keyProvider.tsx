import { IntelOneMono_300Light } from "@expo-google-fonts/intel-one-mono/300Light";
import { IntelOneMono_300Light_Italic } from "@expo-google-fonts/intel-one-mono/300Light_Italic";
import { IntelOneMono_400Regular } from "@expo-google-fonts/intel-one-mono/400Regular";
import { IntelOneMono_400Regular_Italic } from "@expo-google-fonts/intel-one-mono/400Regular_Italic";
import { IntelOneMono_500Medium } from "@expo-google-fonts/intel-one-mono/500Medium";
import { IntelOneMono_500Medium_Italic } from "@expo-google-fonts/intel-one-mono/500Medium_Italic";
import { IntelOneMono_600SemiBold } from "@expo-google-fonts/intel-one-mono/600SemiBold";
import { IntelOneMono_600SemiBold_Italic } from "@expo-google-fonts/intel-one-mono/600SemiBold_Italic";
import { IntelOneMono_700Bold } from "@expo-google-fonts/intel-one-mono/700Bold";
import { IntelOneMono_700Bold_Italic } from "@expo-google-fonts/intel-one-mono/700Bold_Italic";
import { PTSerif_400Regular } from "@expo-google-fonts/pt-serif/400Regular";
import { PTSerif_400Regular_Italic } from "@expo-google-fonts/pt-serif/400Regular_Italic";
import { PTSerif_700Bold } from "@expo-google-fonts/pt-serif/700Bold";
import { PTSerif_700Bold_Italic } from "@expo-google-fonts/pt-serif/700Bold_Italic";
import { Rokkitt_100Thin } from "@expo-google-fonts/rokkitt/100Thin";
import { Rokkitt_100Thin_Italic } from "@expo-google-fonts/rokkitt/100Thin_Italic";
import { Rokkitt_200ExtraLight } from "@expo-google-fonts/rokkitt/200ExtraLight";
import { Rokkitt_200ExtraLight_Italic } from "@expo-google-fonts/rokkitt/200ExtraLight_Italic";
import { Rokkitt_300Light } from "@expo-google-fonts/rokkitt/300Light";
import { Rokkitt_300Light_Italic } from "@expo-google-fonts/rokkitt/300Light_Italic";
import { Rokkitt_400Regular } from "@expo-google-fonts/rokkitt/400Regular";
import { Rokkitt_400Regular_Italic } from "@expo-google-fonts/rokkitt/400Regular_Italic";
import { Rokkitt_500Medium } from "@expo-google-fonts/rokkitt/500Medium";
import { Rokkitt_500Medium_Italic } from "@expo-google-fonts/rokkitt/500Medium_Italic";
import { Rokkitt_600SemiBold } from "@expo-google-fonts/rokkitt/600SemiBold";
import { Rokkitt_600SemiBold_Italic } from "@expo-google-fonts/rokkitt/600SemiBold_Italic";
import { Rokkitt_700Bold } from "@expo-google-fonts/rokkitt/700Bold";
import { Rokkitt_700Bold_Italic } from "@expo-google-fonts/rokkitt/700Bold_Italic";
import { Rokkitt_800ExtraBold } from "@expo-google-fonts/rokkitt/800ExtraBold";
import { Rokkitt_800ExtraBold_Italic } from "@expo-google-fonts/rokkitt/800ExtraBold_Italic";
import { Rokkitt_900Black } from "@expo-google-fonts/rokkitt/900Black";
import { Rokkitt_900Black_Italic } from "@expo-google-fonts/rokkitt/900Black_Italic";
import { useFonts } from "expo-font";
import type React from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Uniwind } from "uniwind";
import { threadsTable } from "@/src/db/schema";
import { clearAllDrafts } from "@/src/lib/drafts";
import { useOptionalAppRuntime } from "@/src/lib/effect/runtime";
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
  getThemePreference,
  initStorage,
  isPendingWidgetSessionReset,
  setPendingWidgetSessionReset,
  setApiKey as setStoredApiKey,
} from "@/src/lib/storage";
import {
  clearParsedXmlCache,
  clearThreadDetailsCache,
} from "@/src/lib/threadDetailStore";
import {
  clearAndroidWidgetSession,
  reconcileLastNotifiedTimestamp,
  syncWidgetConfig,
} from "@/src/lib/widgets";
import { useOptionalDb } from "@/src/providers/dbProvider";

interface KeyContextType {
  apiKey: string | null;
  setApiKey: (key: string) => Promise<void>;
  clearApiKey: () => Promise<void>;
}

const KeyContext = createContext<KeyContextType>({
  apiKey: null,
  setApiKey: async () => {},
  clearApiKey: async () => {},
});

export function useApiKey() {
  return useContext(KeyContext);
}

export function KeyProvider({ children }: { children: React.ReactNode }) {
  const db = useOptionalDb();
  const runtime = useOptionalAppRuntime();
  const [apiKey, setApiKeyState] = useState<string | null>(null);
  const [keyLoaded, setKeyLoaded] = useState(false);
  const [storageLoaded, setStorageLoaded] = useState(false);

  /*
   * Temporary workaround to keep fonts loaded globally as expo config does not load them
   */
  const [fontsLoaded, fontError] = useFonts({
    // IntelOneMono
    IntelOneMono_300Light,
    IntelOneMono_300Light_Italic,
    IntelOneMono_400Regular,
    IntelOneMono_400Regular_Italic,
    IntelOneMono_500Medium,
    IntelOneMono_500Medium_Italic,
    IntelOneMono_600SemiBold,
    IntelOneMono_600SemiBold_Italic,
    IntelOneMono_700Bold,
    IntelOneMono_700Bold_Italic,
    // PTSerif
    PTSerif_400Regular,
    PTSerif_700Bold,
    PTSerif_400Regular_Italic,
    PTSerif_700Bold_Italic,
    // Rokkitt
    Rokkitt_100Thin,
    Rokkitt_200ExtraLight,
    Rokkitt_300Light,
    Rokkitt_400Regular,
    Rokkitt_500Medium,
    Rokkitt_600SemiBold,
    Rokkitt_700Bold,
    Rokkitt_800ExtraBold,
    Rokkitt_900Black,
    Rokkitt_100Thin_Italic,
    Rokkitt_200ExtraLight_Italic,
    Rokkitt_300Light_Italic,
    Rokkitt_400Regular_Italic,
    Rokkitt_500Medium_Italic,
    Rokkitt_600SemiBold_Italic,
    Rokkitt_700Bold_Italic,
    Rokkitt_800ExtraBold_Italic,
    Rokkitt_900Black_Italic,
  });

  useEffect(() => {
    if (fontError) {
      console.error("Failed to load fonts:", fontError);
    }
  }, [fontError]);

  useEffect(() => {
    Promise.all([initStorage(), getStoredApiKey()])
      .then(([_, key]) => {
        Uniwind.setTheme(getThemePreference());
        if (isPendingWidgetSessionReset()) {
          if (clearAndroidWidgetSession()) {
            setPendingWidgetSessionReset(false);
          }
        }
        reconcileLastNotifiedTimestamp();
        setLiveSessionApiKey(key);
        if (runtime) {
          void runtime.runPromise(
            SessionService.use((session) => session.setApiKey(key)),
          );
        }
        if (key) {
          syncWidgetConfig(undefined, { refresh: true });
        }
        setStorageLoaded(true);
        setApiKeyState(key);
        setKeyLoaded(true);
      })
      .catch((err) => {
        console.error("[KeyProvider] Failed to initialize storage/key:", err);
        setStorageLoaded(true);
        setKeyLoaded(true);
      });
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
      if (runtime) {
        await runtime.runPromise(
          SessionService.use((session) => session.setApiKey(key)),
        );
      }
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
    if (runtime) {
      try {
        await runtime.runPromise(ThreadStore.use((store) => store.clearAll()));
      } catch (err) {
        console.error("[KeyProvider] Failed to clear thread store:", err);
      }
    } else if (db) {
      try {
        await db.delete(threadsTable);
      } catch (err) {
        console.error("[KeyProvider] Failed to clear threads table:", err);
      }
      try {
        await clearThreadDetailsCache(db);
      } catch (err) {
        console.error(
          "[KeyProvider] Failed to clear thread_details cache:",
          err,
        );
      }
    } else {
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
  }, [db, runtime]);

  const contextValue = useMemo(
    () => ({
      apiKey,
      setApiKey: handleSetApiKey,
      clearApiKey: handleClearApiKey,
    }),
    [apiKey, handleSetApiKey, handleClearApiKey],
  );

  if ((!fontsLoaded && !fontError) || !keyLoaded || !storageLoaded) {
    return null;
  }

  return (
    <KeyContext.Provider value={contextValue}>{children}</KeyContext.Provider>
  );
}
