/**
 * Shared confirmation dialog asking before discarding an unsaved form.
 */
import { useTranslation } from "react-i18next";
import { ConfirmDialog } from "./ConfirmDialog";

interface DiscardChangesDialogProps {
  opened: boolean;
  onKeepEditing: () => void;
  onDiscard: () => void;
}

/**
 * Ask whether to discard unsaved form edits. Keeps default focus on "keep editing".
 *
 * @param props Dialog visibility and action handlers.
 * @returns The confirmation modal.
 */
export function DiscardChangesDialog({
  opened,
  onKeepEditing,
  onDiscard,
}: DiscardChangesDialogProps) {
  const { t } = useTranslation();
  return (
    <ConfirmDialog
      opened={opened}
      title={t("forms.discard.title")}
      message={t("forms.discard.message")}
      cancelLabel={t("forms.discard.keepEditing")}
      confirmLabel={t("forms.discard.discard")}
      onConfirm={onDiscard}
      onClose={onKeepEditing}
    />
  );
}
