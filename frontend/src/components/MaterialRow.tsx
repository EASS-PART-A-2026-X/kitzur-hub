/**
 * One row of the materials list.
 */
import { Button, Select } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { MATERIAL_KIND, MaterialKindValues } from "../api/generated";
import type { Material, MaterialKind } from "../api/types";
import { formatInstantDate } from "../lib/dates";
import { isMaterialKind } from "../lib/guards";
import { dirOf } from "../lib/text";

/** Fits the longest material kind label without truncating it. */
const KIND_SELECT_WIDTH = 130;

/** Separator between a past exam's year and term, as in the term labels. */
const DATE_SEPARATOR = " · ";

interface MaterialRowProps {
  material: Material;
  onKindChange: (kind: MaterialKind) => void;
  onEditDate: () => void;
  onPreview: () => void;
  onDelete: () => void;
}

/**
 * One material: name, size, upload date, a past exam's date and image notice, kind and actions.
 *
 * @param props The material and its handlers.
 * @returns The row.
 */
export function MaterialRow({
  material,
  onKindChange,
  onEditDate,
  onPreview,
  onDelete,
}: MaterialRowProps) {
  const { t, i18n } = useTranslation();
  const pastExam = material.kind === MATERIAL_KIND.PAST_EXAM;
  const examDate = [
    material.exam_year == null ? null : String(material.exam_year),
    material.exam_term == null ? null : t(`exams.terms.${material.exam_term}`),
  ]
    .filter((part) => part !== null)
    .join(DATE_SEPARATOR);
  const images = material.image_count ?? 0;
  return (
    <li>
      <div>
        <div className="kh-row-title" dir={dirOf(material.filename)}>
          {material.filename}
        </div>
        <div className="kh-row-meta">
          {pastExam && examDate && <span className="kh-tag kh-figures">{examDate}</span>}
          <span className="kh-figures">
            {material.page_count
              ? t("materials.pages", { count: material.page_count })
              : t("materials.textFile")}
          </span>
          <span className="kh-figures">{t("materials.chars", { count: material.char_count })}</span>
          <span className="kh-figures">
            {formatInstantDate(material.created_at, i18n.language)}
          </span>
        </div>
        {pastExam && images > 0 && (
          <p className="kh-muted kh-small kh-notice">{t("exams.imageNotice", { count: images })}</p>
        )}
      </div>
      <div className="kh-row-actions">
        <Select
          aria-label={`${t("materials.kind")}: ${material.filename}`}
          w={KIND_SELECT_WIDTH}
          value={material.kind}
          allowDeselect={false}
          data={MaterialKindValues.map((k) => ({ value: k, label: t(`materials.kinds.${k}`) }))}
          onChange={(value) => isMaterialKind(value) && onKindChange(value)}
        />
        {pastExam && (
          <Button
            variant="subtle"
            color="dark"
            aria-label={`${t("exams.editDate")}: ${material.filename}`}
            onClick={onEditDate}
          >
            {t("exams.examTerm")}
          </Button>
        )}
        <Button
          variant="subtle"
          color="dark"
          aria-label={`${t("materials.preview")}: ${material.filename}`}
          onClick={onPreview}
        >
          {t("materials.preview")}
        </Button>
        <Button
          variant="subtle"
          color="dark"
          aria-label={`${t("common.delete")}: ${material.filename}`}
          onClick={onDelete}
        >
          {t("common.delete")}
        </Button>
      </div>
    </li>
  );
}
