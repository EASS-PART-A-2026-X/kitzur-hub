/**
 * One action after a submit: zero points for every open part the student did not solve, so only
 * the solved ones are left to grade.
 */
import { Button, Text } from "@mantine/core";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import type { MockExamAttemptDetail } from "../../api/types";
import { useGradeMockExamRubrics } from "../../hooks/useMockExamAttempt";
import { useNotify } from "../../hooks/useNotify";
import { ungradedSummary } from "../../lib/examOpenPoints";
import { clearPaperMarks, unsolvedRubrics } from "../../lib/examPaper";

interface ExamSkipUnsolvedProps {
  attempt: MockExamAttemptDetail;
  courseId: number;
  /** Called with the regraded attempt. */
  onDone: (attempt: MockExamAttemptDetail) => void;
}

/**
 * Offer the action while parts that were not marked as solved on paper wait for grading.
 *
 * @param props The submitted attempt, its course and the done handler.
 * @returns The offer, or nothing when no such part is left.
 */
export function ExamSkipUnsolved({ attempt, courseId, onDone }: ExamSkipUnsolvedProps) {
  const { t } = useTranslation();
  const notify = useNotify();
  const grade = useGradeMockExamRubrics(attempt.id, attempt.mock_exam_id, courseId);
  const final = ungradedSummary(attempt).count === 0;
  useEffect(() => {
    if (final) clearPaperMarks(attempt.id);
  }, [final, attempt.id]);
  const bodies = final ? [] : unsolvedRubrics(attempt);
  if (bodies.length === 0) return null;
  const count = bodies.reduce((sum, body) => sum + body.rubric.length, 0);
  return (
    <section className="kh-exam-skip" aria-label={t("exams.mock.results.skipTitle")}>
      <div>
        <Text fw={600}>{t("exams.mock.results.skipCount", { count })}</Text>
        <Text size="sm" className="kh-muted">
          {t("exams.mock.results.skipNote")}
        </Text>
      </div>
      <Button
        variant="default"
        loading={grade.isPending}
        onClick={() => grade.mutate(bodies, { onSuccess: onDone, onError: notify.error })}
      >
        {t("exams.mock.results.skipAction")}
      </Button>
    </section>
  );
}
