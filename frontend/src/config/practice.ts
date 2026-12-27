/**
 * Constants for the practice session flow: keyboard shortcuts, option states and DOM selectors.
 */

/** Number keys that pick an option by its place; a question has far fewer than nine options. */
export const OPTION_KEY = /^[1-9]$/;

/** How long a new bar button ignores clicks, so a double click never reaches the next step. */
export const BAR_BUTTON_GUARD_MS = 400;

/** Visual states of a flashcard option tile, mirrored in `practice-flashcard.css`. */
export const FLASHCARD_OPTION_STATE = {
  IDLE: "idle",
  PICKED: "picked",
  CORRECT: "correct",
  WRONG: "wrong",
} as const;

/** Selector matching any open dialog or menu that must absorb keyboard shortcuts. */
export const OPEN_OVERLAY_SELECTOR =
  '[role="dialog"], [aria-modal="true"], dialog[open], [role="menu"]';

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
export const CHOICE_PART_SELECTOR = `[${CHOICE_PART_ATTR}]`;
export const OPTION_INDEX_ATTR = "data-option-index";

/** Selector matching single-line answer boxes, where Enter goes to the next blank part or checks. */
export const PRACTICE_ANSWER_SELECTOR = '[data-practice-answer="true"]';

/** Selector matching what a checked answer reveals: the verdict, explanation and lecture moment. */
export const PRACTICE_FEEDBACK_SELECTOR = "[data-practice-feedback]";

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
