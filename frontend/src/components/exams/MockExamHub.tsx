/**
 * What a confirmed template opens: its summary, the mock exam generator with live progress,
 * and the generated exams.
 */
import { Stack, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { ExamTemplatePublic } from "../../api/types";
import { useBusyStart } from "../../hooks/useBusyStart";
import { generationFailed, useMockExamGeneration } from "../../hooks/useMockExams";
import { MockExamGenerateProgress } from "./MockExamGenerateProgress";
import { MockExamList } from "./MockExamList";
import { TemplateSummaryCard } from "./TemplateSummaryCard";

interface MockExamHubProps {
  courseId: number;
  template: ExamTemplatePublic;
  /** The template editor, shown when the student opens it. */
  editor: ReactNode;
}

/**
 * The summary card with "create a mock exam", the editor when opened, the generation's
 * progress (or its failure) and the exam list.
 *
 * @param props The course, its confirmed template and the editor.
 * @returns The hub.
 */
export function MockExamHub({ courseId, template, editor }: MockExamHubProps) {
  const { t } = useTranslation();
  const [editing, edit] = useDisclosure(false);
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
        onToggleEdit={edit.toggle}
      />
      {editing && editor}
      <MockExamGenerateProgress
        progress={generation.progress}
        failed={!generating && generationFailed(generation.latest)}
      />
      {busy && <Text className="kh-muted">{t("exams.mock.busy")}</Text>}
      <MockExamList courseId={courseId} />
    </Stack>
  );
}
