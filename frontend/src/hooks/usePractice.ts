/**
 * Practice hooks: session questions, graded answers and course totals.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, request } from "../api/client";
import { queryKeys } from "../api/keys";
import { practiceSummaryQuery } from "../api/queries";
import type {
  AnswerType,
  AttemptCreate,
  AttemptResult,
  AttemptRubricUpdate,
  PracticeLectureCount,
  PracticeQuestion,
} from "../api/types";
import { HTTP_METHOD } from "../config/constants";

/** What the user chose for a practice session. */
export interface PracticeOptions {
  count: number;
  lectureId: number | null;
  answerType: AnswerType | null;
  /** Only these questions, such as the ones a generation just wrote; null picks from all. */
  questionIds: number[] | null;
}

/**
 * Practice totals for a course.
 *
 * @param courseId Course id.
 * @returns The query for the summary.
 */
export function usePracticeSummary(courseId: number) {
  return useQuery(practiceSummaryQuery(courseId));
}

/**
 * How many questions each lecture of a course has, per answer type.
 *
 * @param courseId Course id.
 * @returns The query for the counts; a lecture without questions is not in them.
 */
export function usePracticeCounts(courseId: number) {
  return useQuery({
    queryKey: queryKeys.practice.counts(courseId),
    queryFn: (): Promise<PracticeLectureCount[]> =>
      request(HTTP_METHOD.GET, () =>
        api.GET("/courses/{course_id}/practice/counts", {
          params: { path: { course_id: courseId } },
        }),
      ),
  });
}

/**
 * Questions for one practice session, fetched once when the session starts.
 *
 * Developer note: the backend picks least-practiced questions with random
 * tie-breaks, so a refetch would swap questions mid-session. A round that has
 * questions is therefore static, which also shields it from invalidation when a
 * job finishes; an empty round still refetches, so its first questions show up.
 * `round` changes to start a new one. An empty list of ids is never sent: the client leaves an
 * empty array out of the URL, and the backend would then pick from all questions.
 *
 * @param courseId Course id.
 * @param options Session options.
 * @param round Session number; null until the user starts.
 * @returns The query for the session's questions.
 */
export function usePracticeSession(
  courseId: number,
  options: PracticeOptions,
  round: number | null,
) {
  return useQuery({
    queryKey: queryKeys.practice.session(courseId, options, round ?? 0),
    enabled: round !== null,
    staleTime: (query) => (query.state.data?.length ? "static" : Number.POSITIVE_INFINITY),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: (): Promise<PracticeQuestion[]> => {
      if (options.questionIds?.length === 0) return Promise.resolve([]);
      return request(HTTP_METHOD.GET, () =>
        api.GET("/courses/{course_id}/practice", {
          params: {
            path: { course_id: courseId },
            query: {
              count: options.questionIds?.length ?? options.count,
              ...(options.lectureId ? { lecture_id: options.lectureId } : {}),
              ...(options.answerType ? { answer_type: options.answerType } : {}),
              ...(options.questionIds ? { question_id: options.questionIds } : {}),
            },
          },
        }),
      );
    },
  });
}

/** Variables for useAnswerQuestion. */
interface AnswerVars {
  questionId: number;
  answer: AttemptCreate;
}

/**
 * Send one question's choice and final answers; the result grades them and reveals every key,
 * including the model solution and rubric of rubric parts.
 *
 * @param courseId Course whose totals change.
 * @returns The mutation; call `mutate({ questionId, answer })`.
 */
export function useAnswerQuestion(courseId: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ questionId, answer }: AnswerVars): Promise<AttemptResult> =>
      request(HTTP_METHOD.POST, () =>
        api.POST("/questions/{question_id}/attempts", {
          params: { path: { question_id: questionId } },
          body: answer,
        }),
      ),
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.practice.summary(courseId) }),
  });
}

/** Variables for useSaveRubric. */
interface RubricVars {
  attemptId: number;
  update: AttemptRubricUpdate;
}

/**
 * Save the rubric items the student ticked after reading the solution, and get the regrade.
 *
 * @param courseId Course whose totals change.
 * @returns The mutation; call `mutate({ attemptId, update })`.
 */
export function useSaveRubric(courseId: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ attemptId, update }: RubricVars): Promise<AttemptResult> =>
      request(HTTP_METHOD.PATCH, () =>
        api.PATCH("/attempts/{attempt_id}/rubric", {
          params: { path: { attempt_id: attemptId } },
          body: update,
        }),
      ),
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.practice.summary(courseId) }),
  });
}
