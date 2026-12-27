/**
 * The body of a success toast that can be undone.
 */
import { Group, UnstyledButton } from "@mantine/core";
import { useTranslation } from "react-i18next";

interface UndoMessageProps {
  /** Already translated text. */
  message: string;
  onUndo: () => void;
}

/**
 * Show what happened next to a button that reverts it.
 *
 * @param props The message and the undo handler.
 * @returns The toast content.
 */
export function UndoMessage({ message, onUndo }: UndoMessageProps) {
  const { t } = useTranslation();
  return (
    <Group gap="md">
      <span>{message}</span>
      <UnstyledButton className="kh-text-action" onClick={onUndo}>
        {t("common.undo")}
      </UnstyledButton>
    </Group>
  );
}
