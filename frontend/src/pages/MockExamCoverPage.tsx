/**
 * Mock exam cover route: shows exam details and rules before creating an attempt, or jumps
 * straight into an active attempt when one is already in progress.
 */
import { Navigate, useNavigate, useParams } from "react-router";
import { ApiError } from "../api/errors";
import type { MockExamPublic } from "../api/types";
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
 * attempt only when the student clicks the cover's start button.
 *
 * @param props The mock exam id from the URL.
 * @returns The cover, redirect, or not-found page.
 */
function LoadedCover({ examId }: { examId: number }) {
  const course = useCurrentCourse();
  const navigate = useNavigate();
  const notify = useNotify();
  const exam = useMockExam(examId);
  const exams = useMockExams(course.id);
  const start = useStartMockExam(course.id);
  usePageTitle(exam.data?.title ?? null, course.name);
  const activeAttemptId = exams.data?.find((item) => item.id === examId)?.active_attempt_id ?? null;

  if (activeAttemptId !== null) {
    return <Navigate to={ROUTES.mockExamAttempt(course.id, examId, activeAttemptId)} replace />;
  }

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

  return (
    <div className="kh-page">
      <QueryState query={exam} skeletonRows={SKELETON_ROWS.DETAIL}>
        {renderCover}
      </QueryState>
    </div>
  );
}
