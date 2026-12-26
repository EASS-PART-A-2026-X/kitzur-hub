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

  useEffect(() => {
    if (!opened) setConfirmOpen(false);
    return () => window.clearTimeout(askTimer.current);
  }, [opened]);

  const requestClose = useCallback(() => {
    if (!dirty) {
      setConfirmOpen(false);
      onClose();
      return;
    }
    // Both dialogs listen for Escape on the window. Opened inside the same key press, the discard
    // dialog would hear that Escape too and close at once, so it opens after the event is over.
    window.clearTimeout(askTimer.current);
    askTimer.current = window.setTimeout(() => setConfirmOpen(true), 0);
  }, [dirty, onClose]);

  const closeClean = useCallback(() => {
    setConfirmOpen(false);
    onClose();
  }, [onClose]);

  const cancelDiscard = useCallback(() => {
    setConfirmOpen(false);
  }, []);

  const confirmDiscard = useCallback(() => {
    setConfirmOpen(false);
    onClose();
  }, [onClose]);

  return {
    confirmOpen: opened && confirmOpen,
    requestClose,
    closeClean,
    cancelDiscard,
    confirmDiscard,
  };
}
