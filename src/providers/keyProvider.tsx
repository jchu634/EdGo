import { IntelOneMono_400Regular } from "@expo-google-fonts/intel-one-mono/400Regular";
import { IntelOneMono_600SemiBold } from "@expo-google-fonts/intel-one-mono/600SemiBold";
import { IntelOneMono_700Bold } from "@expo-google-fonts/intel-one-mono/700Bold";
import { Rokkitt_400Regular } from "@expo-google-fonts/rokkitt/400Regular";
import { Rokkitt_400Regular_Italic } from "@expo-google-fonts/rokkitt/400Regular_Italic";
import { Rokkitt_500Medium } from "@expo-google-fonts/rokkitt/500Medium";
import { Rokkitt_600SemiBold } from "@expo-google-fonts/rokkitt/600SemiBold";
import { Rokkitt_700Bold } from "@expo-google-fonts/rokkitt/700Bold";
import { Rokkitt_700Bold_Italic } from "@expo-google-fonts/rokkitt/700Bold_Italic";
import { Rokkitt_900Black } from "@expo-google-fonts/rokkitt/900Black";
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
import {
  clearCourseCache,
  clearLastNotifiedTimestamp,
  clearApiKey as clearStoredApiKey,
  clearThreadCache,
  getApiKey as getStoredApiKey,
  getThemePreference,
  initStorage,
  isPendingWidgetSessionReset,
  setPendingWidgetSessionReset,
  setApiKey as setStoredApiKey,
} from "@/src/lib/storage";
import { invalidateThreadWriteSession } from "@/src/lib/threads";
import {
  clearAndroidWidgetSession,
  reconcileLastNotifiedTimestamp,
  syncWidgetConfig,
} from "@/src/lib/widgets";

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
  const [apiKey, setApiKeyState] = useState<string | null>(null);
  const [keyLoaded, setKeyLoaded] = useState(false);
  const [storageLoaded, setStorageLoaded] = useState(false);

  /*
   * Temporary workaround to keep fonts loaded globally as expo config does not load them
   */
  const [fontsLoaded, fontError] = useFonts({
    // IntelOneMono
    IntelOneMono_400Regular,
    IntelOneMono_600SemiBold,
    IntelOneMono_700Bold,
    // Rokkitt
    Rokkitt_400Regular,
    Rokkitt_400Regular_Italic,
    Rokkitt_500Medium,
    Rokkitt_600SemiBold,
    Rokkitt_700Bold,
    Rokkitt_700Bold_Italic,
    Rokkitt_900Black,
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
  }, []);

  const handleSetApiKey = useCallback(async (key: string) => {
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
    setApiKeyState(key);
    syncWidgetConfig(undefined, { refresh: true });
  }, []);

  const handleClearApiKey = useCallback(async () => {
    try {
      setPendingWidgetSessionReset(true);
    } catch {
      // Storage may not be initialized yet
    }
    await clearStoredApiKey();
    await invalidateThreadWriteSession();
    try {
      clearCourseCache();
      clearThreadCache();
      clearLastNotifiedTimestamp();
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
  }, []);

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
