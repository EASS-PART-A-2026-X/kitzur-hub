/**
 * Mock exam cover route: shows exam details and rules before creating an attempt, or jumps
 * straight into an active attempt when one is already in progress.
 */
import { useTranslation } from "react-i18next";
import { Navigate, useNavigate, useParams } from "react-router";
import { ApiError } from "../api/errors";
import type { MockExamPublic, MockExamSummary } from "../api/types";
import { ExamCover } from "../components/exams/ExamCover";
import { QueryState } from "../components/QueryState";
import { API_ERROR_KIND, ROUTES, SKELETON_ROWS } from "../config/constants";
import { parseRouteId, useCurrentCourse } from "../hooks/useCourseRoute";
import { useMockExam, useMockExams, useStartMockExam } from "../hooks/useMockExams";
import { useNotify } from "../hooks/useNotify";
import { usePageTitle } from "../hooks/usePageTitle";
import { NotFoundPage } from "./NotFoundPage";

/**
 * Validate the URL exam id and load the cover page.
 *
 * @returns The cover page or not-found page.
 */
export function MockExamCoverPage() {
  const params = useParams();
  const examId = parseRouteId(params.examId);
  if (examId === null) return <NotFoundPage />;
  return <LoadedCover key={examId} examId={examId} />;
}

/**
 * Load the mock exam, redirect directly to an active attempt if one exists, and start a fresh
 * attempt only when the student clicks the cover's start button. The button waits for the exam
 * list, since only the list tells whether an attempt is already running.
 *
 * @param props The mock exam id from the URL.
 * @returns The cover, redirect, or not-found page.
 */
function LoadedCover({ examId }: { examId: number }) {
  const { t } = useTranslation();
  const course = useCurrentCourse();
  const navigate = useNavigate();
  const notify = useNotify();
  const exam = useMockExam(examId);
  const exams = useMockExams(course.id);
  const start = useStartMockExam(course.id);
  // Another course's exam shows not-found, which sets the title itself.
  const ownTitle = exam.data?.course_id === course.id ? exam.data.title : null;
  usePageTitle(exam.isPending ? t("nav.sections.exams") : ownTitle, course.name);

  if (exam.error instanceof ApiError && exam.error.kind === API_ERROR_KIND.NOT_FOUND) {
    return <NotFoundPage />;
  }

  /** Render the cover, or not found when the exam belongs to another course. */
  const renderCover = (data: MockExamPublic) => {
    if (data.course_id !== course.id) return <NotFoundPage />;
    return (
      <ExamCover
        exam={data}
        starting={start.isPending}
        onStart={() =>
          start.mutate(data.id, {
            onSuccess: (attempt) =>
              navigate(ROUTES.mockExamAttempt(course.id, data.id, attempt.id), { replace: true }),
            onError: notify.error,
          })
        }
      />
    );
  };

  /** Open the attempt in progress, or load the cover when the list shows there is none. */
  const renderEntry = (list: MockExamSummary[]) => {
    const active = list.find((item) => item.id === examId)?.active_attempt_id ?? null;
    if (active !== null) {
      return <Navigate to={ROUTES.mockExamAttempt(course.id, examId, active)} replace />;
    }
    return (
      <QueryState query={exam} skeletonRows={SKELETON_ROWS.DETAIL}>
        {renderCover}
      </QueryState>
    );
  };

  return (
    <div className="kh-page">
      <QueryState query={exams} skeletonRows={SKELETON_ROWS.DETAIL}>
        {renderEntry}
      </QueryState>
    </div>
  );
}
