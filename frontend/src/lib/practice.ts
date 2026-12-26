/**
 * Pure practice helpers: the answerable parts of a question, the student's draft per part, the
 * answers sent for grading, the rubric ticks sent after it, how a revealed final key reads, and the
 * round ids.
 */
import { ANSWER_TYPE, FINAL_FORMAT } from "../api/generated";
import type {
  FinalKey,
  Lecture,
  PartAnswer,
  PracticePart,
  PracticeQuestion,
  RubricAnswer,
} from "../api/types";
import { formatDecimal } from "./format";

/** What the student has entered on one part so far. */
export interface PartDraft {
  chosen: number | null;
  value: string;
  /** Rubric items ticked after the result revealed the model solution. */
  ticked: string[];
}

export const EMPTY_DRAFT: PartDraft = { chosen: null, value: "", ticked: [] };

/** What the student filled in the "create new practice" form. */
export interface BuilderForm {
  /** Whether the steps are open instead of behind the "create new" button. */
  expanded: boolean;
  /** The lecture they picked; null keeps the suggested one. */
  lectureId: number | null;
  count: number | null;
}

export const EMPTY_BUILDER_FORM: BuilderForm = { expanded: false, lectureId: null, count: null };

/** Separator between list items and edges when a key is shown. */
const LIST_SEPARATOR = ", ";
/** Joins the two ends of an edge when a key is shown. */
const EDGE_JOIN = "-";
/** Joins a number key and its tolerance when a key is shown. */
const TOLERANCE_JOIN = " ± ";
/** Enough decimals for any typed key, few enough to hide float noise such as 0.1 + 0.2. */
const KEY_DECIMALS = 6;
/** Below this size, fixed decimals would cut a key's digits or show it as 0. */
const SMALL_KEY = 0.001;
/** Digits kept in such a small key. */
const SMALL_KEY_DIGITS = 6;

/**
 * The lectures new practice can be written from, and the one to suggest: the newest added, which
 * is also what the backend takes when no lecture is named.
 *
 * @param lectures The course's lectures.
 * @returns The lectures that have a transcript, and the newest one's id or null.
 */
export function practiceLectures(lectures: Lecture[]): {
  usable: Lecture[];
  newest: number | null;
} {
  const usable = lectures.filter((lecture) => lecture.segment_count > 0);
  return { usable, newest: usable.length ? Math.max(...usable.map(({ id }) => id)) : null };
}

/**
 * The parts a student answers: each part without sub-parts, and every sub-part.
 *
 * @param parts A question's top-level parts.
 * @returns The leaves in reading order.
 */
export function leafParts(parts: PracticePart[]): PracticePart[] {
  return parts.flatMap((part) => (part.sub_parts?.length ? part.sub_parts : [part]));
}

/**
 * Whether a practice question is a single-part multiple-choice flashcard with no stimuli.
 *
 * @param question A practice question.
 * @returns True when the flashcard UI should render it instead of the multi-part exam card.
 */
export function isFlashcardQuestion(question: PracticeQuestion): boolean {
  if (question.parts.length !== 1 || question.stimuli.length > 0) return false;
  const part = question.parts[0];
  return !part.sub_parts?.length && part.answer_type === ANSWER_TYPE.CHOICE;
}

/**
 * Turn one part's draft into the answer the server grades, or null when it is not answered.
 * Rubric parts are never sent here: their ticks follow once the result shows the solution.
 *
 * @param part The leaf part.
 * @param draft What the student entered.
 * @returns The answer, or null.
 */
export function toAnswer(part: PracticePart, draft: PartDraft): PartAnswer | null {
  switch (part.answer_type) {
    case ANSWER_TYPE.CHOICE:
      return draft.chosen === null
        ? null
        : { answer_type: ANSWER_TYPE.CHOICE, part_id: part.id, chosen_index: draft.chosen };
    case ANSWER_TYPE.FINAL:
      return draft.value.trim()
        ? { answer_type: ANSWER_TYPE.FINAL, part_id: part.id, value: draft.value.trim() }
        : null;
    default:
      return null;
  }
}

/**
 * Collect the answers of every leaf part that has one.
 *
 * @param parts A question's top-level parts.
 * @param drafts Drafts by part id.
 * @returns The answers to send.
 */
export function collectAnswers(
  parts: PracticePart[],
  drafts: Record<string, PartDraft>,
): PartAnswer[] {
  return leafParts(parts).flatMap((part) => {
    const answer = toAnswer(part, drafts[part.id] ?? EMPTY_DRAFT);
    return answer ? [answer] : [];
  });
}

/**
 * The leaf parts the student grades themselves with a rubric.
 *
 * @param parts A question's top-level parts.
 * @returns The rubric leaves in reading order.
 */
export function rubricParts(parts: PracticePart[]): PracticePart[] {
  return leafParts(parts).filter((part) => part.answer_type === ANSWER_TYPE.RUBRIC);
}

/**
 * Collect the ticks of every rubric part, an empty list meaning "reached none of the items".
 *
 * @param parts A question's top-level parts.
 * @param drafts Drafts by part id.
 * @returns The ticks to save on the attempt.
 */
export function collectTicks(
  parts: PracticePart[],
  drafts: Record<string, PartDraft>,
): RubricAnswer[] {
  return rubricParts(parts).map((part) => ({
    answer_type: ANSWER_TYPE.RUBRIC,
    part_id: part.id,
    ticked: (drafts[part.id] ?? EMPTY_DRAFT).ticked,
  }));
}

/**
 * Write a number of a revealed key without float noise, keeping the digits of tiny values.
 *
 * @param value The key's value or tolerance.
 * @returns The number as text, such as `0.3` or `1e-7`.
 */
function formatKeyNumber(value: number): string {
  return Math.abs(value) < SMALL_KEY
    ? String(Number(value.toPrecision(SMALL_KEY_DIGITS)))
    : formatDecimal(value, KEY_DECIMALS);
}

/**
 * Write a revealed final key the way a student would type it.
 *
 * @param key The key.
 * @returns Display text, such as `A-B, C-D` or `9 ± 0.5`.
 */
export function formatFinalKey(key: FinalKey): string {
  switch (key.format) {
    case FINAL_FORMAT.NUMBER: {
      const value = formatKeyNumber(key.value);
      return key.tolerance ? `${value}${TOLERANCE_JOIN}${formatKeyNumber(key.tolerance)}` : value;
    }
    case FINAL_FORMAT.SEQUENCE:
      return key.items.join(LIST_SEPARATOR);
    case FINAL_FORMAT.EDGE_LIST:
      return key.edges.map((edge) => edge.join(EDGE_JOIN)).join(LIST_SEPARATOR);
    case FINAL_FORMAT.EXACT_STRING:
      return key.value;
    default:
      return "";
  }
}

/**
 * Produce a strictly increasing round id so rapid restarts or retries always remount the session.
 *
 * @param current Previous round id, or null when no round is open.
 * @returns A fresh positive integer greater than `current`.
 */
export function nextRoundId(current: number | null): number {
  return Math.max(Date.now(), (current ?? 0) + 1);
}
