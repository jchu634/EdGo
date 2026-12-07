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
import { useEffect, useState } from "react";
import { Uniwind } from "uniwind";
import { getThemePreference, initStorage } from "@/src/lib/storage";
import { reconcileLastNotifiedTimestamp } from "@/src/lib/widgets";
import { DbProvider } from "@/src/providers/dbProvider";

const GLOBAL_FONTS = {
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
} as const;

/**
 * Isolated font-loading workaround for the expo-font + Uniwind family-name bug
 * where fonts declared via app.config.js are not resolved globally.
 * Delete this hook and GLOBAL_FONTS once the upstream issue is resolved.
 */
function useGlobalFontsWorkaround(): boolean {
  const [fontsLoaded, fontError] = useFonts(GLOBAL_FONTS);

  useEffect(() => {
    if (fontError) {
      console.error("[AppBootstrap] Failed to load fonts:", fontError);
    }
  }, [fontError]);

  return fontsLoaded || Boolean(fontError);
}

/**
 * Root application bootstrap: initializes global fonts (workaround), MMKV
 * storage, saved theme preference, notification timestamp reconciliation, and
 * SQLite/Drizzle migrations (via DbProvider) inside the root ErrorBoundary.
 */
export function AppBootstrap({ children }: { children: React.ReactNode }) {
  const fontsReady = useGlobalFontsWorkaround();
  const [storageReady, setStorageReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await initStorage();
        Uniwind.setTheme(getThemePreference());
        reconcileLastNotifiedTimestamp();
      } catch (err) {
        console.error("[AppBootstrap] Failed to initialize storage:", err);
      } finally {
        if (!cancelled) {
          setStorageReady(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const ready = fontsReady && storageReady;

  return <DbProvider>{ready ? children : null}</DbProvider>;
}
