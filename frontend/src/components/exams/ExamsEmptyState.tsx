/**
 * The exams page before the course has a template.
 */
import { Button, Group, UnstyledButton } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { ROUTES } from "../../config/constants";

interface ExamsEmptyStateProps {
  courseId: number;
  pastExamCount: number;
  /** An extraction is already running. */
  extracting: boolean;
  onExtract: () => void;
  onManual: () => void;
}

/**
 * Offer extraction when past exams exist, else point to the materials page; manual creation
 * is always possible.
 *
 * @param props The course, its past exam count, extraction state and handlers.
 * @returns The empty state.
 */
export function ExamsEmptyState({
  courseId,
  pastExamCount,
  extracting,
  onExtract,
  onManual,
}: ExamsEmptyStateProps) {
  const { t } = useTranslation();
  const hasExams = pastExamCount > 0;
  return (
    <section className="kh-panel-line kh-exams-empty">
      <p>
        {hasExams ? t("exams.empty.withExams", { count: pastExamCount }) : t("exams.empty.noExams")}
      </p>
      <Group gap="md">
        {hasExams ? (
          <Button variant="filled" loading={extracting} onClick={onExtract}>
            {t("exams.extract")}
          </Button>
        ) : (
          <Button component={Link} to={ROUTES.section(courseId, "materials")} variant="default">
            {t("exams.empty.uploadExam")}
          </Button>
        )}
        <UnstyledButton className="kh-text-action" disabled={extracting} onClick={onManual}>
          {t("exams.createManual")}
        </UnstyledButton>
      </Group>
    </section>
  );
}
