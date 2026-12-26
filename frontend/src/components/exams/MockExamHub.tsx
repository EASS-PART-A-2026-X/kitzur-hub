/**
 * What a confirmed template opens: its summary, its editor on request, and the mock exam
 * generator with live progress.
 */
import { Stack, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { ExamTemplatePublic } from "../../api/types";
import { useBusyStart } from "../../hooks/useBusyStart";
import { generationFailed, useMockExamGeneration } from "../../hooks/useMockExams";
import { useUnsavedChanges } from "../../hooks/useUnsavedChanges";
import { DiscardChangesDialog } from "../DiscardChangesDialog";
import { MockExamGenerateProgress } from "./MockExamGenerateProgress";
import { TemplateSummaryCard } from "./TemplateSummaryCard";

interface MockExamHubProps {
  courseId: number;
  template: ExamTemplatePublic;
  /** The template editor, shown when the student opens it. */
  editor: ReactNode;
  /** The editor holds unsaved edits, so closing it asks first. */
  editorDirty: boolean;
}

/**
 * The summary card with "create a mock exam", the editor when opened, and the generation's
 * progress (or its failure).
 *
 * @param props The course, its confirmed template, the editor and whether it has unsaved edits.
 * @returns The hub.
 */
export function MockExamHub({ courseId, template, editor, editorDirty }: MockExamHubProps) {
  const { t } = useTranslation();
  const [editing, edit] = useDisclosure(false);
  const unsaved = useUnsavedChanges(editorDirty, edit.close, editing);
  const generation = useMockExamGeneration(courseId);
  const generating = generation.progress !== null;
  const { busy, run } = useBusyStart(generation.start, generating, generation.conflictSettled);

  return (
    <Stack gap="lg">
      <TemplateSummaryCard
        template={template}
        generating={generating || generation.start.isPending}
        editing={editing}
        onGenerate={run}
        onToggleEdit={editing ? unsaved.requestClose : edit.open}
      />
      {editing && editor}
      <MockExamGenerateProgress
        progress={generation.progress}
        failed={!generating && generationFailed(generation.latest)}
      />
      {busy && <Text className="kh-muted">{t("exams.mock.busy")}</Text>}
      <DiscardChangesDialog
        opened={unsaved.confirmOpen}
        onKeepEditing={unsaved.cancelDiscard}
        onDiscard={unsaved.confirmDiscard}
      />
    </Stack>
  );
}
