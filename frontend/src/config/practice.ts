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

/** Input types that are not text fields and therefore must not block number shortcuts. */
export const NON_TEXT_INPUT_TYPES = ["radio", "checkbox", "button", "submit", "reset"] as const;

/** DOM attributes marking practice choice groups and option buttons for keyboard flow. */
export const PRACTICE_OPTION_SELECTOR = '[data-practice-option="true"]';
export const CHOICE_PART_ATTR = "data-choice-part-id";
export const OPTION_INDEX_ATTR = "data-option-index";

/** ARIA attribute names and truthy token inspected by keyboard guards. */
export const ARIA_ATTR = {
  PRESSED: "aria-pressed",
  DISABLED: "aria-disabled",
  TRUE: "true",
} as const;

/** Text direction tokens for explicit bidi isolation of graded answers and sequences. */
export const TEXT_DIR = {
  LTR: "ltr",
  RTL: "rtl",
} as const;

/** Separator between the student's answer and the revealed key after grading. */
export const ANSWER_PAIR_SEPARATOR = " · ";
