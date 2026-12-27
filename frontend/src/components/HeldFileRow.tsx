/**
 * One file waiting for upload: its name, a remove button and, among several files, its own kind.
 */
import { ActionIcon, Select } from "@mantine/core";
import { IconX } from "@tabler/icons-react";
import type { MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { MATERIAL_KIND, MaterialKindValues } from "../api/generated";
import type { MaterialKind } from "../api/types";
import { ICON_SIZE } from "../config/constants";
import type { HeldFile } from "../hooks/useHeldFiles";
import { isMaterialKind } from "../lib/guards";
import { dirOf } from "../lib/text";
import { type ExamDate, ExamDateFields } from "./ExamDateFields";

/** Fits the placeholder and the longest kind label. */
const KIND_SELECT_WIDTH = 130;

interface HeldFileRowProps {
  item: HeldFile;
  /** Offer this file's own kind and date; off for a single file, which the form asks about below. */
  ownFields: boolean;
  onKindChange: (kind: MaterialKind) => void;
  onDateChange: (date: ExamDate) => void;
  onRemove: (event: MouseEvent<HTMLButtonElement>) => void;
}

/**
 * Render a waiting file.
 *
 * @param props The file and its handlers.
 * @returns The list item.
 */
export function HeldFileRow({
  item: { file, kind, date },
  ownFields,
  onKindChange,
  onDateChange,
  onRemove,
}: HeldFileRowProps) {
  const { t } = useTranslation();
  return (
    <li>
      <div className="kh-held-name">
        <span dir={dirOf(file.name)}>{file.name}</span>
      </div>
      {ownFields && (
        <Select
          aria-label={t("materials.heldKind", { name: file.name })}
          placeholder={t("materials.heldKindPlaceholder")}
          w={KIND_SELECT_WIDTH}
          value={kind}
          allowDeselect={false}
          data={MaterialKindValues.map((k) => ({ value: k, label: t(`materials.kinds.${k}`) }))}
          onChange={(value) => isMaterialKind(value) && onKindChange(value)}
        />
      )}
      <ActionIcon
        variant="subtle"
        color="dark"
        size="lg"
        aria-label={t("materials.removeHeld", { name: file.name })}
        onClick={onRemove}
      >
        <IconX size={ICON_SIZE.TEXT} aria-hidden />
      </ActionIcon>
      {ownFields && kind === MATERIAL_KIND.PAST_EXAM && (
        <fieldset
          className="kh-plain-fieldset kh-held-date"
          aria-label={t("materials.heldDate", { name: file.name })}
        >
          <ExamDateFields value={date} onChange={onDateChange} />
        </fieldset>
      )}
    </li>
  );
}
