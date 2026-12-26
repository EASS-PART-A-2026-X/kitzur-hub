/**
 * Shared guard for form dialogs: untouched or saved forms close at once; filled ones ask first.
 */
import { useCallback, useEffect, useRef, useState } from "react";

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
 * Guard a modal form against accidental discard on Esc, outside click, X or Cancel.
 *
 * @param dirty Whether the form currently holds unsaved input.
 * @param onClose The parent callback that closes the form modal.
 * @param opened Whether the form modal is currently open.
 * @returns Handlers for the modal and its shared discard dialog.
 */
export function useUnsavedChanges(
  dirty: boolean,
  onClose: () => void,
  opened: boolean,
): UnsavedChangesGuard {
  const [confirmOpen, setConfirmOpen] = useState(false);

  const askTimer = useRef<number | undefined>(undefined);
  /** What to do once the form has closed, kept while the question is open. */
  const afterClose = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!opened) setConfirmOpen(false);
    return () => window.clearTimeout(askTimer.current);
  }, [opened]);

  /** Close now when clean, else ask first; `leave` runs only if the form really closes. */
  const ask = useCallback(
    (leave: (() => void) | null) => {
      if (!dirty) {
        setConfirmOpen(false);
        onClose();
        leave?.();
        return;
      }
      afterClose.current = leave;
      // Both dialogs listen for Escape on the window. Opened inside the same key press, the discard
      // dialog would hear that Escape too and close at once, so it opens after the event is over.
      window.clearTimeout(askTimer.current);
      askTimer.current = window.setTimeout(() => setConfirmOpen(true), 0);
    },
    [dirty, onClose],
  );

  const requestClose = useCallback(() => ask(null), [ask]);

  /** Hide the discard dialog, also one that is about to open. */
  const dropQuestion = useCallback(() => {
    window.clearTimeout(askTimer.current);
    setConfirmOpen(false);
  }, []);

  const closeClean = useCallback(() => {
    dropQuestion();
    afterClose.current = null;
    onClose();
  }, [dropQuestion, onClose]);

  const cancelDiscard = useCallback(() => {
    dropQuestion();
    afterClose.current = null;
  }, [dropQuestion]);

  const confirmDiscard = useCallback(() => {
    dropQuestion();
    onClose();
    afterClose.current?.();
    afterClose.current = null;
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
