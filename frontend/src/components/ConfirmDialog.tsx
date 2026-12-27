/**
 * Confirmation dialog for destructive actions.
 */
import { Button, Group, Modal, Text } from "@mantine/core";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { dirOf } from "../lib/text";

interface ConfirmDialogProps {
  opened: boolean;
  title: string;
  message: string;
  /** Details under the message, such as a list of what is lost. */
  children?: ReactNode;
  /** The action is running: the confirm button spins and the dialog stays open until it ends. */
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
  children,
  loading = false,
  cancelLabel,
  confirmLabel,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const { t } = useTranslation();

  /** Close on request, unless the action is running. */
  const requestClose = () => {
    if (!loading) onClose();
  };

  return (
    <Modal
      opened={opened}
      onClose={requestClose}
      closeButtonProps={{ disabled: loading }}
      title={title}
      centered
    >
      <Text dir={dirOf(message)}>{message}</Text>
      {children}
      <Group justify="flex-end" mt="lg">
        <Button variant="default" disabled={loading} onClick={requestClose} data-autofocus>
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
