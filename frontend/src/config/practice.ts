/**
 * Constants for the practice session flow: keyboard shortcuts, option states and DOM selectors.
 */

/** Option number keys mapped in order to option indices 0..3. */
export const OPTION_KEYS = ["1", "2", "3", "4"] as const;

/** Visual states of a flashcard option tile, mirrored in `practice-flashcard.css`. */
export const FLASHCARD_OPTION_STATE = {
  IDLE: "idle",
  PICKED: "picked",
  CORRECT: "correct",
  WRONG: "wrong",
} as const;

/** Selector matching any open modal or dialog that must absorb keyboard shortcuts. */
export const OPEN_DIALOG_SELECTOR = '[role="dialog"], [aria-modal="true"], dialog[open]';

/** Selector matching focused controls that already handle Enter on their own. */
export const ENTER_OWNER_SELECTOR =
  'button, a[href], summary, [role="button"], [role="link"], [role="menuitem"], [role="tab"]';

/** Selector matching contenteditable regions where typing must not trigger shortcuts. */
export const CONTENT_EDITABLE_SELECTOR = '[contenteditable="true"]';

/** Text direction tokens for explicit bidi isolation of graded answers and sequences. */
export const TEXT_DIR = {
  LTR: "ltr",
  RTL: "rtl",
} as const;

/** Separator between the student's answer and the revealed key after grading. */
export const ANSWER_PAIR_SEPARATOR = " · ";
