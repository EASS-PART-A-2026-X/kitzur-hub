/**
 * Confirmation dialog for destructive actions.
 */
import { Button, Group, Modal, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { dirOf } from "../lib/text";

interface ConfirmDialogProps {
  opened: boolean;
  title: string;
  message: string;
  /** Shows a spinner on the confirm button while the action runs. */
  loading?: boolean;
  /** The cancel button's text; "cancel" when not given. */
  cancelLabel?: string;
  /** The confirm button's text; "delete" when not given. */
  confirmLabel?: string;
  onConfirm: () => void;
  onClose: () => void;
}

/**
 * Ask before deleting. Confirm is outlined with error-coloured text (a filled red button fails
 * contrast and red is reserved for errors) and is not the default focus.
 *
 * @param props Dialog state, text and handlers.
 * @returns The modal.
 */
export function ConfirmDialog({
  opened,
  title,
  message,
  loading = false,
  cancelLabel,
  confirmLabel,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const { t } = useTranslation();
  return (
    <Modal opened={opened} onClose={onClose} title={title} centered>
      <Text dir={dirOf(message)}>{message}</Text>
      <Group justify="flex-end" mt="lg">
        <Button variant="default" onClick={onClose} data-autofocus>
          {cancelLabel ?? t("common.cancel")}
        </Button>
        <Button
          variant="default"
          className="kh-danger-action"
          loading={loading}
          onClick={onConfirm}
        >
          {confirmLabel ?? t("common.delete")}
        </Button>
      </Group>
    </Modal>
  );
}
