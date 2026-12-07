import type { TextStyle } from "react-native";
import type {
  MarkdownStyle,
  MarkdownTextInputStyle,
  Md4cFlags,
} from "react-native-enriched-markdown";
import {
  CALLOUT_REGISTRY,
  type EdCalloutType,
} from "@/src/lib/document/registries";

export const ED_FONTS = {
  display: "Rokkitt_400Regular",
  displayBold: "Rokkitt_700Bold",
  displayItalic: "Rokkitt_400Regular_Italic",
  mono: "IntelOneMono_400Regular",
} as const;

export const READER_MD4C_FLAGS: Md4cFlags = {
  underline: true,
  strikethrough: true,
  latexMath: true,
  admonitions: true,
  hardSoftBreaks: true,
  preserveBlankLines: false,
  superscript: false,
  subscript: false,
  highlight: false,
};

export interface MarkdownPalette {
  text: string;
  muted: string;
  link: string;
  inlineCodeBg: string;
  blockquoteBorder: string;
  blockquoteBg: string;
  blockquoteText: string;
  codeBlockBg: string;
  codeBlockText: string;
  marker: string;
  spoilerMask: string;
  spoilerEditText: string;
  spoilerEditBg: string;
  tableHeaderBg: string;
  tableEvenBg: string;
  tableOddBg: string;
  tableBorder: string;
  admonitions: {
    info: { color: string; backgroundColor: string };
    warning: { color: string; backgroundColor: string };
    success: { color: string; backgroundColor: string };
    error: { color: string; backgroundColor: string };
    important: { color: string; backgroundColor: string };
  };
}

const LIGHT_PALETTE: MarkdownPalette = {
  text: "#111827",
  muted: "#9ca3af",
  link: "#1d4ed8",
  inlineCodeBg: "#e5e7eb",
  blockquoteBorder: "#cbd5e1",
  blockquoteBg: "rgba(248, 250, 252, 0.7)",
  blockquoteText: "#334155",
  codeBlockBg: "#f3f4f6",
  codeBlockText: "#1f2937",
  marker: "#111827",
  spoilerMask: "#70069e",
  spoilerEditText: "#581c87",
  spoilerEditBg: "#f3e8ff",
  tableHeaderBg: "#f3f4f6",
  tableEvenBg: "#ffffff",
  tableOddBg: "#f9fafb",
  tableBorder: "#d1d5db",
  admonitions: {
    info: { color: "#2563eb", backgroundColor: "#eff6ff" },
    warning: { color: "#d97706", backgroundColor: "#fffbeb" },
    success: { color: "#059669", backgroundColor: "#ecfdf5" },
    error: { color: "#dc2626", backgroundColor: "#fef2f2" },
    important: { color: "#70069e", backgroundColor: "#faf5ff" },
  },
};

const DARK_PALETTE: MarkdownPalette = {
  text: "#f1f5f9",
  muted: "#737373",
  link: "#3b82f6",
  inlineCodeBg: "#404040",
  blockquoteBorder: "#475569",
  blockquoteBg: "rgba(30, 41, 59, 0.5)",
  blockquoteText: "#cbd5e1",
  codeBlockBg: "#1f2937",
  codeBlockText: "#f3f4f6",
  marker: "#ffffff",
  spoilerMask: "#a855f7",
  spoilerEditText: "#e9d5ff",
  spoilerEditBg: "rgba(112, 6, 158, 0.35)",
  tableHeaderBg: "#262626",
  tableEvenBg: "#171717",
  tableOddBg: "#1f1f1f",
  tableBorder: "#404040",
  admonitions: {
    info: { color: "#3b82f6", backgroundColor: "#172554" },
    warning: { color: "#f59e0b", backgroundColor: "#451a03" },
    success: { color: "#10b981", backgroundColor: "#022c22" },
    error: { color: "#ef4444", backgroundColor: "#450a0a" },
    important: { color: "#c084fc", backgroundColor: "#3b0764" },
  },
};

export function getMarkdownPalette(isDark: boolean): MarkdownPalette {
  return isDark ? DARK_PALETTE : LIGHT_PALETTE;
}

function buildReaderStyle(
  p: MarkdownPalette,
  textColorOverride?: string,
): MarkdownStyle {
  const textColor = textColorOverride ?? p.text;
  const markerColor = textColorOverride ?? p.marker;
  return {
    paragraph: {
      fontFamily: ED_FONTS.display,
      fontSize: 14,
      lineHeight: 16,
      color: textColor,
      marginBottom: 8,
    },
    h1: {
      fontFamily: ED_FONTS.displayBold,
      fontWeight: "normal",
      fontSize: 24,
      lineHeight: 28,
      color: textColor,
      marginTop: 8,
      marginBottom: 4,
    },
    h2: {
      fontFamily: ED_FONTS.displayBold,
      fontWeight: "normal",
      fontSize: 20,
      lineHeight: 24,
      color: textColor,
      marginTop: 8,
      marginBottom: 4,
    },
    h3: {
      fontFamily: ED_FONTS.displayBold,
      fontWeight: "normal",
      fontSize: 18,
      lineHeight: 22,
      color: textColor,
      marginTop: 6,
      marginBottom: 4,
    },
    h4: {
      fontFamily: ED_FONTS.displayBold,
      fontWeight: "normal",
      fontSize: 16,
      lineHeight: 19,
      color: textColor,
      marginTop: 6,
      marginBottom: 4,
    },
    // Use real bundled Rokkitt weight/italic fonts (Rokkitt_700Bold,
    // Rokkitt_400Regular_Italic, and via patch Rokkitt_700Bold_Italic when
    // combined) rather than Android/iOS synthetic bold & oblique.
    strong: {
      fontFamily: ED_FONTS.displayBold,
      fontWeight: "normal",
    },
    em: {
      fontFamily: ED_FONTS.displayItalic,
      fontStyle: "normal",
    },
    underline: {
      color: textColor,
    },
    strikethrough: {
      color: textColor,
    },
    code: {
      fontFamily: ED_FONTS.mono,
      fontSize: 13,
      color: textColor,
      backgroundColor: p.inlineCodeBg,
      borderColor: "transparent",
    },
    link: {
      color: p.link,
      underline: true,
    },
    blockquote: {
      fontFamily: ED_FONTS.display,
      fontSize: 14,
      lineHeight: 16,
      color: textColorOverride ?? p.blockquoteText,
      borderColor: p.blockquoteBorder,
      borderWidth: 4,
      gapWidth: 12,
      backgroundColor: p.blockquoteBg,
      borderRadius: 8,
      padding: 10,
      marginTop: 8,
      marginBottom: 8,
      admonitions: {
        note: p.admonitions.info,
        warning: p.admonitions.warning,
        tip: p.admonitions.success,
        caution: p.admonitions.error,
        important: p.admonitions.important,
      },
    },
    list: {
      fontFamily: ED_FONTS.display,
      fontSize: 14,
      lineHeight: 16,
      color: textColor,
      bulletColor: markerColor,
      bulletSize: 5,
      markerColor,
      marginLeft: 18,
      gapWidth: 10,
      itemSpacing: 6,
      marginTop: 4,
      marginBottom: 8,
    },
    codeBlock: {
      fontFamily: ED_FONTS.mono,
      fontSize: 14,
      lineHeight: 20,
      color: p.codeBlockText,
      backgroundColor: p.codeBlockBg,
      borderRadius: 8,
      padding: 12,
      marginTop: 8,
      marginBottom: 8,
    },
    math: {
      fontSize: 17,
      color: textColor,
      backgroundColor: "transparent",
      padding: 6,
      marginTop: 6,
      marginBottom: 6,
    },
    inlineMath: {
      color: textColor,
    },
    spoiler: {
      color: p.spoilerMask,
      solid: { borderRadius: 4 },
    },
    table: {
      fontFamily: ED_FONTS.display,
      headerFontFamily: ED_FONTS.displayBold,
      fontSize: 14,
      lineHeight: 18,
      color: textColor,
      headerTextColor: textColor,
      headerBackgroundColor: p.tableHeaderBg,
      rowEvenBackgroundColor: p.tableEvenBg,
      rowOddBackgroundColor: p.tableOddBg,
      borderColor: p.tableBorder,
      borderWidth: 1,
      borderRadius: 8,
      cellPaddingHorizontal: 10,
      cellPaddingVertical: 6,
      marginTop: 8,
      marginBottom: 8,
    },
  };
}

function buildEditorStyle(p: MarkdownPalette): MarkdownTextInputStyle {
  return {
    strong: { color: p.text },
    em: { color: p.text },
    link: { color: p.link, underline: true },
    spoiler: {
      color: p.spoilerEditText,
      backgroundColor: p.spoilerEditBg,
    },
    h1: { fontSize: 24, fontWeight: "700", color: p.text },
    h2: { fontSize: 20, fontWeight: "700", color: p.text },
    h3: { fontSize: 18, fontWeight: "700", color: p.text },
    h4: { fontSize: 16, fontWeight: "700", color: p.text },
    list: { itemSpacing: 4 },
  };
}

function buildEditorTextStyle(p: MarkdownPalette): TextStyle {
  return {
    fontFamily: ED_FONTS.display,
    fontSize: 14,
    color: p.text,
  };
}

// Pre-built stable objects so EnrichedMarkdownText never re-normalizes or
// re-sends style props on unrelated parent re-renders.
const LIGHT_READER_STYLE = buildReaderStyle(LIGHT_PALETTE);
const DARK_READER_STYLE = buildReaderStyle(DARK_PALETTE);

const LIGHT_BLOCKQUOTE_READER_STYLE = buildReaderStyle(
  LIGHT_PALETTE,
  LIGHT_PALETTE.blockquoteText,
);
const DARK_BLOCKQUOTE_READER_STYLE = buildReaderStyle(
  DARK_PALETTE,
  DARK_PALETTE.blockquoteText,
);

const CALLOUT_READER_STYLES: Record<
  "light" | "dark",
  Record<EdCalloutType, MarkdownStyle>
> = {
  light: {
    info: buildReaderStyle(LIGHT_PALETTE, CALLOUT_REGISTRY.info.lightTextColor),
    warning: buildReaderStyle(
      LIGHT_PALETTE,
      CALLOUT_REGISTRY.warning.lightTextColor,
    ),
    success: buildReaderStyle(
      LIGHT_PALETTE,
      CALLOUT_REGISTRY.success.lightTextColor,
    ),
    error: buildReaderStyle(
      LIGHT_PALETTE,
      CALLOUT_REGISTRY.error.lightTextColor,
    ),
  },
  dark: {
    info: buildReaderStyle(DARK_PALETTE, CALLOUT_REGISTRY.info.darkTextColor),
    warning: buildReaderStyle(
      DARK_PALETTE,
      CALLOUT_REGISTRY.warning.darkTextColor,
    ),
    success: buildReaderStyle(
      DARK_PALETTE,
      CALLOUT_REGISTRY.success.darkTextColor,
    ),
    error: buildReaderStyle(DARK_PALETTE, CALLOUT_REGISTRY.error.darkTextColor),
  },
};

const LIGHT_EDITOR_STYLE = buildEditorStyle(LIGHT_PALETTE);
const DARK_EDITOR_STYLE = buildEditorStyle(DARK_PALETTE);

const LIGHT_EDITOR_TEXT_STYLE = buildEditorTextStyle(LIGHT_PALETTE);
const DARK_EDITOR_TEXT_STYLE = buildEditorTextStyle(DARK_PALETTE);

export function getReaderMarkdownStyle(isDark: boolean): MarkdownStyle {
  return isDark ? DARK_READER_STYLE : LIGHT_READER_STYLE;
}

export function getBlockquoteReaderMarkdownStyle(
  isDark: boolean,
): MarkdownStyle {
  return isDark ? DARK_BLOCKQUOTE_READER_STYLE : LIGHT_BLOCKQUOTE_READER_STYLE;
}

export function getCalloutReaderMarkdownStyle(
  isDark: boolean,
  calloutType: EdCalloutType,
): MarkdownStyle {
  return CALLOUT_READER_STYLES[isDark ? "dark" : "light"][calloutType];
}

export function getEditorMarkdownStyle(
  isDark: boolean,
): MarkdownTextInputStyle {
  return isDark ? DARK_EDITOR_STYLE : LIGHT_EDITOR_STYLE;
}

export function getEditorTextStyle(isDark: boolean): TextStyle {
  return isDark ? DARK_EDITOR_TEXT_STYLE : LIGHT_EDITOR_TEXT_STYLE;
}
