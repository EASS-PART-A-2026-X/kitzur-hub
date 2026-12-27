/**
 * Keeps keyboard focus inside a form dialog while its save button is disabled.
 */
import { type RefObject, useEffect, useRef } from "react";

/** The element a dialog's focus trap listens on. */
const DIALOG_SELECTOR = '[role="dialog"]';

/**
 * Hold focus on the dialog during a save, then give it back to the save button.
 *
 * Developer note: the browser drops focus from a button that becomes disabled, and the next Tab
 * then starts behind the dialog. A field the user moved to during the save keeps the focus.
 *
 * @param button The save button.
 * @param saving Whether a save is running.
 */
export function useDialogFocusWhileSaving(
  button: RefObject<HTMLButtonElement | null>,
  saving: boolean,
): void {
  const wasSaving = useRef(false);
  useEffect(() => {
    const dialog = button.current?.closest<HTMLElement>(DIALOG_SELECTOR) ?? null;
    const active = document.activeElement;
    const free = active === null || active === document.body || active === dialog;
    if (saving && !wasSaving.current && (free || active === button.current)) dialog?.focus();
    if (!saving && wasSaving.current && free) button.current?.focus();
    wasSaving.current = saving;
  }, [button, saving]);
}
