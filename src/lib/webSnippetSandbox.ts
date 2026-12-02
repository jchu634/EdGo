export type WebSnippetTab = "preview" | "html" | "css" | "js";

export interface WebSnippetFiles {
  html: string;
  css: string;
  js: string;
}

export type WebSnippetConsoleLevel = "log" | "info" | "warn" | "error";

export interface WebSnippetConsoleEntry {
  id: number;
  level: WebSnippetConsoleLevel;
  text: string;
}

export type WebSnippetConsoleEvent =
  | { type: "entry"; level: WebSnippetConsoleLevel; text: string }
  | { type: "clear" };

export const MAX_CONSOLE_ENTRIES = 100;
export const MAX_CONSOLE_LINE_LENGTH = 2000;
export const MAX_RAW_CONSOLE_MESSAGE_LENGTH = 4096;

/**
 * Intentionally omits `allow-same-origin`, `allow-popups`, `allow-modals`,
 * `allow-top-navigation`, and `allow-downloads`:
 * - Without `allow-same-origin`, the `srcdoc` iframe runs in a unique opaque
 *   (`null`) origin, preventing scripts from stripping their own `sandbox`
 *   attribute or sharing WebView storage across snippets.
 */
export const WEB_SNIPPET_IFRAME_SANDBOX = "allow-scripts allow-forms";

/**
 * Strict offline CSP for untrusted snippet code inside `srcdoc`.
 * Blocks all outbound network requests (tracking, exfiltration, LAN/localhost
 * probing, external script loads) and restricts forms/base-uri.
 */
export const WEB_SNIPPET_INNER_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'; base-uri 'none';";

/**
 * Strict CSP for the minimal outer host shell that only mounts the sandboxed
 * `srcdoc` iframe. Allows `about:` / `self` for `srcdoc` across WebKit and
 * Chromium while blocking all network requests.
 */
export const WEB_SNIPPET_OUTER_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; child-src 'self' about: data: blob:; frame-src 'self' about: data: blob:; base-uri 'none'; form-action 'none';";

const EPHEMERAL_STORAGE_SHIM = [
  "(function(){",
  "function makeStorage(){",
  "var store=Object.create(null);",
  "return{",
  "get length(){return Object.keys(store).length;},",
  "clear:function(){store=Object.create(null);},",
  "getItem:function(k){k=String(k);return Object.prototype.hasOwnProperty.call(store,k)?store[k]:null;},",
  "key:function(i){var ks=Object.keys(store);return i>=0&&i<ks.length?ks[i]:null;},",
  "removeItem:function(k){delete store[String(k)];},",
  "setItem:function(k,v){store[String(k)]=String(v);}",
  "};",
  "}",
  "['localStorage','sessionStorage'].forEach(function(name){",
  "try{Object.defineProperty(window,name,{value:makeStorage(),configurable:true,enumerable:true,writable:false});}catch(_){}",
  "});",
  "})();",
].join("");

const CONSOLE_CAPTURE_SHIM = [
  "(function(){",
  `var MAX=${MAX_CONSOLE_ENTRIES};`,
  `var MAX_LEN=${MAX_CONSOLE_LINE_LENGTH};`,
  "var count=0;",
  "function emit(payload){",
  "try{window.parent.postMessage(payload,'*');}catch(_){}",
  "}",
  "function formatArg(val){",
  "if(typeof val==='string')return val;",
  "if(val===null)return 'null';",
  "if(val===undefined)return 'undefined';",
  "if(typeof val==='number'||typeof val==='boolean'||typeof val==='bigint')return String(val);",
  "if(typeof val==='symbol')return val.toString();",
  "if(typeof val==='function')return '[Function'+(val.name?': '+val.name:'')+']';",
  "if(val instanceof Error)return val.stack||(val.name+': '+val.message);",
  "try{",
  "var seen=typeof WeakSet==='function'?new WeakSet():null;",
  "return JSON.stringify(val,function(_,v){",
  "if(typeof v==='bigint')return v.toString()+'n';",
  "if(v&&typeof v==='object'){",
  "if(seen){if(seen.has(v))return '[Circular]';seen.add(v);}",
  "}",
  "return v;",
  "});",
  "}catch(_){try{return String(val);}catch(__){return '[Object]';}}",
  "}",
  "function send(level,args){",
  "if(count>=MAX)return;",
  "count++;",
  "var parts=[];",
  "for(var i=0;i<args.length;i++){parts.push(formatArg(args[i]));}",
  "var text=parts.join(' ');",
  "if(text.length>MAX_LEN)text=text.slice(0,MAX_LEN)+'…';",
  "emit({__edgoConsole:true,type:'entry',level:level,text:text});",
  "}",
  "var orig=window.console||{};",
  "[['log','log'],['info','info'],['debug','log'],['warn','warn'],['error','error']].forEach(function(pair){",
  "var method=pair[0],level=pair[1];",
  "var prev=typeof orig[method]==='function'?orig[method].bind(orig):null;",
  "try{",
  "orig[method]=function(){",
  "send(level,arguments);",
  "if(prev){try{prev.apply(orig,arguments);}catch(_){}}",
  "};",
  "}catch(_){}",
  "});",
  "var prevClear=typeof orig.clear==='function'?orig.clear.bind(orig):null;",
  "try{",
  "orig.clear=function(){",
  "count=0;",
  "emit({__edgoConsole:true,type:'clear'});",
  "if(prevClear){try{prevClear();}catch(_){}}",
  "};",
  "}catch(_){}",
  "window.addEventListener('error',function(e){",
  "var msg=e&&e.error?formatArg(e.error):(e&&e.message?String(e.message):'Script error');",
  "send('error',[msg]);",
  "});",
  "window.addEventListener('unhandledrejection',function(e){",
  "var reason=e&&'reason' in e?e.reason:'Unhandled promise rejection';",
  "send('error',['Unhandled promise rejection:',reason]);",
  "});",
  "})();",
].join("");

function escapeStyleContent(css: string): string {
  return css.replace(/<\/(style)/gi, "\\3c /$1");
}

function escapeScriptContent(js: string): string {
  return js.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
}

function serializeForInlineScript(value: string): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * Builds the inner HTML document assigned to the sandboxed iframe's `srcdoc`.
 * The CSP meta tag, ephemeral storage shim, and console capture shim are placed
 * first in `<head>` so user HTML/CSS/JS cannot weaken the policy or run before
 * the shims are ready.
 */
export function buildWebSnippetInnerHtml({
  html,
  css,
  js,
}: WebSnippetFiles): string {
  const safeCss = css ? `<style>${escapeStyleContent(css)}</style>` : "";
  const safeJs = js ? `<script>${escapeScriptContent(js)}</script>` : "";

  return (
    "<!DOCTYPE html>" +
    "<html>" +
    "<head>" +
    '<meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    `<meta http-equiv="Content-Security-Policy" content="${WEB_SNIPPET_INNER_CSP}">` +
    `<script>${EPHEMERAL_STORAGE_SHIM}${CONSOLE_CAPTURE_SHIM}</script>` +
    "<style>html,body{background-color:#ffffff;color:#111827;margin:0;padding:8px;box-sizing:border-box;}</style>" +
    safeCss +
    "</head>" +
    "<body>" +
    html +
    safeJs +
    "</body>" +
    "</html>"
  );
}

/**
 * Builds the minimal outer WebView HTML document that mounts the untrusted
 * snippet inside an isolated `<iframe sandbox>` via DOM `srcdoc` assignment,
 * avoiding any risk of HTML attribute breakout, and relays console output from
 * the iframe to React Native's read-only `onMessage` sink.
 */
export function buildWebSnippetHostHtml(files: WebSnippetFiles): string {
  const innerHtml = buildWebSnippetInnerHtml(files);
  const serializedDoc = serializeForInlineScript(innerHtml);

  const relayScript = [
    "(function(){",
    'var f=document.getElementById("edgo-snippet-frame");',
    "if(!f)return;",
    `var MAX=${MAX_CONSOLE_ENTRIES};`,
    `var MAX_LEN=${MAX_CONSOLE_LINE_LENGTH};`,
    "var sent=0;",
    'window.addEventListener("message",function(e){',
    "if(e.source!==f.contentWindow)return;",
    "var d=e.data;",
    'if(!d||typeof d!=="object"||d.__edgoConsole!==true)return;',
    "var b=window.ReactNativeWebView;",
    'if(!b||typeof b.postMessage!=="function")return;',
    'if(d.type==="clear"){sent=0;try{b.postMessage(JSON.stringify({type:"clear"}));}catch(_){}return;}',
    'if(d.type==="entry"&&sent<MAX){',
    "sent++;",
    'var lvl=d.level==="error"||d.level==="warn"||d.level==="info"?d.level:"log";',
    'var txt=typeof d.text==="string"?d.text.slice(0,MAX_LEN):"";',
    'try{b.postMessage(JSON.stringify({type:"entry",level:lvl,text:txt}));}catch(_){}',
    "}",
    "});",
    `f.srcdoc=${serializedDoc};`,
    "})();",
  ].join("");

  return (
    "<!DOCTYPE html>" +
    "<html>" +
    "<head>" +
    '<meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    `<meta http-equiv="Content-Security-Policy" content="${WEB_SNIPPET_OUTER_CSP}">` +
    "<style>html,body,iframe{margin:0;padding:0;width:100%;height:100%;border:0;display:block;background:#ffffff;overflow:hidden;}</style>" +
    "</head>" +
    "<body>" +
    `<iframe id="edgo-snippet-frame" sandbox="${WEB_SNIPPET_IFRAME_SANDBOX}" referrerpolicy="no-referrer"></iframe>` +
    `<script>${relayScript}</script>` +
    "</body>" +
    "</html>"
  );
}

/**
 * Strictly validates and sanitizes a raw `onMessage` string from the WebView
 * into an unprivileged console event. Drops oversized or malformed payloads.
 */
export function parseWebSnippetConsoleMessage(
  raw: string,
): WebSnippetConsoleEvent | null {
  if (typeof raw !== "string" || raw.length === 0) return null;
  if (raw.length > MAX_RAW_CONSOLE_MESSAGE_LENGTH) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }

  const record = parsed as Record<string, unknown>;
  if (record.type === "clear") {
    return { type: "clear" };
  }

  if (record.type === "entry" && typeof record.text === "string") {
    const level: WebSnippetConsoleLevel =
      record.level === "error" ||
      record.level === "warn" ||
      record.level === "info"
        ? record.level
        : "log";
    const text =
      record.text.length > MAX_CONSOLE_LINE_LENGTH
        ? `${record.text.slice(0, MAX_CONSOLE_LINE_LENGTH)}…`
        : record.text;
    return { type: "entry", level, text };
  }

  return null;
}

/**
 * Strictly allows only the initial `about:blank` host load, the `about:srcdoc`
 * sandboxed iframe, and same-document `#` fragment jumps on those two URLs.
 * Blocks all external URLs, custom schemes (`tel:`, `mailto:`, `edgo://`),
 * `file:`, `data:`, and `javascript:` navigations.
 */
export function isAllowedWebSnippetNavigationUrl(url: string): boolean {
  const normalized = url.trim().toLowerCase();
  return (
    normalized === "about:blank" ||
    normalized === "about:srcdoc" ||
    normalized.startsWith("about:blank#") ||
    normalized.startsWith("about:srcdoc#")
  );
}

/**
 * Normalizes Ed's `<web-snippet default-tab="...">` attribute for read-only
 * display, defaulting to `"preview"` so snippets auto-run unless explicitly
 * configured to open on a code tab.
 */
export function resolveWebSnippetDefaultTab(
  rawDefaultTab?: string,
): WebSnippetTab {
  switch ((rawDefaultTab ?? "").trim().toLowerCase()) {
    case "html":
      return "html";
    case "css":
      return "css";
    case "js":
    case "javascript":
      return "js";
    default:
      return "preview";
  }
}
