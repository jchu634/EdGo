# EdGo Performance & Bundle Size Baselines

Captured during **Transition 5** to provide measurable decision gates for **Transition 6b** (pure-JS vs. native XML parser) and **Transition 8** (comment virtualization and Shiki grammar / icon-font pruning).

- **Baseline Commit:** `5503b36` + benchmark harness
- **Date:** 2026-12-06
- **Stack:** Expo `~58.1.0`, React Native `0.88.1`, React `19.3.0`, Hermes bytecode (`.hbc`), React Compiler enabled, Android R8 minification & resource shrinking enabled
- **Host Environment:** Windows 11, Node `v24.14.1`
- **Android Physical Device:** Samsung Galaxy Z Fold 7 (`SM-F966B`), Android 16, `arm64-v8a`, `1080×2520` display
- **iOS Physical Device:** N/A (no iOS hardware available; JS bundle export baseline still recorded below)

---

## 1. JS Bundle, Asset & Release APK Sizes

### Expo Export (Metro + Hermes Bytecode)

Measured via:

```bash
pnpm exec expo export --platform android --platform ios --output-dir .expo/baseline-export --clear
```

| Artifact                               | Android                      | iOS                          | Notes                                                            |
| -------------------------------------- | ---------------------------- | ---------------------------- | ---------------------------------------------------------------- |
| **Expo export Hermes bundle (`.hbc`)** | `20,142,409 B` (`19.21 MiB`) | `20,066,489 B` (`19.14 MiB`) | Uncompressed Hermes bytecode (Metro inlines dynamic `import()`s) |
| **Exported static assets (86 files)**  | `8,479,751 B` (`8.09 MiB`)   | `8,479,751 B` (`8.09 MiB`)   | Shared asset manifest across both platforms                      |

### Android Release APK (`arm64-v8a`, R8 Minified + Resource Shrunk)

Built with `:app:assembleRelease -PreactNativeArchitectures=arm64-v8a` (`minifyEnabled = true`, `shrinkResources = true`, `hermesc -O -emit-binary`, `expo.useLegacyPackaging = false`):

- **Total `arm64-v8a` Release APK (`app-release.apk`):** **`72,364,133 B` (`69.01 MiB`)**

| APK Entry Category              | Files | Uncompressed Bytes | Stored / Compressed Bytes | Notes                                                            |
| ------------------------------- | ----: | -----------------: | ------------------------: | ---------------------------------------------------------------- |
| `lib/arm64-v8a/*`               |    37 |     `33,582,768 B` |            `33,582,768 B` | Stored uncompressed for direct mmap (`useLegacyPackaging=false`) |
| `index.android.bundle` (`.hbc`) |     1 |     `17,599,688 B` |            `17,599,688 B` | Hermes `-O` bytecode (`16.78 MiB`), stored uncompressed          |
| `classes*.dex`                  |     2 |     `11,676,712 B` |            `11,676,712 B` | R8-minified DEX                                                  |
| `res/*`                         |   797 |      `8,239,504 B` |             `4,122,184 B` | Resource-shrunk Android resources                                |
| Fonts (`*.ttf`)                 |    51 |      `3,782,172 B` |             `1,926,757 B` | 32 Google Font TTFs (intentionally kept) + 19 icon TTFs          |
| `META-INF/*` / misc             |   312 |      `1,834,351 B` |             `1,500,233 B` | Manifest, signing, metadata                                      |
| Other `assets/*`                |     4 |      `8,359,837 B` |             `1,474,920 B` | Compressed asset payloads                                        |

_(iOS release `.ipa` size: N/A — no macOS/iOS hardware.)_

### Major Bundle / Asset Contributors

1. **Shiki grammars (`src/providers/highlightProvider.tsx` — `SHIKI_LANG_MODULES`):**
   - **41 grammars** totaling **`2,516,074 B` (`2.40 MiB`)** of JS source in `node_modules/@shikijs/langs/dist/*.mjs`, compiled inline into the single `17.60 MB` `.hbc` bundle.
   - Largest 10 bundled grammars (JS source size):

     | Grammar      | Source Bytes |
     | ------------ | -----------: |
     | `cpp`        |  `533,914 B` |
     | `typescript` |  `190,678 B` |
     | `jsx`        |  `187,823 B` |
     | `javascript` |  `184,866 B` |
     | `php`        |  `120,400 B` |
     | `csharp`     |  `101,349 B` |
     | `racket`     |   `95,026 B` |
     | `swift`      |   `94,538 B` |
     | `latex`      |   `80,715 B` |
     | `c`          |   `78,119 B` |

2. **Bundled Google Fonts (`app.config.js` & `src/providers/keyProvider.tsx`):**
   - **32 TTF files** (`IntelOneMono`, `PTSerif`, `Rokkitt`) totaling **`3,393,584 B` (`3.24 MiB`)** uncompressed on disk.
   - **Intentionally retained** (font pruning was deliberately reverted in `3d1387a` and is out of scope).
3. **`@expo/vector-icons` barrel import:**
   - 6 files (`app/_layout.tsx`, `CourseThreadList.tsx`, `ImageViewer.tsx`, `OfflineBanner.tsx`, `ThreadFullscreenButton.tsx`, `UserAvatar.tsx`) import `{ Ionicons } from "@expo/vector-icons"`.
   - Because of the barrel import, Metro bundles all icon font families (`MaterialCommunityIcons.ttf` 1.3 MB, `FontAwesome6_Solid.ttf` 424 KB, `Ionicons.ttf` 390 KB, `MaterialIcons.ttf` 357 KB, `Fontisto.ttf` 314 KB, etc.). Switching those 6 sites to `phosphor-react-native` or deep-importing `Ionicons` is an easy Transition 8 size win.

---

## 2. On-Device Android Baselines (Samsung SM-F966B, Android 16, Release Hermes)

### Cold Start Time (`adb shell am start -W`, `com.edgo.dev` release APK)

5 consecutive `COLD` launches after `am force-stop`:

| Metric      |    Run 1 |    Run 2 |    Run 3 |    Run 4 |    Run 5 |       Median |        Range |
| ----------- | -------: | -------: | -------: | -------: | -------: | -----------: | -----------: |
| `TotalTime` | `365 ms` | `406 ms` | `373 ms` | `333 ms` | `317 ms` | **`365 ms`** | `317–406 ms` |
| `WaitTime`  | `368 ms` | `409 ms` | `377 ms` | `336 ms` | `319 ms` | **`368 ms`** | `319–409 ms` |

### XML Parse, Reader Markdown & Editor Round-Trip on Real Hermes (`edgo://settings/benchmark`)

Measured on-device via [`app/settings/benchmark.tsx`](../app/settings/benchmark.tsx) (`hermes: true`) using the shared fixtures in [`src/lib/baselineFixtures.ts`](../src/lib/baselineFixtures.ts):

| Fixture              | Docs (Post + Comments) | Total XML Bytes | Pure-JS `parseEdXmlToAst` median (p95) | Native `turboxml` `parseXml` median | Reader MD + chunk split (median) | Root Post Editor Round-Trip |
| -------------------- | ---------------------: | --------------: | -------------------------------------: | ----------------------------------: | -------------------------------: | --------------------------: |
| `small-post-2kb`     |              1 (1 + 0) |       `1,683 B` |              **`0.20 ms`** (`0.28 ms`) |                           `0.68 ms` |                        `0.17 ms` |        `0.49 ms` (8 blocks) |
| `medium-thread-20kb` |            26 (1 + 25) |      `21,534 B` |              **`1.62 ms`** (`2.42 ms`) |                           `1.70 ms` |                        `2.17 ms` |        `0.28 ms` (8 blocks) |
| `megathread-180kb`   |            81 (1 + 80) |     `140,663 B` |            **`11.30 ms`** (`11.86 ms`) |                           `9.93 ms` |                       `10.71 ms` |       `5.27 ms` (67 blocks) |

### Megathread Native Mount & Scroll Performance (`megathread-180kb`, 81 docs in `<ScrollView>`)

- **Mount-to-first-frame (`setMegaAsts` → post-mount `requestAnimationFrame`):** **`1,548.37 ms`** (`1.55 s`)
- **Scroll smoothness (`dumpsys gfxinfo com.edgo.dev` across 14 swipe gestures on `1080×2520`):**

| `gfxinfo` Metric                     |                                     Value |
| ------------------------------------ | ----------------------------------------: |
| **Total frames rendered**            |                                     `337` |
| **Janky frames**                     |                        **`336 (99.70%)`** |
| **Frame time p50 / p90 / p95 / p99** | **`53 ms` / `65 ms` / `69 ms` / `73 ms`** |
| **GPU time p50 / p90 / p95 / p99**   |         `3 ms` / `6 ms` / `7 ms` / `7 ms` |
| **Missed Vsync**                     |                                     `246` |
| **High input latency**               |                                      `80` |
| **Slow UI thread**                   |                                     `251` |
| **Slow bitmap uploads**              |                                     `336` |
| **Slow issue draw commands**         |                                     `331` |

---

## 3. Node / Jest Reference Timings (`scripts/bench-baselines.test.tsx`)

Reproducible in CI / local dev (`pnpm exec jest --testMatch "**/scripts/bench-baselines.test.tsx"`), Node `v24.14.1`:

| Fixture              | Docs | Total Bytes | `parseEdXmlToAst` (median) | Reader MD + chunk split (median) | React Profiler Mount (`test-renderer`) |
| -------------------- | ---: | ----------: | -------------------------: | -------------------------------: | -------------------------------------: |
| `small-post-2kb`     |    1 |   `1,683 B` |                  `0.06 ms` |                        `0.07 ms` |                                      — |
| `medium-thread-20kb` |   26 |  `21,534 B` |                  `0.29 ms` |                        `0.50 ms` |                                      — |
| `megathread-180kb`   |   81 | `140,663 B` |                  `2.64 ms` |                        `4.17 ms` |      `66.0 ms` median (base `64.0 ms`) |

---

## 4. Decision Gates for Transitions 6b & 8

### Transition 6b — Pure-JS XML Parser vs. Native `modules/edgo-xml`

- **Verdict: Favor pure-JS `xmlParser.ts` (delete `react-native-turboxml`).**
- On real Hermes hardware, even the unoptimized pure-JS parser is **3.4× faster** than `turboxml` on single posts (`0.20 ms` vs `0.68 ms`), **faster** on 25-comment threads (`1.62 ms` vs `1.70 ms`), and within `1.37 ms` on the 81-doc megathread (`11.30 ms` vs `9.93 ms`). A tightened single-pass pure-JS parser should land comfortably under `10 ms` on the megathread while eliminating the 283-line `turboxml` patch, native AST drift, and the Woodstox/StAX R8 warnings (`org.codehaus.stax2`).

### Transition 8 — Comment Virtualization

- **Verdict: Required (high impact).**
- Eagerly mounting 81 megathread documents into a `<ScrollView>` stalls the UI for **`1,548 ms`** on mount and scrolls at **`53 ms` p50 (`99.7%` jank)** even on a flagship Snapdragon device, while GPU time is only `3–7 ms` (pure UI-thread / bitmap-upload / draw-command saturation from eagerly mounted `EnrichedMarkdownText` + `<WebView>` web-snippets). Flattening `ThreadComments` into a virtualized list (and lazily mounting offscreen `<WebSnippetComponent>` views) directly addresses this bottleneck.

### Transition 8 — Shiki Grammar Audit & Icon Font Cleanup

- **Verdict: Worth auditing once Transition 6 creates `LANGUAGE_REGISTRY`.**
- The release `arm64-v8a` APK is `69.01 MiB`, with `16.78 MiB` in `index.android.bundle` (including `2.40 MiB` of JS source for 41 Shiki grammars) plus unused `@expo/vector-icons` TTFs pulled in by 6 barrel imports. Google Font TTFs remain intentionally untouched.
