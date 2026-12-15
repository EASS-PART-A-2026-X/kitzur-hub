/**
 * Exams page: the course's exam template, extracted from past exams or built by hand.
 */
import { Text } from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../api/errors";
import { JOB_STATUS } from "../api/generated";
import type { ExamTemplatePublic, ExtractTemplateJob } from "../api/types";
import { ExamsEmptyState } from "../components/exams/ExamsEmptyState";
import { TemplateExtractProgress } from "../components/exams/TemplateExtractProgress";
import { TemplateWorkspace } from "../components/exams/TemplateWorkspace";
import { PageTitle } from "../components/PageTitle";
import { QueryState } from "../components/QueryState";
import { API_ERROR_KIND, SKELETON_ROWS } from "../config/constants";
import { useCurrentCourse } from "../hooks/useCourseRoute";
import { useExamTemplate, useTemplateExtraction } from "../hooks/useExamTemplate";
import { useNotify } from "../hooks/useNotify";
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
 * Show the template's empty state or workspace, with live extraction progress above it.
 *
 * @returns The page content.
 */
export function ExamsPage() {
  const { t } = useTranslation();
  const course = useCurrentCourse();
  const notify = useNotify();
  const state = useExamTemplate(course.id);
  const extraction = useTemplateExtraction(course.id);
  const [manual, setManual] = useState(false);
  const extracting = extraction.progress !== null;
  const { start } = extraction;
  const conflict = start.error instanceof ApiError && start.error.kind === API_ERROR_KIND.CONFLICT;
  const resetStart = start.reset;
  const wasExtracting = useRef(extracting);

  // A 409 means another extraction was running; once it finishes, the notice is stale.
  useEffect(() => {
    if (wasExtracting.current && !extracting) resetStart();
    wasExtracting.current = extracting;
  }, [extracting, resetStart]);

  /** Start an extraction; a running one (409) is explained inline, other errors as a toast. */
  const extract = () =>
    start.mutate(undefined, {
      onError: (error) => {
        if (!(error instanceof ApiError && error.kind === API_ERROR_KIND.CONFLICT)) {
          notify.error(error);
        }
      },
    });

  return (
    <div className="kh-page">
      <PageTitle>{t("nav.sections.exams")}</PageTitle>
      <TemplateExtractProgress
        progress={extraction.progress}
        failed={!extracting && failedSinceSave(extraction.latest, state.data?.template ?? null)}
      />
      {conflict && <Text className="kh-muted">{t("exams.busy")}</Text>}
      <QueryState query={state} isEmpty={() => false} skeletonRows={SKELETON_ROWS.DETAIL}>
        {({ template, past_exam_count }) =>
          template === null && !manual ? (
            <ExamsEmptyState
              courseId={course.id}
              pastExamCount={past_exam_count}
              extracting={extracting || start.isPending}
              onExtract={extract}
              onManual={() => setManual(true)}
            />
          ) : (
            <TemplateWorkspace
              key={template ? `${template.id}-${template.updated_at}` : "new"}
              courseId={course.id}
              template={template}
              initial={template?.spec ?? newTemplate()}
              pastExamCount={past_exam_count}
              extracting={extracting || start.isPending}
              onReextract={extract}
              onLeaveNew={() => setManual(false)}
            />
          )
        }
      </QueryState>
    </div>
  );
}
