const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

function loadTsModule(relPath, mocks = {}, options = {}) {
  const filename = path.resolve(relPath);
  const compilerOptions = {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    ...(options.jsx ? { jsx: ts.JsxEmit.ReactJSX } : {}),
  };
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions,
    fileName: filename,
  }).outputText;

  const mod = { exports: {} };
  vm.runInNewContext(code, {
    exports: mod.exports,
    module: mod,
    console,
    TextDecoder,
    TextEncoder,
    URL,
    URLSearchParams,
    Response,
    __DEV__: false,
    setTimeout,
    clearTimeout,
    ...options.globals,
    require: (id) => {
      if (id in mocks) return mocks[id];
      return require(id);
    },
  });
  return mod.exports;
}

module.exports = { loadTsModule };
