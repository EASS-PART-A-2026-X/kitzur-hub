/**
 * Keyboard shortcuts for an active practice session: a number picks an option, Enter checks then
 * continues. In an answer box, Enter first goes through the parts that are still blank.
 */
import { useEffect } from "react";
import { KEY } from "../config/constants";
import {
  ARIA_ATTR,
  CHOICE_PART_SELECTOR,
  CONTENT_EDITABLE_SELECTOR,
  ENTER_OWNER_SELECTOR,
  NON_TEXT_INPUT_TYPES,
  OPEN_OVERLAY_SELECTOR,
  OPTION_KEY,
  PRACTICE_ANSWER_SELECTOR,
  PRACTICE_OPTION_SELECTOR,
} from "../config/practice";

/** Callbacks and current availability for practice keyboard shortcuts. */
interface PracticeKeyHandlers {
  /** False on empty or end screens, where shortcuts do nothing. */
  active: boolean;
  /** True while options can still be picked (not sending and not graded). */
  canPick: boolean;
  /** Pick an option by 0-based index for the focused/active choice part; returns true if handled. */
  onPick: (index: number, activeElement: Element | null) => boolean;
  /** Primary bar action (check, save rubric, or next) when enabled, or null. */
  onEnter: (() => void) | null;
  /** Whether the question still needs answers, so Enter in an answer box must not check it yet. */
  needsAnswers: boolean;
}

/** An answer box or a group of options, in the order the question shows them. */
const ANSWER_PLACE_SELECTOR = `${PRACTICE_ANSWER_SELECTOR}, ${CHOICE_PART_SELECTOR}`;

/**
 * Whether an HTML input type is non-textual (such as radio or checkbox).
 *
 * @param type The `HTMLInputElement.type` value.
 * @returns True when the input is not a text-entry control.
 */
function isNonTextInputType(type: string): boolean {
  for (const allowed of NON_TEXT_INPUT_TYPES) {
    if (allowed === type) return true;
  }
  return false;
}

/**
 * Whether an event target is a text-entry field that must keep all keystrokes.
 * Radios and checkboxes do not block number keys.
 *
 * @param target The event target.
 * @returns True for text-like inputs, textareas, selects and contenteditable regions.
 */
function isTextEntryTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
    return true;
  }
  if (target instanceof HTMLInputElement) {
    return !isNonTextInputType(target.type);
  }
  return (
    (target instanceof HTMLElement && target.isContentEditable) ||
    target.closest(CONTENT_EDITABLE_SELECTOR) !== null
  );
}

/**
 * Whether a key press is Enter in a single-line answer box, which checks the question.
 *
 * @param event The key press.
 * @returns True when the session handles it although the box is a text field.
 */
function isAnswerEnter(event: KeyboardEvent): boolean {
  return (
    event.key === KEY.ENTER &&
    event.target instanceof Element &&
    event.target.matches(PRACTICE_ANSWER_SELECTOR)
  );
}

/**
 * Whether an element is an already-picked practice answer option.
 *
 * @param element The candidate element.
 * @returns True when the option is selected, so Enter should run Check instead of re-picking it.
 */
function isPickedOption(element: Element): boolean {
  const option = element.closest(PRACTICE_OPTION_SELECTOR);
  if (!option) return false;
  if (option instanceof HTMLInputElement) return option.checked;
  return option.getAttribute(ARIA_ATTR.PRESSED) === ARIA_ATTR.TRUE;
}

/**
 * Where a blank part takes its answer.
 *
 * @param place An answer box or a group of options.
 * @returns The empty box or the group's first option, or null when the part is answered.
 */
function blankTarget(place: Element): HTMLElement | null {
  if (place instanceof HTMLInputElement) return place.value.trim() === "" ? place : null;
  const options = Array.from(place.querySelectorAll<HTMLElement>(PRACTICE_OPTION_SELECTOR));
  return options.some(isPickedOption) ? null : (options[0] ?? null);
}

/**
 * Move focus from an answer box to the next blank part, going back to the first after the last.
 *
 * @param box The answer box in use.
 * @returns False when no other part is blank.
 */
function focusNextBlank(box: Element): boolean {
  const places = Array.from(document.querySelectorAll(ANSWER_PLACE_SELECTOR));
  const at = places.indexOf(box);
  for (const place of [...places.slice(at + 1), ...places.slice(0, at)]) {
    const target = blankTarget(place);
    if (target) {
      target.focus();
      return true;
    }
  }
  return false;
}

/**
 * Whether an element is an enabled interactive control that should handle Enter itself.
 * Disabled controls and already-picked answer options yield Enter to the session bar.
 *
 * @param element The candidate element.
 * @returns True when the element owns Enter.
 */
function isEnterOwner(element: Element | null): boolean {
  if (!element) return false;
  const owner = element.closest(ENTER_OWNER_SELECTOR);
  if (!owner) return false;
  if (owner instanceof HTMLButtonElement && owner.disabled) return false;
  if (owner.getAttribute(ARIA_ATTR.DISABLED) === ARIA_ATTR.TRUE) return false;
  return !isPickedOption(owner);
}

/**
 * Map a pressed key to its 0-based option index, or -1 if it is not a number key.
 *
 * @param key The `KeyboardEvent.key` string.
 * @returns The index, which may be past the question's last option, or -1.
 */
function optionIndexForKey(key: string): number {
  return OPTION_KEY.test(key) ? Number(key) - 1 : -1;
}

/**
 * Bind window keydown shortcuts for practice questions, supporting mixed mouse and keyboard flow
 * while respecting text inputs, dialogs, menus, modifiers, and focused buttons or links.
 *
 * @param handlers Current question state and action handlers.
 */
export function usePracticeKeys({
  active,
  canPick,
  onPick,
  onEnter,
  needsAnswers,
}: PracticeKeyHandlers): void {
  useEffect(() => {
    if (!active) return;

    /**
     * Handle one key press while a practice card is open.
     *
     * @param event Window keyboard event.
     */
    const onKeyDown = (event: KeyboardEvent) => {
      // A held key repeats: without this, Enter would run through check, save and next.
      if (event.defaultPrevented || event.isComposing || event.repeat) return;
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      if (isTextEntryTarget(event.target) && !isAnswerEnter(event)) return;
      if (document.querySelector(OPEN_OVERLAY_SELECTOR) !== null) return;

      const optionIndex = optionIndexForKey(event.key);
      if (optionIndex >= 0) {
        if (canPick && onPick(optionIndex, document.activeElement)) {
          event.preventDefault();
        }
        return;
      }

      if (event.key !== KEY.ENTER) return;
      const targetEl = event.target instanceof Element ? event.target : null;
      if (needsAnswers && targetEl && isAnswerEnter(event) && focusNextBlank(targetEl)) {
        event.preventDefault();
        return;
      }
      if (!onEnter) return;
      if (isEnterOwner(targetEl) || isEnterOwner(document.activeElement)) return;
      event.preventDefault();
      onEnter();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, canPick, onPick, onEnter, needsAnswers]);
}
