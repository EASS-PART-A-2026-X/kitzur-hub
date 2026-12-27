/**
 * What went wrong with a save, shown next to what was being saved.
 */
import { isUnknownOutcome } from "../api/errors";
import { useErrorMessage } from "../hooks/useErrorMessage";
import { useSavedCheck } from "../hooks/useSavedCheck";
import { UnknownOutcomeMessage } from "./UnknownOutcomeMessage";

interface SaveErrorMessageProps {
  error: unknown;
}

/**
 * Describe the error, with a check button when the save may have gone through.
 *
 * @param props The error.
 * @returns The message.
 */
export function SaveErrorMessage({ error }: SaveErrorMessageProps) {
  const describeError = useErrorMessage();
  const checkSaved = useSavedCheck();
  if (isUnknownOutcome(error)) return <UnknownOutcomeMessage onCheck={checkSaved} />;
  return describeError(error).summary;
}
