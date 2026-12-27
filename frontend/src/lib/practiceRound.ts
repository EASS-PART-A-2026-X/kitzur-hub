/**
 * An unfinished practice round in localStorage, so a reload or a visit to another page does not
 * lose it. Stored per place that runs rounds: a course's practice page or a lecture's tab.
 *
 * Developer note: the questions themselves are read again from the server when the round is
 * continued, because some may have been deleted. The database gives a deleted question's id to the
 * next one, so the prompt is stored with the id and must still match.
 */
import type { AttemptResult, PracticeQuestion } from "../api/types";
import { STORAGE_KEYS } from "../config/storage";
import { isPartDraft } from "./examDraft";
import { isAnswerType, isRecord } from "./guards";
import type { PartDraft } from "./practice";
import { readJson, removeKey, writeJson } from "./storage";

/** How far a round got. */
export interface RoundProgress {
  /** Index of the question on screen. */
  position: number;
  /** Graded attempts by question id. */
  results: Record<number, AttemptResult>;
  /** What the student entered on the question on screen, by part id. */
  drafts: Record<string, PartDraft>;
}

/** A round as stored: its progress and what identifies its questions, in order. */
interface SavedRound extends RoundProgress {
  questions: Pick<PracticeQuestion, "id" | "prompt">[];
}

/** A stored round matched with the questions that still exist. */
export interface OpenRound extends RoundProgress {
  questions: PracticeQuestion[];
}

export const ROUND_START: RoundProgress = { position: 0, results: {}, drafts: {} };

/** Name of the round on a course's practice page. @param courseId Course id. */
export const courseRoundId = (courseId: number) => `course.${courseId}`;
/** Name of the round on a lecture's practice tab. @param lectureId Lecture id. */
export const lectureRoundId = (lectureId: number) => `lecture.${lectureId}`;

/** The storage key of a round. @param roundId Which round. */
const roundKey = (roundId: string) => `${STORAGE_KEYS.practiceRound}.${roundId}`;

/**
 * Whether a stored value is a graded attempt.
 *
 * @param value A parsed value.
 * @returns True when it has the fields the round's screens read.
 */
function isAttemptResult(value: unknown): value is AttemptResult {
  return (
    isRecord(value) &&
    typeof value.id === "number" &&
    typeof value.question_id === "number" &&
    typeof value.correct === "boolean" &&
    typeof value.earned_points === "number" &&
    typeof value.max_points === "number" &&
    Array.isArray(value.part_results) &&
    value.part_results.every(
      (part) =>
        isRecord(part) &&
        typeof part.part_id === "string" &&
        isAnswerType(part.answer_type) &&
        typeof part.earned === "number" &&
        typeof part.points === "number",
    )
  );
}

/**
 * Whether a stored value identifies a question.
 *
 * @param value A parsed value.
 * @returns True when it has an id and a prompt.
 */
function isQuestionRef(value: unknown): value is SavedRound["questions"][number] {
  return isRecord(value) && Number.isInteger(value.id) && typeof value.prompt === "string";
}

/**
 * Whether the student did anything in a round that is worth keeping.
 *
 * @param progress The round's progress.
 * @returns True after a checked answer or an entered one.
 */
export function hasProgress({ results, drafts }: RoundProgress): boolean {
  return (
    Object.keys(results).length > 0 ||
    Object.values(drafts).some(
      (draft) => draft.chosen !== null || draft.value !== "" || draft.ticked.length > 0,
    )
  );
}

/**
 * Read a stored round.
 *
 * @param roundId Which round.
 * @returns The round, or null when none is stored or the stored value is corrupt.
 */
export function readRound(roundId: string): SavedRound | null {
  const stored = readJson(roundKey(roundId), null);
  if (
    !isRecord(stored) ||
    !Array.isArray(stored.questions) ||
    stored.questions.length === 0 ||
    !stored.questions.every(isQuestionRef) ||
    typeof stored.position !== "number" ||
    !isRecord(stored.results) ||
    !isRecord(stored.drafts)
  ) {
    return null;
  }
  const results = Object.values(stored.results).filter(isAttemptResult);
  return {
    questions: stored.questions,
    position: stored.position,
    results: Object.fromEntries(results.map((result) => [result.question_id, result])),
    drafts: Object.fromEntries(
      Object.entries(stored.drafts).filter((entry): entry is [string, PartDraft] =>
        isPartDraft(entry[1]),
      ),
    ),
  };
}

/**
 * Store a round.
 *
 * @param roundId Which round.
 * @param questions The round's questions, in order.
 * @param progress How far it got.
 */
export function writeRound(
  roundId: string,
  questions: PracticeQuestion[],
  progress: RoundProgress,
): void {
  const saved: SavedRound = {
    ...progress,
    questions: questions.map(({ id, prompt }) => ({ id, prompt })),
  };
  writeJson(roundKey(roundId), saved);
}

/** Forget a round that was finished or given up. @param roundId Which round. */
export function clearRound(roundId: string): void {
  removeKey(roundKey(roundId));
}

/**
 * Match a stored round with the questions the server still has.
 *
 * @param saved The stored round.
 * @param existing What the server returned for its question ids, in any order.
 * @returns The round to continue, or null when no question in it is left to work on.
 */
export function restoreRound(saved: SavedRound, existing: PracticeQuestion[]): OpenRound | null {
  const questions = saved.questions.flatMap(
    (ref) => existing.find(({ id, prompt }) => id === ref.id && prompt === ref.prompt) ?? [],
  );
  const results = Object.fromEntries(
    questions.flatMap(({ id }) => (saved.results[id] ? [[id, saved.results[id]]] : [])),
  );
  const current = questions.findIndex(({ id }) => id === saved.questions[saved.position]?.id);
  if (current >= 0) return { questions, position: current, results, drafts: saved.drafts };
  const position = questions.findIndex(({ id }) => !results[id]);
  return position >= 0 ? { questions, position, results, drafts: {} } : null;
}
