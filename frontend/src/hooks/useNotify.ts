/**
 * Toast notifications with translated text.
 */
import { randomId } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import { createElement, useCallback, useMemo } from "react";
import { isUnknownOutcome } from "../api/errors";
import { UndoMessage } from "../components/UndoMessage";
import { UnknownOutcomeMessage } from "../components/UnknownOutcomeMessage";
import { TOAST_MS } from "../config/constants";
import { ERROR_TOAST_ID } from "../config/feedback";
import { UNDO_TOAST_MS } from "../config/forms";
import { dirOf } from "../lib/text";
import { useErrorMessage } from "./useErrorMessage";
import { useSavedCheck } from "./useSavedCheck";

/** Functions for showing success and error toasts. */
interface Notify {
  /** Show an already translated success message. */
  success: (message: string) => void;
  /** Show a translated success message with an undo button that runs `undo` at most once. */
  successWithUndo: (message: string, undo: () => void) => void;
  /** Show the translated summary of any error. */
  error: (error: unknown) => void;
  /** Like `error`, headed by the name of the item that failed. */
  errorAbout: (item: string, error: unknown) => void;
}

/**
 * Hook returning toast helpers bound to the current language.
 *
 * @returns success, undoable success and error toast functions.
 */
export function useNotify(): Notify {
  const describeError = useErrorMessage();
  const checkSaved = useSavedCheck();
  const success = useCallback((message: string) => {
    notifications.show({ message, color: "teal", autoClose: TOAST_MS });
  }, []);
  const successWithUndo = useCallback((message: string, undo: () => void) => {
    const id = randomId();
    /** Close the toast first, so the action cannot run twice. */
    const onUndo = () => {
      notifications.hide(id);
      undo();
    };
    notifications.show({
      id,
      message: createElement(UndoMessage, { message, onUndo }),
      color: "teal",
      autoClose: UNDO_TOAST_MS,
    });
  }, []);
  /** Replace the error on screen: `update` acts only on an open toast, `show` only on a new one. */
  const showError = useCallback(
    (err: unknown, item?: string) => {
      const toast = {
        id: ERROR_TOAST_ID,
        title: item && createElement("span", { dir: dirOf(item) }, item),
        message: isUnknownOutcome(err)
          ? createElement(UnknownOutcomeMessage, { key: randomId(), onCheck: checkSaved })
          : describeError(err).summary,
        color: "red",
        autoClose: false,
      };
      notifications.update(toast);
      notifications.show(toast);
    },
    [describeError, checkSaved],
  );
  // One argument only: callers pass it straight to `onError`, which adds the mutation's variables.
  const error = useCallback((err: unknown) => showError(err), [showError]);
  const errorAbout = useCallback((item: string, err: unknown) => showError(err, item), [showError]);
  return useMemo(
    () => ({ success, successWithUndo, error, errorAbout }),
    [success, successWithUndo, error, errorAbout],
  );
}
