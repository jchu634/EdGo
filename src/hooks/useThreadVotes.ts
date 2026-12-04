import { Effect } from "effect";
import { useState } from "react";
import { useAppRuntime } from "@/src/lib/effect/runtime";
import { SessionService } from "@/src/lib/effect/session";
import { ThreadStore } from "@/src/lib/effect/threadStore";
import type { ThreadDetail } from "@/src/lib/thread-detail";
import {
  starThread,
  unstarThread,
  unvoteComment,
  unvoteThread,
  upvoteComment,
  upvoteThread,
} from "@/src/lib/threads";

export interface VoteState {
  isStarred: boolean;
  starCount: number;
  isVoted: boolean;
  voteCount: number;
  commentVotes: Map<number, boolean>;
  commentVoteCounts: Map<number, number>;
}

type NestedComment = ThreadDetail["comments"][number];

function buildVoteState(thread: ThreadDetail): VoteState {
  const commentVotes = new Map<number, boolean>();
  const commentVoteCounts = new Map<number, number>();
  const walk = (comments: readonly NestedComment[]) => {
    for (const c of comments) {
      commentVotes.set(c.id, c.vote === 1);
      commentVoteCounts.set(c.id, c.vote_count);
      if (c.comments.length > 0) walk(c.comments);
    }
  };
  walk(thread.comments);
  walk(thread.answers);
  return {
    isStarred: thread.is_starred,
    starCount: thread.star_count,
    isVoted: (thread.vote ?? 0) === 1,
    voteCount: thread.vote_count,
    commentVotes,
    commentVoteCounts,
  };
}

const EMPTY_VOTE_STATE: VoteState = {
  isStarred: false,
  starCount: 0,
  isVoted: false,
  voteCount: 0,
  commentVotes: new Map(),
  commentVoteCounts: new Map(),
};

export function useThreadVotes(thread: ThreadDetail | null, readOnly = false) {
  const runtime = useAppRuntime();
  const [state, setState] = useState<VoteState>(EMPTY_VOTE_STATE);
  const [trackedThread, setTrackedThread] = useState<ThreadDetail | null>(null);

  if (thread !== trackedThread) {
    setTrackedThread(thread);
    setState(thread ? buildVoteState(thread) : EMPTY_VOTE_STATE);
  }

  function toggleStar() {
    if (!thread || readOnly) return;
    const next = !state.isStarred;
    const prevStarred = state.isStarred;
    const prevCount = state.starCount;
    const nextCount = prevCount + (next ? 1 : -1);
    setState((s) => ({
      ...s,
      isStarred: next,
      starCount: s.starCount + (next ? 1 : -1),
    }));
    const program = Effect.gen(function* () {
      const session = yield* SessionService;
      const store = yield* ThreadStore;
      const sessionEpoch = yield* session.getSessionEpoch();

      yield* (next ? starThread : unstarThread)(thread.id).pipe(
        Effect.tapError((err) =>
          Effect.sync(() => {
            console.error(
              `[Star] failed to ${next ? "star" : "unstar"} ${thread.id}:`,
              err,
            );
            setState((s) => ({
              ...s,
              isStarred: prevStarred,
              starCount: prevCount,
            }));
          }),
        ),
      );

      yield* store
        .updateThreadStar(thread.id, next, nextCount, { sessionEpoch })
        .pipe(
          Effect.tapError((err) =>
            Effect.logError(
              `[Star] local DB persist failed for ${thread.id}:`,
              err,
            ),
          ),
        );
    }).pipe(Effect.ignore);
    runtime.runFork(program);
  }

  function toggleVote() {
    if (!thread || readOnly) return;
    const next = !state.isVoted;
    const prevVoted = state.isVoted;
    const prevCount = state.voteCount;
    const nextCount = prevCount + (next ? 1 : -1);
    setState((s) => ({
      ...s,
      isVoted: next,
      voteCount: s.voteCount + (next ? 1 : -1),
    }));
    const program = Effect.gen(function* () {
      const session = yield* SessionService;
      const store = yield* ThreadStore;
      const sessionEpoch = yield* session.getSessionEpoch();

      yield* (next ? upvoteThread : unvoteThread)(thread.id).pipe(
        Effect.tapError((err) =>
          Effect.sync(() => {
            console.error(
              `[Vote] failed to ${next ? "upvote" : "unvote"} ${thread.id}:`,
              err,
            );
            setState((s) => ({
              ...s,
              isVoted: prevVoted,
              voteCount: prevCount,
            }));
          }),
        ),
      );

      yield* store
        .updateThreadVote(thread.id, next, nextCount, { sessionEpoch })
        .pipe(
          Effect.tapError((err) =>
            Effect.logError(
              `[Vote] local DB persist failed for ${thread.id}:`,
              err,
            ),
          ),
        );
    }).pipe(Effect.ignore);
    runtime.runFork(program);
  }

  function toggleCommentVote(commentId: number, currentVoted: boolean) {
    if (readOnly) return;
    const next = !currentVoted;
    const prevCount = state.commentVoteCounts.get(commentId) ?? 0;
    const nextCount = prevCount + (next ? 1 : -1);
    const threadId = thread?.id ?? null;

    setState((s) => {
      const commentVotes = new Map(s.commentVotes);
      commentVotes.set(commentId, next);
      const commentVoteCounts = new Map(s.commentVoteCounts);
      commentVoteCounts.set(
        commentId,
        (commentVoteCounts.get(commentId) ?? 0) + (next ? 1 : -1),
      );
      return { ...s, commentVotes, commentVoteCounts };
    });

    const program = Effect.gen(function* () {
      const session = yield* SessionService;
      const store = yield* ThreadStore;
      const sessionEpoch = yield* session.getSessionEpoch();

      yield* (next ? upvoteComment : unvoteComment)(commentId).pipe(
        Effect.tapError((err) =>
          Effect.sync(() => {
            console.error(
              `[Vote] failed to ${next ? "upvote" : "unvote"} comment ${commentId}:`,
              err,
            );
            setState((s) => {
              const commentVotes = new Map(s.commentVotes);
              commentVotes.set(commentId, !next);
              const commentVoteCounts = new Map(s.commentVoteCounts);
              commentVoteCounts.set(
                commentId,
                (commentVoteCounts.get(commentId) ?? 0) + (next ? -1 : 1),
              );
              return { ...s, commentVotes, commentVoteCounts };
            });
          }),
        ),
      );

      if (threadId !== null) {
        yield* store
          .updateCommentVote(threadId, commentId, next, nextCount, {
            sessionEpoch,
          })
          .pipe(
            Effect.tapError((err) =>
              Effect.logError(
                `[Vote] local DB persist failed for comment ${commentId}:`,
                err,
              ),
            ),
          );
      }
    }).pipe(Effect.ignore);
    runtime.runFork(program);
  }

  return {
    isStarred: state.isStarred,
    starCount: state.starCount,
    isVoted: state.isVoted,
    voteCount: state.voteCount,
    commentVotes: state.commentVotes,
    commentVoteCounts: state.commentVoteCounts,
    toggleStar,
    toggleVote,
    toggleCommentVote,
  };
}
