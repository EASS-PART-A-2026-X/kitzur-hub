/**
 * Re-seeding a dialog's form each time the dialog opens.
 */
import type { UseFormReturnType } from "@mantine/form";
import { useEffect, useRef } from "react";

/**
 * Fill the form with the given values whenever its dialog opens, so it shows the latest saved
 * ones and no leftover input or errors.
 *
 * Developer note: the effect runs after every render and acts only when `opened` turns true. A
 * refetch that changes `values` under an open dialog must not wipe what the user is typing.
 *
 * @param form The dialog's form.
 * @param values Values to start from.
 * @param opened Whether the dialog is open.
 */
export function useResetOnOpen<Values extends object>(
  form: UseFormReturnType<Values>,
  values: Values,
  opened: boolean,
): void {
  const wasOpened = useRef(false);
  useEffect(() => {
    if (opened && !wasOpened.current) {
      form.setInitialValues(values);
      form.setValues(values);
      form.resetDirty(values);
      form.clearErrors();
    }
    wasOpened.current = opened;
  });
}
