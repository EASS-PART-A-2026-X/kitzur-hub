/**
 * Focus mode rule for the course frame: hide navigation chrome only while a timed mock exam
 * attempt of this course is in progress; submitted results restore the normal frame.
 */
import { useMatch } from "react-router";
import { EXAM_ATTEMPT_STATUS } from "../api/generated";
import { ROUTE_PATTERNS } from "../config/constants";
import { parseRouteId } from "./useCourseRoute";
import { useMockExamAttempt } from "./useMockExamAttempt";

/** Full route pattern of a mock exam attempt, matching CourseLayout's child route. */
const ATTEMPT_PATTERN = `${ROUTE_PATTERNS.course}/${ROUTE_PATTERNS.mockExamAttempt}`;

/**
 * Tell whether the course frame should enter focus mode for an active exam attempt.
 *
 * Developer note: shares the TanStack Query entry with MockExamAttemptPage, so no extra
 * network request is made and transitioning to submitted results immediately restores the frame.
 *
 * @param courseId The course currently shown in CourseLayout.
 * @returns True only when the URL points to an in-progress attempt belonging to this course.
 */
export function useExamFocusMode(courseId: number): boolean {
  const match = useMatch(ATTEMPT_PATTERN);
  const examId = parseRouteId(match?.params.examId);
  const attemptId = parseRouteId(match?.params.attemptId);
  const attempt = useMockExamAttempt(examId !== null ? attemptId : null);
  const data = attempt.data;
  if (!data || examId === null || attemptId === null) return false;
  return (
    data.status === EXAM_ATTEMPT_STATUS.IN_PROGRESS &&
    data.mock_exam_id === examId &&
    data.exam.course_id === courseId
  );
}
