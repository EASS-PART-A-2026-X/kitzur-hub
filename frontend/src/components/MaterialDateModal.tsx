/**
 * Dialog that edits a past exam's year and term.
 */
import { Button, Group, Modal } from "@mantine/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Material } from "../api/types";
import { ExamDateFields } from "./ExamDateFields";

interface MaterialDateModalProps {
  /** The past exam being edited, or null when the dialog is closed. */
  material: Material | null;
  saving: boolean;
  onSave: (changes: { exam_year: number | null; exam_term: Material["exam_term"] }) => void;
  onClose: () => void;
}

/**
 * Edit a past exam's date. Remounted per material (by key), so it starts from its values.
 *
 * @param props The material, save state and handlers.
 * @returns The modal.
 */
export function MaterialDateModal({ material, saving, onSave, onClose }: MaterialDateModalProps) {
  const { t } = useTranslation();
  const [date, setDate] = useState({
    examYear: material?.exam_year ?? null,
    examTerm: material?.exam_term ?? null,
  });
  return (
    <Modal opened={material !== null} onClose={onClose} title={t("exams.editDate")} centered>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSave({ exam_year: date.examYear, exam_term: date.examTerm });
        }}
      >
        <ExamDateFields value={date} onChange={setDate} />
        <Group justify="flex-end" mt="lg">
          <Button variant="default" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" loading={saving}>
            {t("common.save")}
          </Button>
        </Group>
      </form>
    </Modal>
  );
}
