import { fireEvent, render } from "@testing-library/react-native";
import { useUniwind } from "uniwind";
import { ConfirmDialog } from "@/src/components/Dialog";

jest.mock("phosphor-react-native", () => {
  const React = require("react");
  const makeIcon = (name: string) => (props: Record<string, unknown>) =>
    React.createElement(name, props);
  return {
    WarningIcon: makeIcon("WarningIcon"),
    XIcon: makeIcon("XIcon"),
  };
});

describe("ConfirmDialog", () => {
  beforeEach(() => {
    (useUniwind as jest.Mock).mockReturnValue({ theme: "light" });
  });

  test("renders default variant with confirm and cancel buttons", async () => {
    let confirmed = 0;
    let cancelled = 0;

    const screen = await render(
      <ConfirmDialog
        visible
        title="Post question?"
        message='Post "HW1" to this course?'
        confirmLabel="Post"
        cancelLabel="Cancel"
        onConfirm={() => {
          confirmed += 1;
        }}
        onCancel={() => {
          cancelled += 1;
        }}
      />,
    );

    const root = screen.root;
    if (!root) throw new Error("Expected ConfirmDialog root");
    const modals = root.queryAll((n) => n.type === "Modal", {
      includeSelf: true,
    });
    expect(modals).toHaveLength(1);
    expect(modals[0].props.visible).toBe(true);
    expect(modals[0].props.statusBarTranslucent).toBe(true);
    expect(modals[0].props.navigationBarTranslucent).toBe(true);

    // Default variant does not show destructive warning icon
    expect(root.queryAll((n) => n.type === "WarningIcon")).toHaveLength(0);

    const postBtn = screen.getByRole("button", { name: "Post" });
    const cancelBtn = screen.getByRole("button", { name: "Cancel" });

    await fireEvent.press(postBtn);
    expect(confirmed).toBe(1);

    await fireEvent.press(cancelBtn);
    expect(cancelled).toBe(1);
  });

  test("renders destructive variant with distinct styling and no header icon", async () => {
    (useUniwind as jest.Mock).mockReturnValue({ theme: "dark" });
    let confirmed = 0;

    const defaultScreen = await render(
      <ConfirmDialog
        visible
        title="Post question?"
        message="Post this question?"
        confirmLabel="Post"
        cancelLabel="Cancel"
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );
    const defaultTitleClass =
      defaultScreen.getByText("Post question?").props.className;
    const defaultBtnClass = defaultScreen.getByRole("button", {
      name: "Post",
    }).props.className;
    await defaultScreen.unmount();

    const screen = await render(
      <ConfirmDialog
        visible
        title="Discard draft?"
        message="Your unsaved changes will be permanently deleted."
        variant="destructive"
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        onConfirm={() => {
          confirmed += 1;
        }}
        onCancel={() => {}}
      />,
    );

    const root = screen.root;
    if (!root) throw new Error("Expected ConfirmDialog root");
    expect(root.queryAll((n) => n.type === "WarningIcon")).toHaveLength(0);

    const title = screen.getByText("Discard draft?");
    expect(title.props.className).not.toBe(defaultTitleClass);

    const discardBtn = screen.getByRole("button", { name: "Discard" });
    expect(discardBtn.props.className).not.toBe(defaultBtnClass);

    await fireEvent.press(discardBtn);
    expect(confirmed).toBe(1);
  });

  test("hides cancel button when cancelLabel is null", async () => {
    const screen = await render(
      <ConfirmDialog
        visible
        title="Failed to send reply"
        message="Network failed after 3 retries."
        variant="destructive"
        confirmLabel="OK"
        cancelLabel={null}
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );

    expect(screen.getByRole("button", { name: "OK" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  });
});
