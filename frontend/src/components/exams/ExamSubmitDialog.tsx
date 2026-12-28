/**
 * The last check before submitting: how much of each question is answered.
 */
import { Button, Group, Modal, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { MockExamQuestion } from "../../api/types";
import { isComplete, type QuestionProgress } from "../../lib/mockExam";

interface ExamSubmitDialogProps {
  opened: boolean;
  questions: MockExamQuestion[];
  /** Per question, in order. */
  progress: QuestionProgress[];
  sending: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

/**
 * One line per question: answered against required (k under choose-k), counting parts marked as
 * solved on paper. Incomplete lines are marked.
 *
 * @param props Dialog state, the questions, their progress and handlers.
 * @returns The modal.
 */
export function ExamSubmitDialog({
  opened,
  questions,
  progress,
  sending,
  onConfirm,
  onClose,
}: ExamSubmitDialogProps) {
  const { t } = useTranslation();
  return (
    <Modal
      opened={opened}
      onClose={sending ? () => undefined : onClose}
      closeOnClickOutside={!sending}
      closeOnEscape={!sending}
      withCloseButton={!sending}
      title={t("exams.mock.runner.confirmTitle")}
      centered
    >
      <Text>{t("exams.mock.runner.confirmIntro")}</Text>
      <ul className="kh-submit-summary">
        {questions.map((question, index) => {
          const counts = progress[index];
          return (
            <li key={question.id} data-complete={isComplete(counts)}>
              {t(
                counts.answered > counts.required
                  ? "exams.mock.runner.confirmRowExtra"
                  : "exams.mock.runner.confirmRow",
                {
                  n: question.position,
                  answered: counts.answered,
                  required: counts.required,
                },
              )}
            </li>
          );
        })}
      </ul>
      <Group justify="flex-end" mt="lg">
        <Button variant="default" disabled={sending} onClick={onClose} data-autofocus>
          {t("common.cancel")}
        </Button>
        <Button variant="filled" loading={sending} onClick={onConfirm}>
          {t("exams.mock.runner.confirmAction")}
        </Button>
      </Group>
    </Modal>
  );
}
