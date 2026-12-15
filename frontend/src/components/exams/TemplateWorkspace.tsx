/**
 * A template being reviewed: its status bar, the editor and the dialogs of its actions.
 */
import { Stack } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ExamTemplatePublic, ExamTemplateSpec } from "../../api/types";
import { TEMPLATE_STATUS } from "../../config/exams";
import {
  useConfirmExamTemplate,
  useDeleteExamTemplate,
  useSaveExamTemplate,
} from "../../hooks/useExamTemplate";
import { useNotify } from "../../hooks/useNotify";
import { validateTemplate } from "../../lib/templateValidation";
import { ConfirmDialog } from "../ConfirmDialog";
import { TemplateEditor } from "./TemplateEditor";
import { TemplateStatusBar } from "./TemplateStatusBar";

interface TemplateWorkspaceProps {
  courseId: number;
  /** The saved template, or null for a manual one that was never saved. */
  template: ExamTemplatePublic | null;
  /** Where the draft starts: the saved spec, or a starter template. */
  initial: ExamTemplateSpec;
  pastExamCount: number;
  /** An extraction is running, so another cannot start. */
  extracting: boolean;
  onReextract: () => void;
  /** Leave manual creation without saving. */
  onCancelNew: () => void;
}

/**
 * Hold the draft and run the template's actions. The page remounts this component (by key)
 * whenever the saved template changes, so the draft always starts from the saved version.
 *
 * @param props The course, saved template, starting draft and handlers.
 * @returns The workspace.
 */
export function TemplateWorkspace(props: TemplateWorkspaceProps) {
  const { courseId, template, initial } = props;
  const { t } = useTranslation();
  const notify = useNotify();
  const [draft, setDraft] = useState(initial);
  const [reextracting, reextract] = useDisclosure(false);
  const [deleting, remove] = useDisclosure(false);
  const save = useSaveExamTemplate(courseId);
  const confirm = useConfirmExamTemplate(courseId);
  const destroy = useDeleteExamTemplate(courseId);
  const issues = useMemo(() => validateTemplate(draft), [draft]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const status =
    template === null
      ? TEMPLATE_STATUS.UNSAVED
      : template.confirmed
        ? TEMPLATE_STATUS.CONFIRMED
        : TEMPLATE_STATUS.DRAFT;

  return (
    <Stack gap="lg">
      <TemplateStatusBar
        status={status}
        spec={draft}
        dirty={dirty}
        valid={issues.length === 0}
        busy={save.isPending || confirm.isPending || destroy.isPending}
        canExtract={props.pastExamCount > 0 && !props.extracting}
        onSave={(andConfirm) =>
          save.mutate(
            { spec: draft, confirm: andConfirm },
            {
              onSuccess: () => notify.success(t(andConfirm ? "exams.confirmed" : "exams.saved")),
              onError: notify.error,
            },
          )
        }
        onConfirm={() =>
          confirm.mutate(undefined, {
            onSuccess: () => notify.success(t("exams.confirmed")),
            onError: notify.error,
          })
        }
        onDiscard={() => (template === null ? props.onCancelNew() : setDraft(initial))}
        onReextract={reextract.open}
        onDelete={remove.open}
      />
      <TemplateEditor spec={draft} issues={issues} onChange={setDraft} />
      <ConfirmDialog
        opened={reextracting}
        title={t("exams.reextractTitle")}
        message={t("exams.reextractConfirm")}
        confirmLabel={t("exams.reextractAction")}
        onConfirm={() => {
          reextract.close();
          props.onReextract();
        }}
        onClose={reextract.close}
      />
      <ConfirmDialog
        opened={deleting}
        title={t("exams.deleteTitle")}
        message={t("exams.deleteConfirm")}
        loading={destroy.isPending}
        onConfirm={() =>
          destroy.mutate(undefined, {
            onSuccess: () => notify.success(t("exams.deleted")),
            onError: notify.error,
            onSettled: remove.close,
          })
        }
        onClose={remove.close}
      />
    </Stack>
  );
}
