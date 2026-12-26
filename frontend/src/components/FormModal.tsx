/**
 * The shared shell of create and edit dialogs: a form with a footer and an unsaved-changes guard.
 */
import { Button, Group, Modal, Stack } from "@mantine/core";
import type { UseFormReturnType } from "@mantine/form";
import type { FormEvent, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useResetOnOpen } from "../hooks/useResetOnOpen";
import { useUnsavedChanges } from "../hooks/useUnsavedChanges";
import { DiscardChangesDialog } from "./DiscardChangesDialog";

interface FormModalProps<Values extends object> {
  opened: boolean;
  /** Close the dialog. Asked for only when nothing is being saved. */
  onClose: () => void;
  title: string;
  form: UseFormReturnType<Values>;
  /** What the form starts from each time the dialog opens. */
  startValues: Values;
  /** A save is running: the dialog stays open until it ends. */
  saving: boolean;
  submitLabel: string;
  /** Receives the values once every check passed. */
  onSubmit: (values: Values) => void;
  /** The form's fields. */
  children: ReactNode;
}

/**
 * Names of the fields holding input the browser cannot read, such as a date without its time.
 *
 * Developer note: such a field reports an empty value, so only `validity.badInput` tells it apart
 * from a field left blank on purpose.
 *
 * @param element The submitted form element.
 * @returns The `name` of each half-filled input.
 */
function halfFilledFields(element: HTMLFormElement): string[] {
  return Array.from(element.elements)
    .filter((field) => field instanceof HTMLInputElement)
    .filter((field) => field.validity.badInput)
    .map((field) => field.name);
}

/**
 * Render a form dialog. It asks before dropping unsaved input and cannot close during a save.
 *
 * @param props Dialog state, the form with its start values, the save state and the fields.
 * @returns The modal and its discard dialog.
 */
export function FormModal<Values extends object>({
  opened,
  onClose,
  title,
  form,
  startValues,
  saving,
  submitLabel,
  onSubmit,
  children,
}: FormModalProps<Values>) {
  const { t } = useTranslation();
  useResetOnOpen(form, startValues, opened);
  const unsaved = useUnsavedChanges(form.isDirty(), onClose, opened);

  /** Close on request, unless a save is running. */
  const requestClose = () => {
    if (!saving) unsaved.requestClose();
  };

  /** Submit the form, or mark the half-filled fields that would otherwise be saved as empty. */
  const submit = (event: FormEvent<HTMLFormElement>) => {
    const halfFilled = halfFilledFields(event.currentTarget);
    if (halfFilled.length === 0) {
      form.onSubmit(onSubmit)(event);
      return;
    }
    event.preventDefault();
    form.validate();
    const incomplete = t("forms.date.incomplete");
    // Not `setFieldError`: it compares with the errors from before `validate` and can skip the update.
    form.setErrors((errors) => ({
      ...errors,
      ...Object.fromEntries(halfFilled.map((name) => [name, incomplete])),
    }));
  };

  return (
    <>
      <Modal
        opened={opened}
        onClose={requestClose}
        closeOnEscape={!unsaved.confirmOpen}
        closeOnClickOutside={!unsaved.confirmOpen}
        closeButtonProps={{ disabled: saving }}
        title={title}
        centered
      >
        <form onSubmit={submit} noValidate>
          <Stack>
            {children}
            <Group justify="flex-end">
              <Button variant="default" disabled={saving} onClick={requestClose}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" loading={saving}>
                {submitLabel}
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>
      <DiscardChangesDialog
        opened={unsaved.confirmOpen}
        onKeepEditing={unsaved.cancelDiscard}
        onDiscard={unsaved.confirmDiscard}
      />
    </>
  );
}
