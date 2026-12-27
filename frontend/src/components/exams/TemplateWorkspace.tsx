/**
 * A template being reviewed: its status bar, the editor and the dialogs of its actions.
 */
import { Stack } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ExamTemplatePublic, ExamTemplateSpec } from "../../api/types";
import { TEMPLATE_STATUS } from "../../config/exams";
import {
  useConfirmExamTemplate,
  useDeleteExamTemplate,
  useSaveExamTemplate,
} from "../../hooks/useExamTemplate";
import { useFirstInvalidFocus } from "../../hooks/useFirstInvalidFocus";
import { useNotify } from "../../hooks/useNotify";
import { useTemplateIssues } from "../../hooks/useTemplateIssues";
import { useUnsavedChanges } from "../../hooks/useUnsavedChanges";
import { withFollowingCap } from "../../lib/templatePoints";
import { ConfirmDialog } from "../ConfirmDialog";
import { DiscardChangesDialog } from "../DiscardChangesDialog";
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
  /** Leave manual creation: cancelled, or the template was saved or deleted. */
  onLeaveNew: () => void;
  /** Told whether the draft holds unsaved edits, so closing the editor can ask first. */
  onDirtyChange: (dirty: boolean) => void;
}

/**
 * Hold the draft and run the template's actions. The page remounts this component (by key)
 * whenever the saved template changes, so the draft always starts from the saved version.
 * Discard remounts the editor too, so lists with local row keys (the rules) start over.
 *
 * @param props The course, saved template, starting draft and handlers.
 * @returns The workspace.
 */
export function TemplateWorkspace(props: TemplateWorkspaceProps) {
  const { courseId, template, initial, onDirtyChange } = props;
  const { t } = useTranslation();
  const notify = useNotify();
  const [draft, setDraft] = useState(initial);
  const [resets, setResets] = useState(0);
  const [reextracting, reextract] = useDisclosure(false);
  const [deleting, remove] = useDisclosure(false);
  const save = useSaveExamTemplate(courseId);
  const confirm = useConfirmExamTemplate(courseId);
  const destroy = useDeleteExamTemplate(courseId);
  const issues = useTemplateIssues(draft);
  const editorRef = useRef<HTMLDivElement>(null);
  const focusFirstInvalid = useFirstInvalidFocus(editorRef);
  const initialJson = useMemo(() => JSON.stringify(initial), [initial]);
  const dirty = JSON.stringify(draft) !== initialJson;
  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);
  const leaving = useUnsavedChanges(dirty, props.onLeaveNew, true);
  const status =
    template === null
      ? TEMPLATE_STATUS.UNSAVED
      : template.confirmed
        ? TEMPLATE_STATUS.CONFIRMED
        : TEMPLATE_STATUS.DRAFT;

  /** Save a complete draft; otherwise show what is missing and go to the first missing field. */
  const saveDraft = (andConfirm: boolean) => {
    if (!issues.valid) {
      issues.reveal();
      focusFirstInvalid();
      return;
    }
    save.mutate(
      { spec: draft, confirm: andConfirm },
      {
        onSuccess: () => {
          notify.success(t(andConfirm ? "exams.confirmed" : "exams.saved"));
          props.onLeaveNew();
        },
        onError: notify.error,
      },
    );
  };

  return (
    <Stack gap="lg">
      <TemplateStatusBar
        status={status}
        spec={draft}
        dirty={dirty}
        issues={issues.shown}
        busy={save.isPending || confirm.isPending || destroy.isPending}
        canExtract={props.pastExamCount > 0 && !props.extracting}
        onSave={saveDraft}
        onConfirm={() =>
          confirm.mutate(undefined, {
            onSuccess: () => notify.success(t("exams.confirmed")),
            onError: notify.error,
          })
        }
        onDiscard={() => {
          if (template === null) {
            leaving.requestClose();
          } else {
            setDraft(initial);
            setResets((n) => n + 1);
          }
        }}
        onReextract={reextract.open}
        onDelete={remove.open}
      />
      <div ref={editorRef}>
        <TemplateEditor
          key={resets}
          spec={draft}
          issues={issues.shown}
          firstOpen={template === null}
          onChange={
            template === null ? (next) => setDraft(withFollowingCap(draft, next)) : setDraft
          }
          onLeaveField={issues.leave}
        />
      </div>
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
            onSuccess: () => {
              notify.success(t("exams.deleted"));
              props.onLeaveNew();
            },
            onError: notify.error,
            onSettled: remove.close,
          })
        }
        onClose={remove.close}
      />
      <DiscardChangesDialog
        opened={leaving.confirmOpen}
        onKeepEditing={leaving.cancelDiscard}
        onDiscard={leaving.confirmDiscard}
      />
    </Stack>
  );
}
