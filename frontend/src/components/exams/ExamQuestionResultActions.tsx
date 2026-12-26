/**
 * One clear action row at the bottom of an open graded exam question: finish grading
 * untouched rubric parts (when needed) and save the question to practice.
 */
import { Button, Group, UnstyledButton } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { ROUTES } from "../../config/constants";

interface ExamQuestionResultActionsProps {
  courseId: number;
  needsGrading: boolean;
  grading: boolean;
  saving: boolean;
  saved: boolean;
  onFinishGrading: () => void;
  onSaveQuestion: () => void;
}

/**
 * Render the single action row for an open graded question.
 *
 * @param props Grading/saving state and handlers.
 * @returns The action bar.
 */
export function ExamQuestionResultActions({
  courseId,
  needsGrading,
  grading,
  saving,
  saved,
  onFinishGrading,
  onSaveQuestion,
}: ExamQuestionResultActionsProps) {
  const { t } = useTranslation();
  return (
    <Group gap="md" className="kh-result-question-actions">
      {needsGrading && (
        <Button variant="filled" loading={grading} onClick={onFinishGrading}>
          {t("exams.mock.results.finishQuestionGrading")}
        </Button>
      )}
      {saved ? (
        <>
          <span className="kh-tag kh-tag-accent">{t("exams.mock.results.savedToPractice")}</span>
          <Link className="kh-text-action" to={ROUTES.section(courseId, "practice")}>
            {t("exams.mock.results.openPractice")}
          </Link>
        </>
      ) : needsGrading ? (
        <UnstyledButton
          type="button"
          className="kh-text-action"
          disabled={saving}
          onClick={onSaveQuestion}
        >
          {t("exams.mock.results.saveToPractice")}
        </UnstyledButton>
      ) : (
        <Button variant="default" size="xs" loading={saving} onClick={onSaveQuestion}>
          {t("exams.mock.results.saveToPractice")}
        </Button>
      )}
    </Group>
  );
}
