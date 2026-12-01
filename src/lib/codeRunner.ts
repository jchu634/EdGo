import { Effect, Schema } from "effect";
import {
  FetchHttpClient,
  HttpClient,
  HttpClientRequest,
  HttpClientResponse,
} from "effect/http";
import type { TextStyle } from "react-native";
import { getApiKey, settings } from "@/src/lib/storage";

export const LANG_TO_READABLE_LANG: Record<string, string> = {
  x86: "x86",
  aarch64: "AArch64",
  adb: "Ada",
  mips: "MIPS",
  sh: "Bash",
  c: "C",
  cc: "C++",
  cs: "C#",
  css: "CSS",
  dart: "Dart",
  f95: "Fortran",
  go: "Go",
  html: "HTML",
  hs: "Haskell",
  java: "Java",
  js: "JavaScript (Node)",
  jsweb: "JavaScript (Web)",
  jsx: "JSX",
  json: "JSON",
  jl: "Julia",
  karel: "Karel",
  kt: "Kotlin",
  tex: "LaTeX",
  lisp: "Lisp",
  lua: "Lua",
  mysql: "MySQL",
  nim: "Nim",
  ml: "OCaml",
  m: "Octave",
  php: "PHP",
  sql: "Postgres",
  pro: "Prolog",
  py: "Python",
  arr: "Pyret",
  r: "R",
  rkt: "Racket",
  rb: "Ruby",
  rs: "Rust",
  sage: "Sage",
  scala: "Scala",
  dl: "Soufflé",
  sqlite: "SQLite",
  svelte: "Svelte",
  swift: "Swift",
  txt: "Text",
  ts: "Typescript",
  vb: "VB",
  v: "Verilog",
  vue: "Vue",
  yaml: "Yaml",
};

// FontStyle bitmask values from vscode-textmate.
const FONT_ITALIC = 1;
const FONT_BOLD = 2;
const FONT_UNDERLINE = 4;
const FONT_STRIKETHROUGH = 8;

export function decodeFontStyle(fontStyle?: number): TextStyle {
  if (!fontStyle || fontStyle <= 0) return {};
  const decorations: ("underline" | "line-through")[] = [];
  if (fontStyle & FONT_UNDERLINE) decorations.push("underline");
  if (fontStyle & FONT_STRIKETHROUGH) decorations.push("line-through");
  return {
    ...(fontStyle & FONT_BOLD ? { fontWeight: "bold" as const } : {}),
    ...(fontStyle & FONT_ITALIC ? { fontStyle: "italic" as const } : {}),
    ...(decorations.length > 0
      ? {
          textDecorationLine: decorations.join(
            " ",
          ) as TextStyle["textDecorationLine"],
        }
      : {}),
  };
}

const CodeRunReceiptResponse = Schema.Struct({
  ticket: Schema.String,
});

export const CodeRunResult = Schema.Struct({
  stdout: Schema.String,
  stderr: Schema.String,
  exit_code: Schema.Number, // 0 = success, 1 = error
});

export type CodeRunResultT = Schema.Schema.Type<typeof CodeRunResult>;

const RunFrameData = Schema.Struct({
  type: Schema.String, // "stdout" | "stderr" | ...
  data: Schema.String, // base64-encoded
});

const RunExitStatus = Schema.Struct({
  type: Schema.String, // observed as "normal" even on error
  value: Schema.Number, // 0 = success, 1 = error
  wall_time: Schema.Number,
  wait_status: Schema.Number,
});

const RunExitData = Schema.Struct({
  exit_status: RunExitStatus,
});

/** Decodes a base64 string to UTF-8 text. */
function decodeB64(value: string): string {
  const binary = atob(value);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function stripAnsi(value: string): string {
  // Matches common CSI ANSI escape sequences, though main target is color codes like `\x1b[35m`).
  // biome-ignore lint/suspicious/noControlCharactersInRegex: intentional ANSI escape sequence stripping
  return value.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
}

interface LangRunConfig {
  run_command: string;
  build_command?: string;
  file_name?: string;
}

export const LANG_RUN_CONFIG: Record<string, LangRunConfig> = {
  x86: {
    run_command: 'bash -c "nasm main.x86 -felf64 && ld main.o && ./a.out"',
  },
  aarch64: {
    run_command:
      'bash -c "echo "" >> main.aarch64 && mv main.aarch64 main.s && aarch64-linux-gnu-gcc -Wall -static -s main.s -o main && qemu-aarch64 main"',
  },
  adb: {
    run_command: "./main",
    build_command: "gnat make main.adb",
  },
  mips: { run_command: "mipsy main.mips" },
  sh: { run_command: "bash main.sh" },
  c: {
    run_command: "./main",
    build_command: "clang -std=c11 main.c -lm -lpthread -lcs50 -o main",
  },
  cc: {
    run_command: "./main",
    build_command: "clang++ -std=c++11 main.cc -lm -lpthread -lcs50 -o main",
  },
  cs: {
    run_command: "mono main.exe",
    build_command: "mcs main.cs",
  },
  css: { run_command: "" }, // Cannot run
  dart: {
    run_command: "./main",
    build_command: "dart compile exe main.dart -o main",
  },
  f95: { run_command: "./main", build_command: "gfortran main.f95 -o main" },
  go: { run_command: "./main", build_command: "go build main.go" },
  html: { run_command: "" }, // Cannot run
  hs: { run_command: "runhaskell main.hs" },
  java: {
    file_name: "Main.java",
    run_command: "java Main",
    build_command: "javac Main.java",
  },
  js: { run_command: "node main.js" },
  jsweb: { run_command: "" }, // Cannot run
  jsx: { run_command: "" }, // Cannot run
  json: { run_command: "" }, // Cannot run
  jl: { run_command: "julia main.jl" },
  karel: { run_command: "" }, // Cannot run: Relies on Custom Local Renderer
  kt: {
    run_command: "java -jar main.jar",
    build_command: "kotlinc main.kt -include-runtime -d main.jar",
  },
  tex: {
    run_command: "true",
    build_command:
      "pdflatex -interaction=nonstopmode -file-line-error main.tex",
  },
  lisp: { run_command: "clisp main.lisp" },
  lua: { run_command: "lua main.lua" },
  mysql: { run_command: "" }, // TODO: MySQL Support (Different Code Path)
  nim: { run_command: "./main", build_command: "nim c main.nim" },
  ml: { run_command: "ocaml main.ml" },
  m: { run_command: "octave -q main.m" },
  php: { run_command: "php -f main.php" },
  sql: { run_command: "" }, // TODO: PostGres Support (Different Code Path)
  pro: { run_command: "swipl -q -s main.pro" },
  py: { run_command: 'bash -c "python3 main.py"' },
  arr: { run_command: "pyret -q main.arr" },
  r: { run_command: "Rscript main.r" },
  rkt: { run_command: "racket -f main.rkt" },
  rb: { run_command: "ruby main.rb" },
  rs: { run_command: "./main", build_command: "rustc main.rs" },
  sage: { run_command: 'bash -c "mkdir -m 0700 .sage && sage main.sage"' },
  scala: { run_command: "scala3 main.scala" },
  dl: { run_command: "./main", build_command: "souffle main.dl -o main" },
  sqlite: {
    run_command:
      'bash -c "sqlite3 /tmp/sqlite.sqlite3 -column -init schema.sql < main.sqlite"',
  },
  svelte: { run_command: "" }, // Cannot run
  swift: { run_command: "swift main.swift" },
  txt: { run_command: "" }, // Cannot run
  ts: { run_command: "node main.js", build_command: "tsc main.ts" },
  vb: { run_command: "mono main.exe", build_command: "vbnc main.vb" },
  v: { run_command: "" }, // Cannot run
  vue: { run_command: "" }, // Cannot run
  yaml: { run_command: "" }, // Cannot run
};

/**
 * Returns true if EdGo can execute code in the given language via Ed's code runner.
 * Karel requires a custom renderer and MySQL/Postgres require a different code path.
 */
export function isLangRunnable(lang: string | undefined): boolean {
  if (!lang) return false;
  const config = LANG_RUN_CONFIG[lang];
  return Boolean(config && config.run_command.length > 0);
}

const getApiKeyEffect = Effect.tryPromise({
  try: () => getApiKey(),
  catch: (error) => new Error(`Failed to read API key: ${String(error)}`),
}).pipe(
  Effect.flatMap((apiKey) =>
    apiKey ? Effect.succeed(apiKey) : Effect.fail(new Error("Missing API Key")),
  ),
);

function submitCodeRun(courseId: number, code: string, lang: string) {
  return Effect.gen(function* () {
    const config = LANG_RUN_CONFIG[lang];
    if (!config?.run_command) {
      return yield* Effect.fail(
        new Error(`Running "${lang}" snippets is not supported.`),
      );
    }
    const apiKey = yield* getApiKeyEffect;
    const client = yield* HttpClient.HttpClient;
    const fileName = config.file_name ?? `main.${lang}`;

    const request = yield* HttpClientRequest.bodyJson(
      HttpClientRequest.post(
        `https://edstem.org/api/courses/${courseId}/snippets/run`,
      ).pipe(
        HttpClientRequest.bearerToken(apiKey),
        HttpClientRequest.acceptJson,
      ),
      {
        snippet: {
          type: "code",
          run_command: config.run_command,
          ...(config.build_command
            ? { build_command: config.build_command }
            : {}),
          files: {
            [fileName]: code,
          },
          dump_files: true,
        },
      },
    );

    const response = yield* client.execute(request);
    return yield* HttpClientResponse.schemaBodyJson(CodeRunReceiptResponse)(
      response,
    );
  }).pipe(Effect.provide(FetchHttpClient.layer));
}

type MsgTypes =
  | "status_created"
  | "status_built"
  | "dump_files"
  | "run_frame"
  | "run_exit";

function streamCodeRunResult(ticket: string) {
  return Effect.tryPromise({
    try: (signal: AbortSignal) =>
      new Promise<CodeRunResultT>((resolve, reject) => {
        // Fail clearly if no region (or no settings store) is available
        const region = settings?.getString("user.default_region");
        if (!region) {
          reject(
            new Error(
              "No default region configured; cannot start code-run stream.",
            ),
          );
          return;
        }

        // Ticket acts as OTP
        const socket = new WebSocket(
          `wss://sahara.${region}.edstem.org/run?ticket=${ticket}`,
        );

        let stdout = "";
        let stderr = "";
        let exitCode = 0;
        // Guard against the promise being settled more than once across
        // run_exit / onerror / onclose / abort handlers.
        let settled = false;
        const settleOnce = (action: () => void) => {
          if (settled) return;
          settled = true;
          action();
        };

        const onAbort = () => {
          try {
            socket.close();
          } catch {
            /* ignore */
          }
          settleOnce(() =>
            reject(new Error("Code-run stream was interrupted.")),
          );
        };
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener("abort", onAbort, { once: true });

        socket.onmessage = (event) => {
          let msg: { type?: MsgTypes; data?: unknown };
          try {
            msg = JSON.parse(event.data as string);
          } catch {
            console.debug("Non-JSON message ignored:");
            return;
          }
          switch (msg.type) {
            case "run_frame": {
              // data: { type: "stdout" | "stderr", data: "<base64>" }
              try {
                const frame = Schema.decodeUnknownSync(RunFrameData)(msg.data);
                const text = decodeB64(frame.data);
                if (frame.type === "stderr") stderr += text;
                else stdout += text;
              } catch {
                console.error(
                  "Received Malformed run_frame message: ",
                  msg.data,
                );
              }
              return;
            }
            case "run_exit": {
              try {
                const exit = Schema.decodeUnknownSync(RunExitData)(msg.data);
                exitCode = exit.exit_status.value;
              } catch {
                console.error(
                  "Received Malformed run_exit message: ",
                  msg.data,
                );
              }

              settleOnce(() => {
                try {
                  socket.close();
                } catch {
                  /* ignore */
                }
                resolve(
                  Schema.decodeUnknownSync(CodeRunResult)({
                    stdout: stripAnsi(stdout),
                    stderr: stripAnsi(stderr),
                    exit_code: exitCode,
                  }),
                );
              });
              return;
            }
            // Ignore status_created, status_built, dump_files as they are not necessary
          }
        };

        socket.onerror = (error) => {
          settleOnce(() =>
            reject(
              error instanceof Error
                ? error
                : new Error(`Code-run websocket error: ${String(error)}`),
            ),
          );
        };

        socket.onclose = () => {
          settleOnce(() =>
            reject(
              new Error("Code-run websocket closed before the run completed."),
            ),
          );
        };
      }),
    catch: (error) =>
      error instanceof Error
        ? error
        : new Error(`Code-run stream failed: ${String(error)}`),
  });
}

/** Runs code end-to-end: submit, then stream the result. */
export function runCode(courseId: number, code: string, lang: string) {
  return Effect.gen(function* () {
    const { ticket } = yield* submitCodeRun(courseId, code, lang);
    return yield* streamCodeRunResult(ticket);
  });
}
