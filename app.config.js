const IS_DEV = process.env.APP_VARIANT === "development";

export default {
  name: IS_DEV ? "EdGo (Dev)" : "EdGo",
  slug: "EdGo",
  version: "1.0.0",
  orientation: "portrait",
  icon: "./assets/images/icon.png",
  scheme: "edgo",
  userInterfaceStyle: "automatic",
  ios: {
    supportsTablet: true,
    bundleIdentifier: IS_DEV ? "com.edgo.dev" : "com.edgo",
  },
  android: {
    adaptiveIcon: {
      backgroundColor: "#71059f",
      foregroundImage: "./assets/images/android-icon-foreground.png",
      monochromeImage: "./assets/images/android-icon-foreground.png",
    },
    predictiveBackGestureEnabled: false,
    package: IS_DEV ? "com.edgo.dev" : "com.edgo",
  },
  plugins: [
    "expo-router",
    [
      "expo-splash-screen",
      {
        image: "./assets/images/icon.png",
        imageWidth: 200,
        resizeMode: "contain",
        backgroundColor: "#ffffff",
        dark: {
          backgroundColor: "#000000",
        },
      },
    ],
    [
      "expo-sqlite",
      {
        enableFTS: true,
        useSQLCipher: true,
        android: {
          enableFTS: false,
          useSQLCipher: false,
        },
      },
    ],
    "expo-secure-store",
    [
      "expo-font",
      {
        fonts: [
          "node_modules/@expo-google-fonts/intel-one-mono/400Regular/IntelOneMono_400Regular.ttf",
          "node_modules/@expo-google-fonts/intel-one-mono/600SemiBold/IntelOneMono_600SemiBold.ttf",
          "node_modules/@expo-google-fonts/intel-one-mono/700Bold/IntelOneMono_700Bold.ttf",
          "node_modules/@expo-google-fonts/rokkitt/400Regular/Rokkitt_400Regular.ttf",
          "node_modules/@expo-google-fonts/rokkitt/400Regular_Italic/Rokkitt_400Regular_Italic.ttf",
          "node_modules/@expo-google-fonts/rokkitt/500Medium/Rokkitt_500Medium.ttf",
          "node_modules/@expo-google-fonts/rokkitt/600SemiBold/Rokkitt_600SemiBold.ttf",
          "node_modules/@expo-google-fonts/rokkitt/700Bold/Rokkitt_700Bold.ttf",
          "node_modules/@expo-google-fonts/rokkitt/700Bold_Italic/Rokkitt_700Bold_Italic.ttf",
          "node_modules/@expo-google-fonts/rokkitt/900Black/Rokkitt_900Black.ttf",
        ],
      },
    ],
    "expo-background-task",
    [
      "expo-notifications",
      {
        icon: "./assets/images/icon.png",
      },
    ],
    "expo-image",
    "expo-status-bar",
    [
      "expo-build-properties",
      {
        android: {
          minSdkVersion: 30,
          extraProguardRules:
            "-keep class * extends androidx.room.RoomDatabase { <init>(); }",
        },
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
  extra: {
    router: {},
    eas: {
      projectId: "1a9c8d5a-b3b3-4dca-8a2e-b46972af4417",
    },
  },
};
