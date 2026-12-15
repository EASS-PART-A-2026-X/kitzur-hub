/**
 * The course's generated mock exams, newest first, with start and delete.
 */
import { Stack, Title } from "@mantine/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import type { MockExamSummary } from "../../api/types";
import { ROUTES, SKELETON_ROWS } from "../../config/constants";
import { useDeleteMockExam, useMockExams, useStartMockExam } from "../../hooks/useMockExams";
import { useNotify } from "../../hooks/useNotify";
import { ConfirmDialog } from "../ConfirmDialog";
import { QueryState } from "../QueryState";
import { MockExamCard } from "./MockExamCard";

/**
 * List the exams; starting one opens its new attempt, deleting one asks first.
 *
 * @param props The course id.
 * @returns The list section.
 */
export function MockExamList({ courseId }: { courseId: number }) {
  const { t } = useTranslation();
  const notify = useNotify();
  const navigate = useNavigate();
  const exams = useMockExams(courseId);
  const start = useStartMockExam(courseId);
  const destroy = useDeleteMockExam(courseId);
  const [deleting, setDeleting] = useState<MockExamSummary | null>(null);

  return (
    <section className="kh-mock-list" aria-label={t("exams.mock.list")}>
      <Title order={2} size="h3">
        {t("exams.mock.list")}
      </Title>
      <QueryState query={exams} empty={t("exams.mock.empty")} skeletonRows={SKELETON_ROWS.SHORT}>
        {(list) => (
          <Stack gap="md">
            {list.map((exam) => (
              <MockExamCard
                key={exam.id}
                exam={exam}
                starting={start.isPending && start.variables === exam.id}
                startDisabled={start.isPending && start.variables !== exam.id}
                onStart={() =>
                  start.mutate(exam.id, {
                    onSuccess: (attempt) =>
                      navigate(ROUTES.mockExamAttempt(courseId, exam.id, attempt.id)),
                    onError: notify.error,
                  })
                }
                onDelete={() => setDeleting(exam)}
              />
            ))}
          </Stack>
        )}
      </QueryState>
      <ConfirmDialog
        opened={deleting !== null}
        title={t("exams.mock.deleteTitle")}
        message={t("exams.mock.deleteConfirm", { title: deleting?.title ?? "" })}
        loading={destroy.isPending}
        onConfirm={() =>
          deleting &&
          destroy.mutate(deleting.id, {
            onSuccess: () => notify.success(t("exams.mock.deleted")),
            onError: notify.error,
            onSettled: () => setDeleting(null),
          })
        }
        onClose={() => setDeleting(null)}
      />
    </section>
  );
}
