/**
 * Shared guard for forms: untouched or saved ones close at once; filled ones ask first, also
 * before a page change, browser Back or a reload would drop them.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { NavigationType } from "react-router";
import { useLeaveGuardRegistry } from "./useLeaveGuard";

/** The browser event that can hold back a reload or a closed tab. */
const BEFORE_UNLOAD = "beforeunload";

/**
 * Make the browser show its own "leave site?" question.
 *
 * @param event The unload event.
 */
function holdUnload(event: BeforeUnloadEvent): void {
  event.preventDefault();
}

/** What waits for the answer to the discard question. */
interface PendingLeave {
  /** Runs once the form has closed. */
  leave: () => void;
  /** Runs when the user keeps editing. */
  stay?: () => void;
}

/** Controls returned by `useUnsavedChanges`. */
interface UnsavedChangesGuard {
  /** Whether the discard confirmation dialog should be shown. */
  confirmOpen: boolean;
  /** Attempt to close: closes immediately if clean, otherwise asks to discard. */
  requestClose: () => void;
  /** Close as `requestClose` does, then run `leave` (such as opening another page). */
  requestLeave: (leave: () => void) => void;
  /** Close immediately without prompting (use after a successful save). */
  closeClean: () => void;
  /** Keep editing and hide the discard dialog. */
  cancelDiscard: () => void;
  /** Confirm discarding changes and close the form dialog. */
  confirmDiscard: () => void;
}

/**
 * Guard a form against accidental discard on Esc, outside click, X, Cancel or leaving the page.
 *
 * Developer note: during a save, Back is refused like Escape is, but other navigations pass: they
 * are the save's own, such as opening the course that was just created.
 *
 * @param dirty Whether the form currently holds unsaved input.
 * @param onClose The parent callback that closes the form modal.
 * @param opened Whether the form is currently on screen.
 * @param saving Whether the form is being saved.
 * @returns Handlers for the form and its shared discard dialog.
 */
export function useUnsavedChanges(
  dirty: boolean,
  onClose: () => void,
  opened: boolean,
  saving = false,
): UnsavedChangesGuard {
  const [confirmOpen, setConfirmOpen] = useState(false);

  const askTimer = useRef<number | undefined>(undefined);
  const pending = useRef<PendingLeave | null>(null);
  const registry = useLeaveGuardRegistry();
  /** Drops the page guard at once, so the navigation that follows a discard is not held again. */
  const release = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (!opened) setConfirmOpen(false);
    return () => window.clearTimeout(askTimer.current);
  }, [opened]);

  /** Open the discard question, remembering what waits for its answer. */
  const question = useCallback((next: PendingLeave | null) => {
    pending.current = next;
    // Both dialogs listen for Escape on the window. Opened inside the same key press, the discard
    // dialog would hear that Escape too and close at once, so it opens after the event is over.
    window.clearTimeout(askTimer.current);
    askTimer.current = window.setTimeout(() => setConfirmOpen(true), 0);
  }, []);

  useEffect(() => {
    if (!opened || !dirty) return;
    const remove = registry.add({
      blocks: (action) => !saving || action === NavigationType.Pop,
      ask: (leave, stay) => (saving ? stay() : question({ leave, stay })),
    });
    release.current = remove;
    window.addEventListener(BEFORE_UNLOAD, holdUnload);
    return () => {
      remove();
      window.removeEventListener(BEFORE_UNLOAD, holdUnload);
    };
  }, [opened, dirty, saving, registry, question]);

  /** Close now when clean, else ask first; `leave` runs only if the form really closes. */
  const ask = useCallback(
    (leave: (() => void) | null) => {
      if (!dirty) {
        setConfirmOpen(false);
        onClose();
        leave?.();
        return;
      }
      question(leave && { leave });
    },
    [dirty, onClose, question],
  );

  const requestClose = useCallback(() => ask(null), [ask]);

  /** Hide the discard dialog, also one that is about to open. */
  const dropQuestion = useCallback(() => {
    window.clearTimeout(askTimer.current);
    setConfirmOpen(false);
  }, []);

  const closeClean = useCallback(() => {
    dropQuestion();
    pending.current = null;
    release.current();
    onClose();
  }, [dropQuestion, onClose]);

  const cancelDiscard = useCallback(() => {
    dropQuestion();
    pending.current?.stay?.();
    pending.current = null;
  }, [dropQuestion]);

  const confirmDiscard = useCallback(() => {
    dropQuestion();
    release.current();
    onClose();
    pending.current?.leave();
    pending.current = null;
  }, [dropQuestion, onClose]);

  return {
    confirmOpen: opened && confirmOpen,
    requestClose,
    requestLeave: ask,
    closeClean,
    cancelDiscard,
    confirmDiscard,
  };
}
