/**
 * What an exam hint may claim, by who said its words, and the categories hints are filtered by.
 */
import { RADAR_SIGNAL_KIND, SPEAKER_ROLE } from "../api/generated";
import type { RadarHit, SpeakerRole } from "../api/types";

/** What a hint is called: the model's signal, or "asked in class" for a student's words. */
export const HINT_CATEGORY = { ...RADAR_SIGNAL_KIND, ASKED_IN_CLASS: "asked_in_class" } as const;

export type HintCategory = (typeof HINT_CATEGORY)[keyof typeof HINT_CATEGORY];

/** The parts of a hint that decide its category. */
export interface HintSource {
  signal_kind: RadarHit["signal_kind"];
  /** Who said the quoted words. */
  speaker: SpeakerRole;
}

/** A category with how many hints fall under it. */
export interface HintCategoryCount {
  category: HintCategory;
  count: number;
}

/**
 * Whether a hint quotes a student. Its written reason credits the lecturer, so it is not shown; a
 * voice the transcript does not name proves nothing either way and keeps the hint as it is.
 *
 * @param speaker Who said the quote.
 * @returns True for a student's words.
 */
export function isAskedInClass(speaker: SpeakerRole): boolean {
  return speaker === SPEAKER_ROLE.STUDENT;
}

/**
 * The one category of a hint, shared by its label and the filters so they never disagree. A
 * student's words are "asked in class" whatever signal the model picked.
 *
 * @param hint The hint's signal and speaker.
 * @returns The category.
 */
export function hintCategory({ signal_kind, speaker }: HintSource): HintCategory {
  return isAskedInClass(speaker) ? HINT_CATEGORY.ASKED_IN_CLASS : signal_kind;
}

/**
 * Whether a hint is a stated "this will be on the exam", the only kind that earns the accent.
 *
 * @param hint The hint's signal and speaker.
 * @returns True for an explicit exam mention that is not a student's.
 */
export function isExplicitExam(hint: HintSource): boolean {
  return hintCategory(hint) === HINT_CATEGORY.EXPLICIT_EXAM;
}

/**
 * The categories present in a list of hints, strongest claim first.
 *
 * @param hints The hints.
 * @returns Each present category with its count.
 */
export function countHintCategories(hints: readonly HintSource[]): HintCategoryCount[] {
  return Object.values(HINT_CATEGORY)
    .map((category) => ({
      category,
      count: hints.filter((hint) => hintCategory(hint) === category).length,
    }))
    .filter(({ count }) => count > 0);
}

/**
 * The hints in any of the chosen categories, or all of them when none is chosen.
 *
 * @param hints The hints.
 * @param chosen The chosen categories.
 * @returns The hints to show, in their order.
 */
export function hintsOfCategories<T extends HintSource>(
  hints: readonly T[],
  chosen: readonly HintCategory[],
): readonly T[] {
  if (chosen.length === 0) return hints;
  return hints.filter((hint) => chosen.includes(hintCategory(hint)));
}
