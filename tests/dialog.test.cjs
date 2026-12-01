const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const React = require("react");
const { act, create } = require("react-test-renderer");
const ts = require("typescript");

global.IS_REACT_ACT_ENVIRONMENT = true;

function loadDialogModule(theme = "light") {
  const filename = path.resolve("src/components/Dialog.tsx");
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: filename,
  }).outputText;

  const makeIcon = (name) => (props) => React.createElement(name, props);
  const mocks = {
    cn: { cn: (...args) => args.filter(Boolean).join(" ") },
    "phosphor-react-native": {
      WarningIcon: makeIcon("WarningIcon"),
      XIcon: makeIcon("XIcon"),
    },
    "react-native": {
      KeyboardAvoidingView: "KeyboardAvoidingView",
      Modal: "Modal",
      Platform: { OS: "ios" },
      Pressable: "Pressable",
      StyleSheet: {
        absoluteFill: {
          position: "absolute",
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
        },
      },
      Text: "Text",
      View: "View",
    },
    uniwind: {
      useUniwind: () => ({ theme }),
    },
  };

  const mod = { exports: {} };
  vm.runInNewContext(code, {
    exports: mod.exports,
    module: mod,
    console,
    require: (id) => {
      if (id in mocks) return mocks[id];
      return require(id);
    },
  });
  return mod.exports;
}

test("ConfirmDialog renders default variant with primary purple button and cancel button", () => {
  const { ConfirmDialog } = loadDialogModule("light");
  let confirmed = 0;
  let cancelled = 0;

  let tree;
  act(() => {
    tree = create(
      React.createElement(ConfirmDialog, {
        visible: true,
        title: "Post question?",
        message: 'Post "HW1" to this course?',
        confirmLabel: "Post",
        cancelLabel: "Cancel",
        onConfirm: () => {
          confirmed += 1;
        },
        onCancel: () => {
          cancelled += 1;
        },
      }),
    );
  });

  const modal = tree.root.findByType("Modal");
  assert.equal(modal.props.visible, true);
  assert.equal(modal.props.statusBarTranslucent, true);
  assert.equal(modal.props.navigationBarTranslucent, true);

  // Default variant does not show destructive warning icon
  assert.equal(tree.root.findAllByType("WarningIcon").length, 0);

  const buttons = tree.root.findAllByProps({ accessibilityRole: "button" });
  const postBtn = buttons.find((b) => b.props.accessibilityLabel === "Post");
  const cancelBtn = buttons.find(
    (b) => b.props.accessibilityLabel === "Cancel",
  );
  assert.ok(postBtn);
  assert.ok(cancelBtn);
  assert.match(postBtn.props.className, /bg-\[#70069e\]/);

  act(() => postBtn.props.onPress());
  assert.equal(confirmed, 1);

  act(() => cancelBtn.props.onPress());
  assert.equal(cancelled, 1);
});

test("ConfirmDialog renders destructive variant with red border, red title, red confirm button, and no header icon", () => {
  const { ConfirmDialog } = loadDialogModule("dark");
  let confirmed = 0;

  let tree;
  act(() => {
    tree = create(
      React.createElement(ConfirmDialog, {
        visible: true,
        title: "Discard draft?",
        message: "Your unsaved changes will be permanently deleted.",
        variant: "destructive",
        confirmLabel: "Discard",
        cancelLabel: "Keep editing",
        onConfirm: () => {
          confirmed += 1;
        },
        onCancel: () => {},
      }),
    );
  });

  assert.equal(tree.root.findAllByType("WarningIcon").length, 0);

  const title = tree.root
    .findAllByType("Text")
    .find((t) => t.props.children === "Discard draft?");
  assert.ok(title);
  assert.match(title.props.className, /text-red-700/);

  const card = tree.root
    .findAllByType("View")
    .find(
      (v) =>
        typeof v.props.className === "string" &&
        v.props.className.includes("rounded-2xl"),
    );
  assert.ok(card);
  assert.match(card.props.className, /border-red-200/);

  const discardBtn = tree.root
    .findAllByProps({ accessibilityRole: "button" })
    .find((b) => b.props.accessibilityLabel === "Discard");
  assert.ok(discardBtn);
  assert.match(discardBtn.props.className, /bg-red-600/);

  act(() => discardBtn.props.onPress());
  assert.equal(confirmed, 1);
});

test("ConfirmDialog hides cancel button when cancelLabel is null", () => {
  const { ConfirmDialog } = loadDialogModule("light");

  let tree;
  act(() => {
    tree = create(
      React.createElement(ConfirmDialog, {
        visible: true,
        title: "Failed to send reply",
        message: "Network failed after 3 retries.",
        variant: "destructive",
        confirmLabel: "OK",
        cancelLabel: null,
        onConfirm: () => {},
        onCancel: () => {},
      }),
    );
  });

  const labels = tree.root
    .findAllByProps({ accessibilityRole: "button" })
    .map((b) => b.props.accessibilityLabel);
  assert.ok(labels.includes("OK"));
  assert.ok(!labels.includes("Cancel"));
});
