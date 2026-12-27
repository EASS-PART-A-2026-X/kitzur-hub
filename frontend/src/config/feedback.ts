/**
 * Constants of the messages shown after an action: error toasts and interrupted saves.
 */

/** Every error toast shares this id, so a new error replaces the old one instead of piling up. */
export const ERROR_TOAST_ID = "error";

/** Key under which a form keeps "the answer to the last save was lost" next to its field errors. */
export const FORM_OUTCOME_KEY = "formOutcomeUnknown";

/** Steps of checking whether an interrupted save went through. */
export const SAVED_CHECK = {
  IDLE: "idle",
  CHECKING: "checking",
  FRESH: "fresh",
  OFFLINE: "offline",
} as const;

/** One step of the check. */
export type SavedCheckState = (typeof SAVED_CHECK)[keyof typeof SAVED_CHECK];
