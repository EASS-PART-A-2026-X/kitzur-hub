/**
 * Keyboard shortcuts for an active practice session: 1-4 pick an option, Enter checks then continues.
 */
import { useEffect } from "react";
import { KEY } from "../config/constants";
import {
  CONTENT_EDITABLE_SELECTOR,
  ENTER_OWNER_SELECTOR,
  OPEN_DIALOG_SELECTOR,
  OPTION_KEYS,
} from "../config/practice";

/** Callbacks and current availability for practice keyboard shortcuts. */
interface PracticeKeyHandlers {
  /** False on empty or end screens, where shortcuts do nothing. */
  active: boolean;
  /** Number of options on the active single-choice question (0 otherwise). */
  optionCount: number;
  /** True while options can still be picked (not sending and not graded). */
  canPick: boolean;
  /** Pick an option by 0-based index. */
  onPick: (index: number) => void;
  /** Primary bar action (check, save rubric, or next) when enabled, or null. */
  onEnter: (() => void) | null;
}

/**
 * Whether an event target is an editable field that should keep all keystrokes.
 *
 * @param target The event target.
 * @returns True for inputs, textareas, selects and contenteditable regions.
 */
function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  ) {
    return true;
  }
  return (
    (target instanceof HTMLElement && target.isContentEditable) ||
    target.closest(CONTENT_EDITABLE_SELECTOR) !== null
  );
}

/**
 * Whether the event target or currently focused element handles Enter on its own.
 *
 * @param target The event target.
 * @returns True when a focused button, link, summary or menu item should own Enter.
 */
function hasInteractiveEnterOwner(target: EventTarget | null): boolean {
  const active = document.activeElement;
  return (
    (target instanceof Element && target.closest(ENTER_OWNER_SELECTOR) !== null) ||
    (active instanceof Element && active.closest(ENTER_OWNER_SELECTOR) !== null)
  );
}

/**
 * Map a pressed key to its 0-based option index (0..3), or -1 if it is not 1-4.
 *
 * @param key The `KeyboardEvent.key` string.
 * @returns Index 0..3, or -1.
 */
function optionIndexForKey(key: string): number {
  for (let index = 0; index < OPTION_KEYS.length; index += 1) {
    if (OPTION_KEYS[index] === key) return index;
  }
  return -1;
}

/**
 * Bind window keydown shortcuts for practice questions, respecting typing, dialogs, modifiers
 * and focused buttons or links.
 *
 * @param handlers Current question state and action handlers.
 */
export function usePracticeKeys({
  active,
  optionCount,
  canPick,
  onPick,
  onEnter,
}: PracticeKeyHandlers): void {
  useEffect(() => {
    if (!active) return;

    /**
     * Handle one key press while a practice card is open.
     *
     * @param event Window keyboard event.
     */
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      if (isEditableTarget(event.target)) return;
      if (document.querySelector(OPEN_DIALOG_SELECTOR) !== null) return;

      const optionIndex = optionIndexForKey(event.key);
      if (optionIndex >= 0) {
        if (canPick && optionIndex < optionCount) {
          event.preventDefault();
          onPick(optionIndex);
        }
        return;
      }

      if (event.key !== KEY.ENTER || !onEnter) return;
      if (hasInteractiveEnterOwner(event.target)) return;
      event.preventDefault();
      onEnter();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, optionCount, canPick, onPick, onEnter]);
}
