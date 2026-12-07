import { Effect, Schema } from "effect";
import type { TextStyle } from "react-native";
import {
  getLanguageRunConfig,
  isLanguageRunnable,
} from "@/src/lib/document/registries";
import { EdApiClient } from "@/src/lib/effect/edApiClient";
import type { EdApiFailure } from "@/src/lib/effect/errors";
import { settings } from "@/src/lib/storage";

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

const CodeRunResult = Schema.Struct({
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

/**
 * Returns true if EdGo can execute code in the given language via Ed's code runner.
 * Karel requires a custom renderer and MySQL/Postgres require a different code path.
 */
export function isLangRunnable(lang: string | undefined): boolean {
  return isLanguageRunnable(lang);
}

function submitCodeRun(
  courseId: number,
  code: string,
  lang: string,
): Effect.Effect<
  { readonly ticket: string },
  Error | EdApiFailure,
  EdApiClient
> {
  return Effect.gen(function* () {
    const config = getLanguageRunConfig(lang);
    if (!config?.runCommand) {
      return yield* Effect.fail(
        new Error(`Running "${lang}" snippets is not supported.`),
      );
    }
    const api = yield* EdApiClient;
    const fileName = config.fileName ?? `main.${lang}`;
    return yield* api.submitCodeRun(courseId, {
      snippet: {
        type: "code",
        run_command: config.runCommand,
        ...(config.buildCommand ? { build_command: config.buildCommand } : {}),
        files: {
          [fileName]: code,
        },
        dump_files: true,
      },
    });
  });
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
        const region = settings?.getString("user.default_region");
        if (!region) {
          reject(
            new Error(
              "No default region configured; cannot start code-run stream.",
            ),
          );
          return;
        }

        const socket = new WebSocket(
          `wss://sahara.${region}.edstem.org/run?ticket=${ticket}`,
        );

        let stdout = "";
        let stderr = "";
        let exitCode = 0;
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
            return;
          }
          switch (msg.type) {
            case "run_frame": {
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

/** Runs code end-to-end: submit via EdApiClient, then stream the result. */
export function runCode(
  courseId: number,
  code: string,
  lang: string,
): Effect.Effect<CodeRunResultT, Error | EdApiFailure, EdApiClient> {
  return Effect.gen(function* () {
    const { ticket } = yield* submitCodeRun(courseId, code, lang);
    return yield* streamCodeRunResult(ticket);
  });
}
