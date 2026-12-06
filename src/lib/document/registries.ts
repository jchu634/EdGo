// Canonical registries for code languages and callouts.
// Single source of truth shared across document codecs, code runner,
// syntax highlighter, reader components, and editor UI.
// Must remain free of React, React Native, and UI component imports.

export interface LanguageRunConfig {
  readonly runCommand: string;
  readonly buildCommand?: string;
  readonly fileName?: string;
}

export interface LanguageEntry {
  readonly code: string;
  readonly label: string;
  readonly aliases: readonly string[];
  readonly shikiLang: string;
  readonly runConfig?: LanguageRunConfig;
}

export interface CodeLanguageOption {
  readonly code: string;
  readonly label: string;
}

export const LANGUAGE_REGISTRY: readonly LanguageEntry[] = [
  {
    code: "py",
    label: "Python",
    aliases: ["python", "python3"],
    shikiLang: "python",
    runConfig: { runCommand: 'bash -c "python3 main.py"' },
  },
  {
    code: "js",
    label: "JavaScript (Node)",
    aliases: ["javascript", "node"],
    shikiLang: "javascript",
    runConfig: { runCommand: "node main.js" },
  },
  {
    code: "jsweb",
    label: "JavaScript (Web)",
    aliases: [],
    shikiLang: "javascript",
  },
  {
    code: "ts",
    label: "TypeScript",
    aliases: ["typescript"],
    shikiLang: "typescript",
    runConfig: { runCommand: "node main.js", buildCommand: "tsc main.ts" },
  },
  {
    code: "jsx",
    label: "JSX",
    aliases: [],
    shikiLang: "jsx",
  },
  {
    code: "c",
    label: "C",
    aliases: [],
    shikiLang: "c",
    runConfig: {
      runCommand: "./main",
      buildCommand: "clang -std=c11 main.c -lm -lpthread -lcs50 -o main",
    },
  },
  {
    code: "cc",
    label: "C++",
    aliases: ["cpp", "c++"],
    shikiLang: "cpp",
    runConfig: {
      runCommand: "./main",
      buildCommand: "clang++ -std=c++11 main.cc -lm -lpthread -lcs50 -o main",
    },
  },
  {
    code: "java",
    label: "Java",
    aliases: [],
    shikiLang: "java",
    runConfig: {
      fileName: "Main.java",
      runCommand: "java Main",
      buildCommand: "javac Main.java",
    },
  },
  {
    code: "sh",
    label: "Bash",
    aliases: ["bash", "shell", "zsh"],
    shikiLang: "shellscript",
    runConfig: { runCommand: "bash main.sh" },
  },
  {
    code: "sql",
    label: "Postgres",
    aliases: [],
    shikiLang: "sql",
  },
  {
    code: "sqlite",
    label: "SQLite",
    aliases: [],
    shikiLang: "sql",
    runConfig: {
      runCommand:
        'bash -c "sqlite3 /tmp/sqlite.sqlite3 -column -init schema.sql < main.sqlite"',
    },
  },
  {
    code: "mysql",
    label: "MySQL",
    aliases: [],
    shikiLang: "sql",
  },
  {
    code: "html",
    label: "HTML",
    aliases: [],
    shikiLang: "html",
  },
  {
    code: "css",
    label: "CSS",
    aliases: [],
    shikiLang: "css",
  },
  {
    code: "json",
    label: "JSON",
    aliases: [],
    shikiLang: "json",
  },
  {
    code: "go",
    label: "Go",
    aliases: ["golang"],
    shikiLang: "go",
    runConfig: { runCommand: "./main", buildCommand: "go build main.go" },
  },
  {
    code: "rs",
    label: "Rust",
    aliases: ["rust"],
    shikiLang: "rust",
    runConfig: { runCommand: "./main", buildCommand: "rustc main.rs" },
  },
  {
    code: "hs",
    label: "Haskell",
    aliases: ["haskell"],
    shikiLang: "haskell",
    runConfig: { runCommand: "runhaskell main.hs" },
  },
  {
    code: "r",
    label: "R",
    aliases: [],
    shikiLang: "r",
    runConfig: { runCommand: "Rscript main.r" },
  },
  {
    code: "rb",
    label: "Ruby",
    aliases: ["ruby"],
    shikiLang: "ruby",
    runConfig: { runCommand: "ruby main.rb" },
  },
  {
    code: "cs",
    label: "C#",
    aliases: ["csharp", "c#"],
    shikiLang: "csharp",
    runConfig: { runCommand: "mono main.exe", buildCommand: "mcs main.cs" },
  },
  {
    code: "swift",
    label: "Swift",
    aliases: [],
    shikiLang: "swift",
    runConfig: { runCommand: "swift main.swift" },
  },
  {
    code: "kt",
    label: "Kotlin",
    aliases: ["kotlin"],
    shikiLang: "kotlin",
    runConfig: {
      runCommand: "java -jar main.jar",
      buildCommand: "kotlinc main.kt -include-runtime -d main.jar",
    },
  },
  {
    code: "php",
    label: "PHP",
    aliases: [],
    shikiLang: "php",
    runConfig: { runCommand: "php -f main.php" },
  },
  {
    code: "tex",
    label: "LaTeX",
    aliases: ["latex"],
    shikiLang: "latex",
    runConfig: {
      runCommand: "true",
      buildCommand:
        "pdflatex -interaction=nonstopmode -file-line-error main.tex",
    },
  },
  {
    code: "yaml",
    label: "YAML",
    aliases: ["yml"],
    shikiLang: "yaml",
  },
  {
    code: "x86",
    label: "x86",
    aliases: [],
    shikiLang: "asm",
    runConfig: {
      runCommand: 'bash -c "nasm main.x86 -felf64 && ld main.o && ./a.out"',
    },
  },
  {
    code: "aarch64",
    label: "AArch64",
    aliases: [],
    shikiLang: "asm",
    runConfig: {
      runCommand:
        'bash -c "echo "" >> main.aarch64 && mv main.aarch64 main.s && aarch64-linux-gnu-gcc -Wall -static -s main.s -o main && qemu-aarch64 main"',
    },
  },
  {
    code: "mips",
    label: "MIPS",
    aliases: [],
    shikiLang: "mipsasm",
    runConfig: { runCommand: "mipsy main.mips" },
  },
  {
    code: "adb",
    label: "Ada",
    aliases: ["ada"],
    shikiLang: "ada",
    runConfig: { runCommand: "./main", buildCommand: "gnat make main.adb" },
  },
  {
    code: "dart",
    label: "Dart",
    aliases: [],
    shikiLang: "dart",
    runConfig: {
      runCommand: "./main",
      buildCommand: "dart compile exe main.dart -o main",
    },
  },
  {
    code: "f95",
    label: "Fortran",
    aliases: ["fortran"],
    shikiLang: "fortran-free-form",
    runConfig: {
      runCommand: "./main",
      buildCommand: "gfortran main.f95 -o main",
    },
  },
  {
    code: "jl",
    label: "Julia",
    aliases: ["julia"],
    shikiLang: "julia",
    runConfig: { runCommand: "julia main.jl" },
  },
  {
    code: "karel",
    label: "Karel",
    aliases: [],
    shikiLang: "text",
  },
  {
    code: "lisp",
    label: "Lisp",
    aliases: [],
    shikiLang: "common-lisp",
    runConfig: { runCommand: "clisp main.lisp" },
  },
  {
    code: "lua",
    label: "Lua",
    aliases: [],
    shikiLang: "lua",
    runConfig: { runCommand: "lua main.lua" },
  },
  {
    code: "nim",
    label: "Nim",
    aliases: [],
    shikiLang: "nim",
    runConfig: { runCommand: "./main", buildCommand: "nim c main.nim" },
  },
  {
    code: "ml",
    label: "OCaml",
    aliases: ["ocaml"],
    shikiLang: "ocaml",
    runConfig: { runCommand: "ocaml main.ml" },
  },
  {
    code: "m",
    label: "Octave",
    aliases: ["octave", "matlab"],
    shikiLang: "matlab",
    runConfig: { runCommand: "octave -q main.m" },
  },
  {
    code: "pro",
    label: "Prolog",
    aliases: ["prolog"],
    shikiLang: "prolog",
    runConfig: { runCommand: "swipl -q -s main.pro" },
  },
  {
    code: "arr",
    label: "Pyret",
    aliases: ["pyret"],
    shikiLang: "text",
    runConfig: { runCommand: "pyret -q main.arr" },
  },
  {
    code: "rkt",
    label: "Racket",
    aliases: ["racket"],
    shikiLang: "racket",
    runConfig: { runCommand: "racket -f main.rkt" },
  },
  {
    code: "sage",
    label: "Sage",
    aliases: [],
    shikiLang: "python",
    runConfig: {
      runCommand: 'bash -c "mkdir -m 0700 .sage && sage main.sage"',
    },
  },
  {
    code: "scala",
    label: "Scala",
    aliases: [],
    shikiLang: "scala",
    runConfig: { runCommand: "scala3 main.scala" },
  },
  {
    code: "dl",
    label: "Soufflé",
    aliases: ["souffle"],
    shikiLang: "text",
    runConfig: {
      runCommand: "./main",
      buildCommand: "souffle main.dl -o main",
    },
  },
  {
    code: "svelte",
    label: "Svelte",
    aliases: [],
    shikiLang: "svelte",
  },
  {
    code: "vb",
    label: "VB",
    aliases: [],
    shikiLang: "vb",
    runConfig: { runCommand: "mono main.exe", buildCommand: "vbnc main.vb" },
  },
  {
    code: "v",
    label: "Verilog",
    aliases: ["verilog"],
    shikiLang: "verilog",
  },
  {
    code: "vue",
    label: "Vue",
    aliases: [],
    shikiLang: "vue",
  },
  {
    code: "txt",
    label: "Plain Text",
    aliases: ["text", "plaintext"],
    shikiLang: "text",
  },
];

const LANGUAGE_BY_CODE = new Map<string, LanguageEntry>();
const ALIAS_TO_CODE = new Map<string, string>();

for (const entry of LANGUAGE_REGISTRY) {
  LANGUAGE_BY_CODE.set(entry.code, entry);
  for (const alias of entry.aliases) {
    ALIAS_TO_CODE.set(alias, entry.code);
  }
}

export const CODE_LANGUAGE_OPTIONS: readonly CodeLanguageOption[] =
  LANGUAGE_REGISTRY.map(({ code, label }) => ({ code, label }));

export function normalizeCodeLanguage(raw: string): string {
  const lower = raw.trim().toLowerCase();
  if (!lower) return "";
  return ALIAS_TO_CODE.get(lower) ?? lower;
}

export function getLanguageEntry(code: string): LanguageEntry | undefined {
  const normalized = normalizeCodeLanguage(code);
  return normalized ? LANGUAGE_BY_CODE.get(normalized) : undefined;
}

export function getCodeLanguageLabel(code: string): string {
  const normalized = normalizeCodeLanguage(code);
  if (!normalized) return "Plain Text";
  return LANGUAGE_BY_CODE.get(normalized)?.label ?? normalized.toUpperCase();
}

export function getShikiLanguage(code: string): string {
  const normalized = normalizeCodeLanguage(code);
  if (!normalized) return "text";
  return LANGUAGE_BY_CODE.get(normalized)?.shikiLang ?? normalized;
}

export function getLanguageRunConfig(
  code: string,
): LanguageRunConfig | undefined {
  return getLanguageEntry(code)?.runConfig;
}

export function isLanguageRunnable(code: string | undefined): boolean {
  if (!code) return false;
  const config = getLanguageRunConfig(code);
  return Boolean(config && config.runCommand.length > 0);
}

// ---------------------------------------------------------------------------
// Callout Registry

export type EdCalloutType = "info" | "warning" | "success" | "error";

export type CalloutIconKey =
  | "info"
  | "warning"
  | "check-circle"
  | "warning-octagon";

export interface CalloutSpec {
  readonly type: EdCalloutType;
  readonly label: string;
  readonly admonition: string;
  readonly admonitionAliases: readonly string[];
  readonly icon: CalloutIconKey;
  readonly accentColor: string;
  readonly containerClass: string;
  readonly edgeClass: string;
  readonly badgeClass: string;
  readonly lightTextColor: string;
  readonly darkTextColor: string;
}

export const CALLOUT_REGISTRY: Record<EdCalloutType, CalloutSpec> = {
  info: {
    type: "info",
    label: "Info",
    admonition: "NOTE",
    admonitionAliases: ["NOTE", "IMPORTANT"],
    icon: "info",
    accentColor: "#2563eb",
    containerClass: "bg-blue-50 dark:bg-blue-950",
    edgeClass: "bg-blue-600 dark:bg-blue-500",
    badgeClass: "bg-blue-600 dark:bg-blue-500",
    lightTextColor: "#172554",
    darkTextColor: "#eff6ff",
  },
  warning: {
    type: "warning",
    label: "Warning",
    admonition: "WARNING",
    admonitionAliases: ["WARNING"],
    icon: "warning",
    accentColor: "#d97706",
    containerClass: "bg-amber-50 dark:bg-amber-950",
    edgeClass: "bg-amber-600 dark:bg-amber-500",
    badgeClass: "bg-amber-600 dark:bg-amber-500",
    lightTextColor: "#451a03",
    darkTextColor: "#fffbeb",
  },
  success: {
    type: "success",
    label: "Success",
    admonition: "TIP",
    admonitionAliases: ["TIP"],
    icon: "check-circle",
    accentColor: "#059669",
    containerClass: "bg-emerald-50 dark:bg-emerald-950",
    edgeClass: "bg-emerald-600 dark:bg-emerald-500",
    badgeClass: "bg-emerald-600 dark:bg-emerald-500",
    lightTextColor: "#022c22",
    darkTextColor: "#ecfdf5",
  },
  error: {
    type: "error",
    label: "Error",
    admonition: "CAUTION",
    admonitionAliases: ["CAUTION"],
    icon: "warning-octagon",
    accentColor: "#dc2626",
    containerClass: "bg-red-50 dark:bg-red-950",
    edgeClass: "bg-red-600 dark:bg-red-500",
    badgeClass: "bg-red-600 dark:bg-red-500",
    lightTextColor: "#450a0a",
    darkTextColor: "#fef2f2",
  },
};

export const CALLOUT_TYPES: readonly EdCalloutType[] = [
  "info",
  "warning",
  "success",
  "error",
];

export const CALLOUT_LABELS: Record<EdCalloutType, string> = {
  info: CALLOUT_REGISTRY.info.label,
  warning: CALLOUT_REGISTRY.warning.label,
  success: CALLOUT_REGISTRY.success.label,
  error: CALLOUT_REGISTRY.error.label,
};

export const CALLOUT_TO_ADMONITION: Record<EdCalloutType, string> = {
  info: CALLOUT_REGISTRY.info.admonition,
  warning: CALLOUT_REGISTRY.warning.admonition,
  success: CALLOUT_REGISTRY.success.admonition,
  error: CALLOUT_REGISTRY.error.admonition,
};

export const ADMONITION_TO_CALLOUT: Record<string, EdCalloutType> =
  Object.fromEntries(
    CALLOUT_TYPES.flatMap((type) =>
      CALLOUT_REGISTRY[type].admonitionAliases.map((alias) => [alias, type]),
    ),
  );

export function normalizeCalloutType(raw: string | undefined): EdCalloutType {
  switch (raw?.toLowerCase()) {
    case "success":
      return "success";
    case "warning":
      return "warning";
    case "error":
      return "error";
    default:
      return "info";
  }
}

export function getCalloutSpec(raw: string | undefined): CalloutSpec {
  return CALLOUT_REGISTRY[normalizeCalloutType(raw)];
}
