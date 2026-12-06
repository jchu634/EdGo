# EdGo Performance & Bundle Size Baselines

Captured during **Transition 5** to provide measurable decision gates for **Transition 6b** (pure-JS vs. native XML parser) and **Transition 8** (comment virtualization and Shiki grammar pruning).

- **Baseline Commit:** `5503b36` (post-Transition 4 + Transition 5 test harness & fixtures)
- **Date:** 2026-12-06
- **Stack:** Expo `~58.1.0`, React Native `0.88.1`, React `19.3.0`, Hermes bytecode (`.hbc`), React Compiler enabled
- **Host Environment (local measurements):** Windows 11, Node `v24.14.1`

---

## 1. JS Bundle & Static Asset Sizes

Measured via:

```bash
pnpm exec expo export --platform android --platform ios --output-dir .expo/baseline-export --clear
```

| Artifact                              | Android                      | iOS                          | Notes                                                            |
| ------------------------------------- | ---------------------------- | ---------------------------- | ---------------------------------------------------------------- |
| **Hermes JS bytecode (`.hbc`)**       | `20,142,409 B` (`19.21 MiB`) | `20,066,489 B` (`19.14 MiB`) | Single Hermes bundle (Metro inlines dynamic `import()` modules)  |
| **Exported static assets (86 files)** | `8,479,751 B` (`8.09 MiB`)   | `8,479,751 B` (`8.09 MiB`)   | Shared asset manifest across both platforms                      |
| **Release APK / AAB size**            | _TBD (EAS / release Gradle)_ | —                            | Capture with `eas build --platform android --profile production` |
| **Release IPA size**                  | —                            | _TBD (macOS / EAS build)_    | Capture with `eas build --platform ios --profile production`     |

### Major Bundle / Asset Contributors

1. **Shiki grammars (`src/providers/highlightProvider.tsx` — `SHIKI_LANG_MODULES`):**
   - **41 grammars** totaling **`2,516,074 B` (`2.40 MiB`)** of JS source in `node_modules/@shikijs/langs/dist/*.mjs` (larger once compiled into `.hbc` bytecode, and bundled unconditionally into the main `.hbc` because Metro does not split dynamic `import()` chunks).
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
   - **32 TTF files** (`IntelOneMono`, `PTSerif`, `Rokkitt`) totaling **`3,393,584 B` (`3.24 MiB`)**.
   - **Intentionally retained** (see Transition 4 note; font pruning was reverted in `3d1387a` and is out of scope).
3. **`@expo/vector-icons` barrel import:**
   - 6 files (`app/_layout.tsx`, `CourseThreadList.tsx`, `ImageViewer.tsx`, `OfflineBanner.tsx`, `ThreadFullscreenButton.tsx`, `UserAvatar.tsx`) import `{ Ionicons } from "@expo/vector-icons"`.
   - Because of the barrel import, Metro exports **all** bundled icon font families (`MaterialCommunityIcons.ttf` 1.3 MB, `FontAwesome6_Solid.ttf` 424 KB, `Ionicons.ttf` 390 KB, `MaterialIcons.ttf` 357 KB, `Fontisto.ttf` 314 KB, `FontAwesome6_Brands.ttf` 209 KB, `FontAwesome5_Solid.ttf` 203 KB, etc. — ~3.5+ MB of unused icon fonts). Switching those 6 icons to `phosphor-react-native` (or deep-importing `Ionicons`) is a low-risk win to evaluate in Transition 8.

---

## 2. Document Pipeline & Megathread Render Benchmarks

Measured with the shared synthetic fixtures in [`tests/fixtures/edXmlFixtures.ts`](../tests/fixtures/edXmlFixtures.ts) using:

```bash
pnpm exec jest --testMatch "**/scripts/bench-baselines.test.tsx"
```

### Pure-JS XML Parse, Reader Markdown & Editor Block Round-Trip (Node v24 / V8)

| Fixture              | Docs (Post + Comments) | Total XML Bytes | `parseEdXmlToAst` (median) | `splitDocumentAroundSpoilers` + `edXmlNodeToReaderMarkdown` (median) | Root Post `edXmlToMarkdown` + `parseMarkdownToEditorBlocks` |
| -------------------- | ---------------------: | --------------: | -------------------------: | -------------------------------------------------------------------: | ----------------------------------------------------------: |
| `small-post-2kb`     |              1 (1 + 0) |       `1,683 B` |                  `0.06 ms` |                                                            `0.07 ms` |                                        `1.52 ms` (8 blocks) |
| `medium-thread-20kb` |            26 (1 + 25) |      `21,534 B` |                  `0.29 ms` |                                                            `0.50 ms` |                                        `0.35 ms` (8 blocks) |
| `megathread-180kb`   |            81 (1 + 80) |     `140,663 B` |                  `2.64 ms` |                                                            `4.17 ms` |                                       `1.70 ms` (67 blocks) |

### Megathread React Render Commit (`React.Profiler`, Jest / `test-renderer`)

Rendering all **81 documents** of `megathread-180kb` (root post + 80 rich comments containing `<snippet>`, `<web-snippet>`, `<table>`, `<callout>`, `<spoiler>`, `<math>`, media, and entity escapes) through `<MarkdownContent>`:

- **Actual mount commit duration (median of 3 runs):** **`66.0 ms`** (runs: `69 ms`, `66 ms`, `61 ms`)
- **Base duration (median):** **`64.0 ms`**

---

## 3. On-Device Runtime Baselines (Pending Physical Device Capture)

Fill in on a release/profile build before finalizing Transition 6b and Transition 8 performance decisions:

| Metric                                              | Android (Device) | iOS (Device) | Capture Method                                                                            |
| --------------------------------------------------- | ---------------- | ------------ | ----------------------------------------------------------------------------------------- |
| **Cold start time (app launch → interactive feed)** | _TBD_            | _TBD_        | Android: `adb shell am start -W`; iOS: Instruments App Launch                             |
| **Hermes `parseEdXmlToAst` on `megathread-180kb`**  | _TBD_            | _TBD_        | Run `buildMegathreadFixture()` parse timer on Hermes release build                        |
| **Megathread native mount commit (81 docs)**        | _TBD_            | _TBD_        | React DevTools Profiler / `React.Profiler` on release-like build                          |
| **Megathread scroll frame time / dropped frames**   | _TBD_            | _TBD_        | Android: `adb shell dumpsys gfxinfo com.edgo framestats`; iOS: Core Animation Instruments |

---

## 4. Decision Gates & Outcomes

### Transition 6b — Pure-JS XML Parser vs. Native `modules/edgo-xml`

- **Budget:** Total parse time `< 5–10 ms` on `megathread-180kb` on **Hermes**.
- **Preliminary signal:** `2.64 ms` on Node/V8 is well under budget, though Hermes interpreter/bytecode execution is typically ~2–4× slower than V8 JIT — making on-device Hermes verification (expected ~5–10 ms) essential before deciding in Transition 6b.

### Transition 8 — Comment Virtualization

- **Decision:** _Pending on-device megathread commit/scroll capture._
- **Preliminary signal:** Mounting all 81 megathread documents takes `66 ms` in pure JS (`test-renderer`) before native text layout, `EnrichedMarkdownText` native views, and `WebView` instances for `<web-snippet>` blocks. On-device commit + scroll frame stats will determine whether flattening `ThreadComments` into a virtualized list is required.

### Transition 8 — Shiki Grammar Audit (and `@expo/vector-icons`)

- **Decision:** _Pending agreed bundle-size budget and APK/IPA capture._
- **Preliminary signal:** The `.hbc` bundle is **`~20.1 MB`** on both platforms, and `@shikijs/langs` alone contributes **`2.52 MB`** of JS source (plus `@expo/vector-icons` barrel imports contributing **`~3.5+ MB`** of unused icon font TTFs). Both are concrete candidates once target binary budgets are confirmed.
