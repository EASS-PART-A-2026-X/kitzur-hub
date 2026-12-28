/**
 * One mock exam attempt: read it, submit its answers, tick its rubric parts, and copy a
 * question of its exam into the course's practice questions.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { api, request } from "../api/client";
import { isConflict } from "../api/errors";
import { queryKeys } from "../api/keys";
import type {
  MockExamAttemptDetail,
  MockExamQuestion,
  MockExamRubricBody,
  MockExamSubmitBody,
} from "../api/types";
import { HTTP_METHOD } from "../config/constants";
import { clearExamDraft } from "../lib/examDraft";
import { keepPaperMarks } from "../lib/examPaper";
import { noteServerTime } from "../lib/serverClock";
import { useNotify } from "./useNotify";

/**
 * An attempt with its exam; once submitted, its graded results with every key.
 *
 * @param attemptId Attempt id, or null when the caller is not on an attempt route.
 * @returns The query for the attempt.
 */
export function useMockExamAttempt(attemptId: number | null) {
  return useQuery({
    queryKey: queryKeys.mockExams.attempt(attemptId ?? 0),
    enabled: attemptId !== null,
    queryFn: (): Promise<MockExamAttemptDetail> =>
      request(HTTP_METHOD.GET, () =>
        noteServerTime(
          api.GET("/mock-exam-attempts/{attempt_id}", {
            params: { path: { attempt_id: attemptId ?? 0 } },
          }),
        ),
      ),
  });
}

/**
 * Keep a graded attempt the server returned, and refetch what it changes when a write settles.
 *
 * @param attemptId Attempt id.
 * @param examId Mock exam whose attempt history changes.
 * @param courseId Course whose exam list shows the attempt's score.
 * @returns The success and settled handlers.
 */
function useAttemptWriteHandlers(attemptId: number, examId: number, courseId: number) {
  const client = useQueryClient();
  return {
    onSuccess: (attempt: MockExamAttemptDetail) =>
      client.setQueryData(queryKeys.mockExams.attempt(attemptId), attempt),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.mockExams.attempt(attemptId) }),
        client.invalidateQueries({ queryKey: queryKeys.mockExams.attempts(examId) }),
        client.invalidateQueries({ queryKey: queryKeys.mockExams.byCourse(courseId) }),
      ]),
  };
}

/**
 * Submit the attempt's choice and final answers; the result grades them and reveals every key.
 * A 422 names the part that could not be graded (`gradingProblemOf`).
 *
 * @param attemptId Attempt id.
 * @param examId Mock exam whose attempt history changes.
 * @param courseId Course whose exam list changes.
 * @returns The mutation; call `mutate(body)`.
 */
export function useSubmitMockExam(attemptId: number, examId: number, courseId: number) {
  const handlers = useAttemptWriteHandlers(attemptId, examId, courseId);
  return useMutation({
    mutationFn: (body: MockExamSubmitBody): Promise<MockExamAttemptDetail> =>
      request(HTTP_METHOD.POST, () =>
        api.POST("/mock-exam-attempts/{attempt_id}/submit", {
          params: { path: { attempt_id: attemptId } },
          body,
        }),
      ),
    ...handlers,
    onSuccess: (attempt) => {
      keepPaperMarks(attemptId, attempt.started_at);
      clearExamDraft(attemptId);
      handlers.onSuccess(attempt);
    },
    onError: (error) => {
      // Cross-tab submit returns 409; drop any stale local draft so it does not linger.
      if (isConflict(error)) clearExamDraft(attemptId);
    },
  });
}

/**
 * Send one question's rubric ticks.
 *
 * @param attemptId Attempt id.
 * @param body The question and its ticks.
 * @returns The regraded attempt.
 */
function patchRubric(attemptId: number, body: MockExamRubricBody): Promise<MockExamAttemptDetail> {
  return request(HTTP_METHOD.PATCH, () =>
    api.PATCH("/mock-exam-attempts/{attempt_id}/rubric", {
      params: { path: { attempt_id: attemptId } },
      body,
    }),
  );
}

/**
 * Save one question's rubric ticks, and get the regraded attempt with its new scores.
 *
 * @param attemptId Attempt id.
 * @param examId Mock exam whose attempt history changes.
 * @param courseId Course whose exam list changes.
 * @returns The mutation; call `mutate(body)`.
 */
export function useGradeMockExamRubric(attemptId: number, examId: number, courseId: number) {
  const handlers = useAttemptWriteHandlers(attemptId, examId, courseId);
  return useMutation({
    mutationFn: (body: MockExamRubricBody) => patchRubric(attemptId, body),
    ...handlers,
  });
}

/**
 * Save the rubric ticks of several questions as one action. The server takes one question per
 * request; a failure keeps the questions already saved, and the refetch shows them.
 *
 * @param attemptId Attempt id.
 * @param examId Mock exam whose attempt history changes.
 * @param courseId Course whose exam list changes.
 * @returns The mutation; call `mutate(bodies)` with at least one body.
 */
export function useGradeMockExamRubrics(attemptId: number, examId: number, courseId: number) {
  const handlers = useAttemptWriteHandlers(attemptId, examId, courseId);
  return useMutation({
    mutationFn: async ([first, ...rest]: MockExamRubricBody[]): Promise<MockExamAttemptDetail> => {
      let attempt = await patchRubric(attemptId, first);
      for (const body of rest) attempt = await patchRubric(attemptId, body);
      return attempt;
    },
    ...handlers,
  });
}

/**
 * Copy every top-level part of an exam question into the course's practice questions.
 *
 * Developer note: the server takes one part per request, so a failure can leave some parts saved.
 * Saved parts are remembered, and a retry sends only the rest.
 *
 * @param courseId Course whose practice totals change.
 * @param examId The question's mock exam.
 * @param question The question to copy.
 * @returns The save action, and whether it is running or done.
 */
export function useSaveExamQuestionToPractice(
  courseId: number,
  examId: number,
  question: MockExamQuestion,
) {
  const client = useQueryClient();
  const notify = useNotify();
  const savedParts = useRef(new Set<string>());
  const { mutate, isPending, isSuccess } = useMutation({
    mutationFn: async (): Promise<void> => {
      for (const { id } of question.parts) {
        if (savedParts.current.has(id)) continue;
        await request(HTTP_METHOD.POST, () =>
          api.POST(
            "/mock-exams/{exam_id}/questions/{question_id}/parts/{part_id}/save-to-practice",
            { params: { path: { exam_id: examId, question_id: question.id, part_id: id } } },
          ),
        );
        savedParts.current.add(id);
      }
    },
    onError: notify.error,
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.practice.summary(courseId) }),
        client.invalidateQueries({ queryKey: queryKeys.practice.counts(courseId) }),
      ]),
  });
  return { save: () => mutate(), saving: isPending, saved: isSuccess };
}
