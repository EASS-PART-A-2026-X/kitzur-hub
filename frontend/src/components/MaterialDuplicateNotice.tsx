/**
 * What an upload row says when the course already holds the file, with a way to apply the new choice.
 */
import { UnstyledButton } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { MATERIAL_KIND } from "../api/generated";
import type { Material, MaterialKind, MaterialUpdate } from "../api/types";
import type { ExamDate } from "./ExamDateFields";

interface MaterialDuplicateNoticeProps {
  /** The stored copy, as it is now. */
  existing: Material;
  /** What the student chose for the refused upload. */
  wanted: { kind: MaterialKind } & ExamDate;
  /** Apply the choice to the stored copy. */
  onChange: (changes: MaterialUpdate) => void;
}

/**
 * Name the stored copy and its kind, and offer to change it when the student chose otherwise.
 *
 * @param props The stored copy, the refused choice and the change handler.
 * @returns The message with its button.
 */
export function MaterialDuplicateNotice({
  existing,
  wanted: { kind, examYear, examTerm },
  onChange,
}: MaterialDuplicateNoticeProps) {
  const { t } = useTranslation();
  const newKind = kind !== existing.kind;
  // Only parts the student filled in: a blank field is no wish to erase the stored one.
  const date: MaterialUpdate =
    kind === MATERIAL_KIND.PAST_EXAM
      ? {
          ...(examYear !== null && { exam_year: examYear }),
          ...(examTerm !== null && { exam_term: examTerm }),
        }
      : {};
  const newDate =
    (examYear !== null && examYear !== existing.exam_year) ||
    (examTerm !== null && examTerm !== existing.exam_term);
  return (
    <>
      {t("materials.duplicate", {
        name: existing.filename,
        kind: t(`materials.kinds.${existing.kind}`),
      })}{" "}
      {(newKind || newDate) && (
        <UnstyledButton className="kh-text-action" onClick={() => onChange({ kind, ...date })}>
          {newKind
            ? t("materials.duplicateChangeKind", { kind: t(`materials.kinds.${kind}`) })
            : t("materials.duplicateChangeDate")}
        </UnstyledButton>
      )}
    </>
  );
}
