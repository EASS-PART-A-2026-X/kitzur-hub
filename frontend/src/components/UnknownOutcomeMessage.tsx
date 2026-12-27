/**
 * The message after a save whose answer was lost, with a button that checks what was saved.
 */
import { Stack, UnstyledButton } from "@mantine/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SAVED_CHECK, type SavedCheckState } from "../config/feedback";
import type { SavedCheck } from "../hooks/useSavedCheck";

interface UnknownOutcomeMessageProps {
  onCheck: SavedCheck;
  /** Shown inside the form that failed: its text is still there, and the page is behind it. */
  inForm?: boolean;
}

/**
 * Explain that the outcome is unknown, then report what the check found.
 *
 * @param props The check and where the message is shown.
 * @returns The message with its button.
 */
export function UnknownOutcomeMessage({ onCheck, inForm = false }: UnknownOutcomeMessageProps) {
  const { t } = useTranslation();
  const [state, setState] = useState<SavedCheckState>(SAVED_CHECK.IDLE);

  /** Reload the page's data and show whether the server answered. */
  const check = async () => {
    setState(SAVED_CHECK.CHECKING);
    setState((await onCheck()) ? SAVED_CHECK.FRESH : SAVED_CHECK.OFFLINE);
  };

  const text = {
    [SAVED_CHECK.IDLE]: t(inForm ? "errors.outcome.inForm" : "errors.unknown_outcome"),
    [SAVED_CHECK.CHECKING]: t("errors.outcome.checking"),
    [SAVED_CHECK.FRESH]: t(inForm ? "errors.outcome.freshInForm" : "errors.outcome.fresh"),
    [SAVED_CHECK.OFFLINE]: t("errors.outcome.offline"),
  }[state];
  return (
    <Stack gap="xs" align="flex-start">
      <span>{text}</span>
      <UnstyledButton
        className="kh-text-action"
        aria-disabled={state === SAVED_CHECK.CHECKING}
        onClick={() => state !== SAVED_CHECK.CHECKING && void check()}
      >
        {t("errors.outcome.check")}
      </UnstyledButton>
    </Stack>
  );
}
