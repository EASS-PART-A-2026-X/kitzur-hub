/**
 * The practice round a student left unfinished here, ready to be continued.
 */
import type { UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";
import type { PracticeQuestion } from "../api/types";
import { DEFAULT_PRACTICE_COUNT } from "../config/constants";
import { clearRound, type OpenRound, readRound, restoreRound } from "../lib/practiceRound";
import { usePracticeSession } from "./usePractice";

/** The unfinished round and what can be done with it. */
interface OpenRoundState {
  /** Whether a stored round is still being matched with the server's questions. */
  checking: boolean;
  /** The stored round's questions, for the loading state. */
  query: UseQueryResult<PracticeQuestion[]>;
  /** The round to offer, or null when there is nothing to continue. */
  open: OpenRound | null;
  /** Look at the storage again, after a round was left. */
  refresh: () => void;
  /** Stop offering the round but keep it stored until another one is answered. */
  hide: () => void;
  /** Give the round up. */
  discard: () => void;
}

/**
 * Read the stored round and fetch its questions again, so deleted ones drop out. When they cannot
 * be fetched nothing is offered, and the round stays stored for the next visit.
 *
 * @param courseId Course id.
 * @param roundId Which round, see `courseRoundId` and `lectureRoundId`.
 * @returns The round to offer and its actions.
 */
export function useOpenRound(courseId: number, roundId: string): OpenRoundState {
  /** The stored round and when it was read, which keeps each read's questions apart. */
  const read = () => ({ saved: readRound(roundId), at: Date.now() });
  const [{ saved, at }, setStored] = useState(read);
  const questions = usePracticeSession(
    courseId,
    {
      count: DEFAULT_PRACTICE_COUNT,
      lectureId: null,
      answerType: null,
      questionIds: saved?.questions.map(({ id }) => id) ?? null,
    },
    saved ? at : null,
  );
  /** Stop offering the round. */
  const hide = () => setStored({ saved: null, at: Date.now() });
  return {
    query: questions,
    checking: saved !== null && questions.isPending,
    open: saved && questions.data ? restoreRound(saved, questions.data) : null,
    refresh: () => setStored(read()),
    hide,
    discard: () => {
      clearRound(roundId);
      hide();
    },
  };
}
