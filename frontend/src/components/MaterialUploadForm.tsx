/**
 * The materials upload as a growing form: drop files, say what they are, date a past exam, upload.
 */
import { Button, Group, Stack, Text, UnstyledButton } from "@mantine/core";
import { type MouseEvent, useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { MATERIAL_KIND, MaterialKindValues } from "../api/generated";
import { MATERIAL_EXTENSIONS } from "../config/constants";
import { type MaterialUpload, useHeldFiles } from "../hooks/useHeldFiles";
import { useUnsavedChanges } from "../hooks/useUnsavedChanges";
import { revealOnMount } from "../lib/motion";
import { isExamYearValid } from "../lib/numbers";
import { ConfirmDialog } from "./ConfirmDialog";
import { ExamDateFields } from "./ExamDateFields";
import { FileDropZone } from "./FileDropZone";
import { HeldFileRow } from "./HeldFileRow";

interface MaterialUploadFormProps {
  /** Receives every held file with the kind and date chosen at the moment of the click. */
  onUpload: (uploads: MaterialUpload[]) => void;
  /** Files the drop zone refused for their size. */
  onTooLarge: (names: string[]) => void;
  /** Files the drop zone refused for an unsupported extension. */
  onUnsupported: (names: string[]) => void;
}

/**
 * Hold dropped files, ask what each is (and a past exam's date), and send them only on "upload".
 *
 * Developer note: nothing is sent on drop or on the kind choice; the owner wants one explicit
 * final click, after which the form resets so the next batch starts from the drop zone again.
 * Leaving the page with files still waiting asks first, since they cannot be restored.
 * The big kind buttons set every file at once; with several files each row has its own kind too.
 *
 * @param props The upload and size rejection handlers.
 * @returns The stepped form.
 */
export function MaterialUploadForm({
  onUpload,
  onTooLarge,
  onUnsupported,
}: MaterialUploadFormProps) {
  const { t } = useTranslation();
  const { held, add, setKind, setDate, remove, clear, take } = useHeldFiles();
  const root = useRef<HTMLDivElement>(null);
  const kindQuestionId = useId();
  const dateQuestionId = useId();
  const count = held.length;
  const several = count > 1;
  const leaving = useUnsavedChanges(count > 0, clear, count > 0);
  const missing = held.filter(({ kind }) => kind === null).length;
  const [first] = held;
  const single = several ? undefined : first;

  /** Send the files, unless a year is out of range: its field already says so. */
  const upload = () => {
    if (held.every(({ date }) => isExamYearValid(date.examYear))) onUpload(take());
  };

  /** Remove a file, first moving focus to a neighbour's button, or to the drop zone's. */
  const removeRow = (event: MouseEvent<HTMLButtonElement>, key: number) => {
    const row = event.currentTarget.closest("li");
    const neighbour = row?.nextElementSibling ?? row?.previousElementSibling;
    (neighbour ?? root.current)?.querySelector("button")?.focus();
    remove(key);
  };

  return (
    <Stack gap="lg" ref={root}>
      <FileDropZone
        large
        title={t("materials.dropTitle")}
        hint={t("materials.dropHint", {
          formats: MATERIAL_EXTENSIONS.map((ext) => ext.replace(/^\./, "").toUpperCase()).join(
            ", ",
          ),
        })}
        extensions={MATERIAL_EXTENSIONS}
        onFiles={add}
        onTooLarge={onTooLarge}
        onUnsupported={onUnsupported}
      />

      {count > 0 && (
        <section className="kh-builder-step" ref={revealOnMount}>
          <Group gap="lg">
            <Text fw={600}>{t("materials.heldFiles", { count })}</Text>
            <UnstyledButton className="kh-text-action" onClick={clear}>
              {t("upload.clear")}
            </UnstyledButton>
          </Group>
          <Text size="sm" className="kh-muted">
            {t("materials.notUploaded", { count })}
          </Text>
          <ul className="kh-held-files" aria-label={t("materials.heldFilesLabel")}>
            {held.map((item) => (
              <HeldFileRow
                key={item.key}
                item={item}
                ownFields={several}
                onKindChange={(kind) => setKind(kind, item.key)}
                onDateChange={(date) => setDate(date, item.key)}
                onRemove={(event) => removeRow(event, item.key)}
              />
            ))}
          </ul>
          <Text id={kindQuestionId} fw={600} className="kh-builder-question">
            {t("materials.stepKind", { count })}
          </Text>
          {several && (
            <Text size="sm" className="kh-muted">
              {t("materials.stepKindHint")}
            </Text>
          )}
          <fieldset
            className="kh-builder-counts kh-plain-fieldset"
            aria-labelledby={kindQuestionId}
          >
            {MaterialKindValues.map((value) => (
              <button
                key={value}
                type="button"
                className="kh-builder-count"
                aria-pressed={held.every(({ kind }) => kind === value)}
                onClick={() => setKind(value)}
              >
                {t(`materials.kinds.${value}`)}
              </button>
            ))}
          </fieldset>
        </section>
      )}

      {single?.kind === MATERIAL_KIND.PAST_EXAM && (
        <section className="kh-builder-step" ref={revealOnMount}>
          <Text id={dateQuestionId} fw={600} className="kh-builder-question">
            {t("materials.stepDate")}
          </Text>
          <fieldset className="kh-plain-fieldset" aria-labelledby={dateQuestionId}>
            <ExamDateFields value={single.date} onChange={(date) => setDate(date, single.key)} />
          </fieldset>
        </section>
      )}

      {missing > 0 && missing < count && (
        <Text size="sm" className="kh-muted">
          {t("materials.kindMissing", { count: missing })}
        </Text>
      )}
      {count > 0 && missing === 0 && (
        <section className="kh-builder-step" ref={revealOnMount}>
          <Button size="lg" className="kh-self-start" onClick={upload}>
            {t("materials.upload")}
          </Button>
        </section>
      )}
      <ConfirmDialog
        opened={leaving.confirmOpen}
        title={t("materials.leave.title")}
        message={t("materials.leave.message")}
        cancelLabel={t("materials.leave.stay")}
        confirmLabel={t("materials.leave.leave")}
        onConfirm={leaving.confirmDiscard}
        onClose={leaving.cancelDiscard}
      />
    </Stack>
  );
}
