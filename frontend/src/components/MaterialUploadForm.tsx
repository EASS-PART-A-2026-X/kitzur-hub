/**
 * The materials upload as a growing form: drop files, say what they are, date a past exam, upload.
 */
import { Button, Group, Stack, Text } from "@mantine/core";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { MATERIAL_KIND, MaterialKindValues } from "../api/generated";
import type { MaterialKind } from "../api/types";
import { MATERIAL_EXTENSIONS } from "../config/constants";
import { revealOnMount } from "../lib/motion";
import { dirOf } from "../lib/text";
import { type ExamDate, ExamDateFields } from "./ExamDateFields";
import { FileDropZone } from "./FileDropZone";

/** No past exam date chosen. */
const NO_DATE: ExamDate = { examYear: null, examTerm: null };

/** One held file with what it is, bound when the student clicks "upload". */
interface MaterialUpload {
  file: File;
  fields: { kind: MaterialKind } & ExamDate;
}

/** A dropped file waiting for "upload", keyed so two files with one name stay apart. */
interface HeldFile {
  key: number;
  file: File;
}

let nextHeldKey = 0;

interface MaterialUploadFormProps {
  /** Receives every held file with the kind and date chosen at the moment of the click. */
  onUpload: (uploads: MaterialUpload[]) => void;
  /** Files the drop zone refused for their size. */
  onTooLarge: (names: string[]) => void;
  /** Files the drop zone refused for an unsupported extension. */
  onUnsupported: (names: string[]) => void;
}

/**
 * Hold dropped files, ask their kind (and a past exam's date), and send them only on "upload".
 *
 * Developer note: nothing is sent on drop or on the kind choice; the owner wants one explicit
 * final click, after which the form resets so the next batch starts from the drop zone again.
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
  const [held, setHeld] = useState<HeldFile[]>([]);
  const [kind, setKind] = useState<MaterialKind | null>(null);
  const [date, setDate] = useState<ExamDate>(NO_DATE);
  const pastExam = kind === MATERIAL_KIND.PAST_EXAM;
  const kindQuestionId = useId();
  const dateQuestionId = useId();

  /** Pick the kind; switching kinds resets the date, since a syllabus has none. */
  const chooseKind = (value: MaterialKind) => {
    if (value === kind) return;
    setKind(value);
    setDate(NO_DATE);
  };

  /** Empty the form back to its first step. */
  const reset = () => {
    setHeld([]);
    setKind(null);
    setDate(NO_DATE);
  };

  /** Send the held files with the current kind and date, then start over. */
  const upload = (chosen: MaterialKind) => {
    const fields = { kind: chosen, ...(pastExam ? date : NO_DATE) };
    onUpload(held.map(({ file }) => ({ file, fields })));
    reset();
  };

  return (
    <Stack gap="lg">
      <FileDropZone
        large
        title={t("materials.dropTitle")}
        hint={t("materials.dropHint", { formats: MATERIAL_EXTENSIONS.join(" ") })}
        extensions={MATERIAL_EXTENSIONS}
        onFiles={(files) =>
          setHeld((current) => [...current, ...files.map((file) => ({ key: nextHeldKey++, file }))])
        }
        onTooLarge={onTooLarge}
        onUnsupported={onUnsupported}
      />

      {held.length > 0 && (
        <section className="kh-builder-step" ref={revealOnMount}>
          <Group justify="space-between" gap="sm">
            <Text fw={600}>{t("materials.heldFiles", { count: held.length })}</Text>
            <button type="button" className="kh-text-action" onClick={reset}>
              {t("upload.clear")}
            </button>
          </Group>
          <ul className="kh-held-files" aria-label={t("materials.heldFilesLabel")}>
            {held.map(({ key, file }) => (
              <li key={key} dir={dirOf(file.name)}>
                {file.name}
              </li>
            ))}
          </ul>
          <Text id={kindQuestionId} fw={600} className="kh-builder-question">
            {t("materials.stepKind")}
          </Text>
          <fieldset
            className="kh-builder-options kh-plain-fieldset"
            aria-labelledby={kindQuestionId}
          >
            {MaterialKindValues.map((value) => (
              <button
                key={value}
                type="button"
                className="kh-builder-option"
                aria-pressed={kind === value}
                onClick={() => chooseKind(value)}
              >
                {t(`materials.kinds.${value}`)}
              </button>
            ))}
          </fieldset>
        </section>
      )}

      {held.length > 0 && pastExam && (
        <section className="kh-builder-step" ref={revealOnMount}>
          <Text id={dateQuestionId} fw={600} className="kh-builder-question">
            {t("materials.stepDate")}
          </Text>
          <fieldset className="kh-plain-fieldset" aria-labelledby={dateQuestionId}>
            <ExamDateFields value={date} onChange={setDate} />
          </fieldset>
        </section>
      )}

      {held.length > 0 && kind !== null && (
        <section className="kh-builder-step" ref={revealOnMount}>
          <Button size="lg" className="kh-self-start" onClick={() => upload(kind)}>
            {t("materials.upload")}
          </Button>
        </section>
      )}
    </Stack>
  );
}
