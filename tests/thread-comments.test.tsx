import { act, fireEvent, render } from "@testing-library/react-native";
import type React from "react";
import { useState } from "react";
import { View } from "react-native";

jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: "light" },
}));

jest.mock("expo-router", () => ({
  Link: ({
    href,
    children,
  }: {
    href: string;
    children: React.ReactElement;
  }) => {
    const ReactMod = require("react");
    return ReactMod.cloneElement(children, { testID: `link:${href}` });
  },
}));

jest.mock("phosphor-react-native", () => {
  const ReactMod = require("react");
  return new Proxy(
    {},
    {
      get(_target, prop) {
        return (props: Record<string, unknown>) =>
          ReactMod.createElement(String(prop), props);
      },
    },
  );
});

jest.mock("react-native-reanimated", () => {
  const ReactMod = require("react");
  return {
    __esModule: true,
    default: {
      createAnimatedComponent: (Comp: React.ComponentType<unknown>) => Comp,
    },
    useSharedValue: (initial: number) =>
      ReactMod.useState(() => ({
        value: initial,
        set: () => {},
      }))[0],
    useAnimatedStyle: () => ({}),
    withSequence: (v: unknown) => v,
    withSpring: (v: unknown) => v,
  };
});

const mockMarkdownRenderCounts = new Map<string, number>();

jest.mock("@/src/components/MarkdownContent", () => {
  const ReactMod = require("react");
  const { Text: RNText } = require("react-native");
  return {
    __esModule: true,
    // Intentionally unmemoized so render counts directly prove CommentItem's React.memo bailout.
    default: function MockMarkdownContent({
      node,
    }: {
      node: { tag: string; children: Array<{ value?: string }> };
    }) {
      const label = node.children?.[0]?.value ?? "doc";
      mockMarkdownRenderCounts.set(
        label,
        (mockMarkdownRenderCounts.get(label) ?? 0) + 1,
      );
      return ReactMod.createElement(RNText, null, label);
    },
  };
});

import {
  CommentItem,
  type CommentType,
  ContinueThreadRow,
  flattenCommentTree,
  MAX_DEPTH,
} from "@/src/components/ThreadComments";
import type { XmlElementNode } from "@/src/lib/document/xmlAst";

function makeComment(
  id: number,
  overrides: Partial<CommentType> = {},
): CommentType {
  return {
    id,
    user_id: id * 10,
    course_id: 101,
    thread_id: 1000,
    original_id: null,
    parent_id: null,
    editor_id: null,
    number: id,
    type: "comment",
    kind: "normal",
    content: `<document><paragraph>Comment ${id}</paragraph></document>`,
    document: `Comment ${id}`,
    flag_count: 0,
    vote_count: id,
    is_endorsed: false,
    is_anonymous: false,
    is_private: false,
    is_resolved: false,
    created_by_bot_id: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: null,
    deleted_at: null,
    anonymous_id: 0,
    vote: 0,
    comments: [],
    ...overrides,
  };
}

function makeDocNode(text: string): XmlElementNode {
  return {
    type: "element",
    tag: "document",
    attrs: {},
    children: [{ type: "text", value: text }],
  };
}

describe("flattenCommentTree", () => {
  test("flattens nested siblings with accurate ancestorHasMore and isLastInRootSubtree flags", () => {
    const tree: CommentType[] = [
      makeComment(1, {
        comments: [
          makeComment(2, {
            comments: [makeComment(3)],
          }),
          makeComment(4),
        ],
      }),
      makeComment(5),
    ];

    const rows = flattenCommentTree(tree);
    expect(
      rows.map((r) => ({
        kind: r.kind,
        key: r.key,
        depth: r.depth,
        ancestorHasMore: r.ancestorHasMore,
        isLastSibling: r.kind === "comment" ? r.isLastSibling : true,
        isLastInRootSubtree: r.isLastInRootSubtree,
      })),
    ).toEqual([
      {
        kind: "comment",
        key: "comment-1",
        depth: 0,
        ancestorHasMore: [],
        isLastSibling: true,
        isLastInRootSubtree: false,
      },
      {
        kind: "comment",
        key: "comment-2",
        depth: 1,
        ancestorHasMore: [],
        isLastSibling: false,
        isLastInRootSubtree: false,
      },
      {
        kind: "comment",
        key: "comment-3",
        depth: 2,
        ancestorHasMore: [true],
        isLastSibling: true,
        isLastInRootSubtree: false,
      },
      {
        kind: "comment",
        key: "comment-4",
        depth: 1,
        ancestorHasMore: [],
        isLastSibling: true,
        isLastInRootSubtree: true,
      },
      {
        kind: "comment",
        key: "comment-5",
        depth: 0,
        ancestorHasMore: [],
        isLastSibling: true,
        isLastInRootSubtree: true,
      },
    ]);
  });

  test("truncates at MAX_DEPTH and emits a continue row while preserving sibling guide lines", () => {
    // Build a chain down to depth 6, plus a sibling at depth 5 so ancestorHasMore[4] is tested.
    const depth6 = makeComment(60);
    const depth5First = makeComment(50, { comments: [depth6] });
    const depth5Second = makeComment(51);
    const depth4 = makeComment(40, { comments: [depth5First, depth5Second] });
    const depth3 = makeComment(30, { comments: [depth4] });
    const depth2 = makeComment(20, { comments: [depth3] });
    const depth1 = makeComment(10, { comments: [depth2] });
    const root = makeComment(1, { comments: [depth1] });

    const rows = flattenCommentTree([root]);

    expect(MAX_DEPTH).toBe(5);
    expect(rows.map((r) => r.key)).toEqual([
      "comment-1",
      "comment-10",
      "comment-20",
      "comment-30",
      "comment-40",
      "comment-50",
      "continue-50",
      "comment-51",
    ]);

    const continueRow = rows[6];
    expect(continueRow).toEqual({
      kind: "continue",
      key: "continue-50",
      parentCommentId: 50,
      depth: 6,
      ancestorHasMore: [false, false, false, false, true],
      isLastInRootSubtree: false,
    });

    const lastRow = rows[7];
    expect(lastRow.isLastInRootSubtree).toBe(true);
  });
});

describe("CommentItem & ContinueThreadRow", () => {
  beforeEach(() => {
    mockMarkdownRenderCounts.clear();
  });

  test("memoizes sibling CommentItems so voting on one does not re-render unaffected items", async () => {
    const commentA = makeComment(1, { vote_count: 2 });
    const commentB = makeComment(2, { vote_count: 5 });
    const xmlA = makeDocNode("Body A");
    const xmlB = makeDocNode("Body B");
    const renderContext = { courseId: 101, maxThreadNumber: 50 };
    const ancestorHasMore: readonly boolean[] = [];

    let triggerVoteA!: () => void;

    const stableVote = jest.fn();
    const stableReply = jest.fn();
    const stableEdit = jest.fn();

    function StableHarness() {
      const [votedA, setVotedA] = useState(false);
      triggerVoteA = () => setVotedA((v) => !v);

      return (
        <View>
          <CommentItem
            comment={commentA}
            authorName="Alice"
            authorAvatar={null}
            parsedXml={xmlA}
            renderContext={renderContext}
            depth={0}
            ancestorHasMore={ancestorHasMore}
            isLastSibling
            isLastInRootSubtree
            isVoted={votedA}
            voteCount={votedA ? 3 : 2}
            canReply
            canEdit={false}
            hasReplyDraft={false}
            hasEditDraft={false}
            onVoteToggle={stableVote}
            onReply={stableReply}
            onEdit={stableEdit}
          />
          <CommentItem
            comment={commentB}
            authorName="Bob"
            authorAvatar={null}
            parsedXml={xmlB}
            renderContext={renderContext}
            depth={0}
            ancestorHasMore={ancestorHasMore}
            isLastSibling
            isLastInRootSubtree
            isVoted={false}
            voteCount={5}
            canReply
            canEdit
            hasReplyDraft
            hasEditDraft
            onVoteToggle={stableVote}
            onReply={stableReply}
            onEdit={stableEdit}
          />
        </View>
      );
    }

    const stableScreen = await render(<StableHarness />);
    expect(mockMarkdownRenderCounts.get("Body A")).toBe(1);
    expect(mockMarkdownRenderCounts.get("Body B")).toBe(1);

    await act(async () => {
      triggerVoteA();
    });

    // Comment A re-rendered on vote toggle, while Comment B's React.memo bailed out completely.
    expect(mockMarkdownRenderCounts.get("Body A")).toBe(2);
    expect(mockMarkdownRenderCounts.get("Body B")).toBe(1);

    await fireEvent.press(stableScreen.getByLabelText("Reply to Bob"));
    expect(stableReply).toHaveBeenCalledWith(commentB, "Bob");

    await fireEvent.press(stableScreen.getByLabelText("Edit comment"));
    expect(stableEdit).toHaveBeenCalledWith(commentB);

    await stableScreen.unmount();
  });

  test("ContinueThreadRow links to the nested comment route", async () => {
    const screen = await render(
      <ContinueThreadRow
        courseId={101}
        threadNumber={42}
        parentCommentId={50}
        depth={6}
        ancestorHasMore={[false, false, false, false, true]}
        isLastInRootSubtree
      />,
    );

    expect(screen.getByText("Continue thread →")).toBeTruthy();
    expect(screen.getByTestId("link:/courses/101/42/50")).toBeTruthy();

    await screen.unmount();
  });
});
