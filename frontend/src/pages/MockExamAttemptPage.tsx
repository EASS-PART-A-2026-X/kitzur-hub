/**
 * Mock exam attempt route: the timed runner while it is in progress, the results once submitted.
 */
import { useTranslation } from "react-i18next";
import { useParams } from "react-router";
import { EXAM_ATTEMPT_STATUS } from "../api/generated";
import type { MockExamAttemptDetail } from "../api/types";
import { ExamResults } from "../components/exams/ExamResults";
import { ExamRunner } from "../components/exams/ExamRunner";
import { QueryState } from "../components/QueryState";
import { ROUTES, SKELETON_ROWS } from "../config/constants";
import { parseRouteId, useCurrentCourse } from "../hooks/useCourseRoute";
import { useMockExamAttempt } from "../hooks/useMockExamAttempt";
import { usePageTitle } from "../hooks/usePageTitle";
import { useTopOnChange } from "../hooks/useTopOnChange";
import { NotFoundPage } from "./NotFoundPage";

/**
 * Validate the URL and load the attempt.
 *
 * @returns The attempt's view or the not-found page.
 */
export function MockExamAttemptPage() {
  const params = useParams();
  const examId = parseRouteId(params.examId);
  const attemptId = parseRouteId(params.attemptId);
  if (examId === null || attemptId === null) return <NotFoundPage />;
  return <LoadedAttempt key={attemptId} examId={examId} attemptId={attemptId} />;
}

/**
 * Attempt loader with the shared query states.
 *
 * @param props The exam and attempt ids from the URL.
 * @returns The runner, the results, or not found for an attempt of another exam or course.
 */
function LoadedAttempt({ examId, attemptId }: { examId: number; attemptId: number }) {
  const { t } = useTranslation();
  const course = useCurrentCourse();
  const attempt = useMockExamAttempt(attemptId);
  const wrongTarget =
    attempt.data !== undefined &&
    (attempt.data.mock_exam_id !== examId || attempt.data.exam.course_id !== course.id);
  usePageTitle(
    wrongTarget ? null : (attempt.data?.exam.title ?? t("nav.sections.exams")),
    course.name,
  );
  const resultsRef = useTopOnChange<HTMLHeadingElement>(attempt.data?.status);

  /** Render the loaded attempt, or not found if it belongs to another exam or course. */
  const renderAttempt = (data: MockExamAttemptDetail) => {
    if (data.mock_exam_id !== examId || data.exam.course_id !== course.id) {
      return <NotFoundPage />;
    }
    return data.status === EXAM_ATTEMPT_STATUS.IN_PROGRESS ? (
      <ExamRunner key={data.started_at} attempt={data} courseId={course.id} />
    ) : (
      <ExamResults attempt={data} courseId={course.id} titleRef={resultsRef} />
    );
  };

  // Once the attempt has loaded, a failed background refetch keeps the view mounted so an
  // active exam runner never unmounts and drops the student's current question or open dialog.
  return (
    <div className="kh-page">
      {attempt.data ? (
        renderAttempt(attempt.data)
      ) : (
        <QueryState
          query={attempt}
          skeletonRows={SKELETON_ROWS.DOCUMENT}
          missingLink={{ label: t("errors.missing.exams"), to: ROUTES.section(course.id, "exams") }}
        >
          {renderAttempt}
        </QueryState>
      )}
    </div>
  );
}
