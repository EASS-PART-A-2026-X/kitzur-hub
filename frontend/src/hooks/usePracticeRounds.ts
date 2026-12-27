/**
 * The practice page's rounds: which filters, which round is open, and how one leads to the next.
 */
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { DEFAULT_PRACTICE_COUNT, SEARCH_PARAMS } from "../config/constants";
import { nextRoundId } from "../lib/practice";
import { courseRoundId, type OpenRound } from "../lib/practiceRound";
import { useLectures } from "./useLectures";
import { useOpenRound } from "./useOpenRound";
import { type PracticeOptions, usePracticeSession } from "./usePractice";

/**
 * Read a lecture id from the URL (`?lectureId=5`, from "practice this lecture").
 *
 * @param raw The search param, if any.
 * @returns A positive integer id, or null.
 */
function lectureFromUrl(raw: string | null): number | null {
  const id = Number(raw);
  return raw && Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * Hold the page's filters and its open round. Arriving with one of the course's lectures in the
 * URL starts a round on it once the lectures load; leaving it keeps the lecture chosen in the setup.
 *
 * @param courseId Course id.
 * @returns The filters, the open round with its questions, the unfinished round to offer, and the
 *   actions that move between them.
 */
export function usePracticeRounds(courseId: number) {
  const [params, setParams] = useSearchParams();
  const linked = lectureFromUrl(params.get(SEARCH_PARAMS.lecture));
  const lectures = useLectures(courseId);
  const [options, setOptions] = useState<PracticeOptions>({
    count: DEFAULT_PRACTICE_COUNT,
    lectureId: null,
    answerType: null,
    questionIds: null,
  });
  const [round, setRound] = useState<number | null>(null);
  const [browsing, setBrowsing] = useState(false);
  // A continued round brings its questions along, so nothing is fetched for it.
  const [continued, setContinued] = useState<OpenRound | null>(null);
  const session = usePracticeSession(courseId, options, continued ? null : round);
  const roundId = courseRoundId(courseId);
  const unfinished = useOpenRound(courseId, roundId);

  /**
   * Open a round, in place of any other.
   *
   * @param change Filters that change with it.
   */
  const startRound = (change: Partial<PracticeOptions> = {}) => {
    setContinued(null);
    setOptions((current) => ({ ...current, questionIds: null, ...change }));
    setRound((current) => nextRoundId(current));
  };

  // Developer note: the link is used once and then removed from the URL, so a reload or a
  // return after "stop" does not start another session. An id that is not one of this course's
  // lectures (deleted, or from another course) falls back to the setup instead of a 422.
  useEffect(() => {
    if (linked === null || !lectures.data) return;
    if (lectures.data.some((lecture) => lecture.id === linked)) {
      setContinued(null);
      setOptions((current) => ({ ...current, lectureId: linked, questionIds: null }));
      setBrowsing(true);
      setRound((current) => nextRoundId(current));
    }
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete(SEARCH_PARAMS.lecture);
        return next;
      },
      { replace: true },
    );
  }, [linked, lectures.data, setParams]);

  return {
    lectures,
    options,
    setOptions,
    browsing,
    setBrowsing,
    round,
    roundId,
    session,
    continued,
    /** The round to offer; a lecture in the URL opens its own round instead. */
    unfinished: linked === null ? unfinished : { ...unfinished, open: null },
    /** Whether the open round has no questions, so a generation may take its place. */
    isEmpty: round !== null && !continued && session.data?.length === 0,
    startRound,
    /** Go on with a round left open earlier. @param open That round. */
    continueRound: (open: OpenRound) => {
      setContinued(open);
      setRound((current) => nextRoundId(current));
    },
    /** Exit the open round back to the setup screen. */
    exitRound: () => {
      setContinued(null);
      setOptions((current) => ({ ...current, questionIds: null }));
      setRound(null);
      unfinished.refresh();
    },
  };
}
