/**
 * Exams page: the course's exam template, extracted from past exams or built by hand, and
 * once it is confirmed, the mock exam generator. The generated exams and the course-wide exam
 * radar sit below.
 */
import { Text } from "@mantine/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AIMODE, JOB_STATUS } from "../api/generated";
import type { ExamTemplatePublic, ExtractTemplateJob } from "../api/types";
import { CourseRadarSection } from "../components/exams/CourseRadarSection";
import { ExamsEmptyState } from "../components/exams/ExamsEmptyState";
import { MockExamHub } from "../components/exams/MockExamHub";
import { MockExamList } from "../components/exams/MockExamList";
import { OfflineExamsNotice } from "../components/exams/OfflineExamsNotice";
import { TemplateExtractProgress } from "../components/exams/TemplateExtractProgress";
import { TemplateWorkspace } from "../components/exams/TemplateWorkspace";
import { PageTitle } from "../components/PageTitle";
import { QueryState } from "../components/QueryState";
import { SKELETON_ROWS } from "../config/constants";
import { useAIMode } from "../hooks/useAIMode";
import { useBusyStart } from "../hooks/useBusyStart";
import { useCourseRadar } from "../hooks/useCourseRadar";
import { useCurrentCourse } from "../hooks/useCourseRoute";
import { useExamTemplate, useTemplateExtraction } from "../hooks/useExamTemplate";
import { useLectures } from "../hooks/useLectures";
import { usePageTitle } from "../hooks/usePageTitle";
import { newTemplate } from "../lib/templateEditor";

/**
 * Whether the newest extraction failed after the template was last saved, so its failure is
 * still news. An older failure is history the saved template already replaced.
 *
 * @param job The newest extraction, if any.
 * @param template The saved template, if any.
 * @returns True when the failure should be shown.
 */
function failedSinceSave(
  job: ExtractTemplateJob | null,
  template: ExamTemplatePublic | null,
): boolean {
  if (job?.status !== JOB_STATUS.FAILED) return false;
  return template === null || Date.parse(job.created_at) > Date.parse(template.updated_at);
}

/**
 * Show the template's empty state or workspace, with live extraction progress above it; a
 * confirmed template shows its summary and the generator instead, the editor on request. The
 * generated exams show in every state, since they stay usable without a confirmed template, and
 * so does the radar, since its topic weights also shape the mock exams.
 *
 * @returns The page content.
 */
export function ExamsPage() {
  const { t } = useTranslation();
  const course = useCurrentCourse();
  usePageTitle(t("nav.sections.exams"), course.name);
  const state = useExamTemplate(course.id);
  const extraction = useTemplateExtraction(course.id);
  const radar = useCourseRadar(course.id);
  const lectures = useLectures(course.id);
  const aiMode = useAIMode();
  const [manual, setManual] = useState(false);
  const [editorDirty, setEditorDirty] = useState(false);
  const extracting = extraction.progress !== null;
  const { start } = extraction;
  const { busy: conflict, run: extract } = useBusyStart(
    start,
    extracting,
    extraction.conflictSettled,
  );

  return (
    <div className="kh-page">
      <PageTitle>{t("nav.sections.exams")}</PageTitle>
      {aiMode.data?.mode === AIMODE.OFFLINE && <OfflineExamsNotice />}
      <TemplateExtractProgress
        progress={extraction.progress}
        failed={!extracting && failedSinceSave(extraction.latest, state.data?.template ?? null)}
      />
      {conflict && <Text className="kh-muted">{t("exams.busy")}</Text>}
      <QueryState query={state} skeletonRows={SKELETON_ROWS.DETAIL}>
        {({ template, past_exam_count }) => {
          if (template === null && !manual) {
            return (
              <ExamsEmptyState
                courseId={course.id}
                pastExamCount={past_exam_count}
                extracting={extracting || start.isPending}
                onExtract={extract}
                onManual={() => setManual(true)}
              />
            );
          }
          const workspace = (
            <TemplateWorkspace
              key={template ? `${template.id}-${template.updated_at}` : "new"}
              courseId={course.id}
              template={template}
              initial={template?.spec ?? newTemplate()}
              pastExamCount={past_exam_count}
              extracting={extracting || start.isPending}
              onReextract={extract}
              onLeaveNew={() => setManual(false)}
              onDirtyChange={setEditorDirty}
            />
          );
          if (template?.confirmed) {
            return (
              <MockExamHub
                courseId={course.id}
                template={template}
                editor={workspace}
                editorDirty={editorDirty}
              />
            );
          }
          return (
            <>
              {template && <Text className="kh-muted">{t("exams.mock.needsConfirm")}</Text>}
              {workspace}
            </>
          );
        }}
      </QueryState>
      <MockExamList courseId={course.id} />
      <CourseRadarSection
        courseId={course.id}
        radar={radar}
        summarized={lectures.data?.some((lecture) => lecture.analyzed) ?? true}
      />
    </div>
  );
}
