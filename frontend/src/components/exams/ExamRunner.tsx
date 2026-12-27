/**
 * A mock exam being taken: the sticky bar, one question at a time, a draft kept in
 * localStorage, and a confirmed submit whose grading errors land on their part.
 */
import { Button, Group, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useTranslation } from "react-i18next";
import { gradingProblemOf } from "../../api/errors";
import type { MockExamAttemptDetail } from "../../api/types";
import { useExamAnswerCheck } from "../../hooks/useExamAnswerCheck";
import { useExamClock } from "../../hooks/useExamClock";
import { useExamDraft } from "../../hooks/useExamDraft";
import { useExamPlace } from "../../hooks/useExamPlace";
import { useFirstInvalidFocus } from "../../hooks/useFirstInvalidFocus";
import { useSubmitMockExam } from "../../hooks/useMockExamAttempt";
import { useNotify } from "../../hooks/useNotify";
import { useTopOnChange } from "../../hooks/useTopOnChange";
import type { ExamPartDraft } from "../../lib/examDraft";
import { questionNumbers, questionsWithProblems } from "../../lib/examProblems";
import { collectExamAnswers, isComplete, questionProgress } from "../../lib/mockExam";
import { ExamQuestionView } from "./ExamQuestionView";
import { ExamRunnerHeader } from "./ExamRunnerHeader";
import { ExamSubmitDialog } from "./ExamSubmitDialog";
import { ExamWarnings } from "./ExamWarnings";

interface ExamRunnerProps {
  attempt: MockExamAttemptDetail;
  courseId: number;
}

/**
 * Run the exam. The clock is soft: at zero a calm banner appears, and nothing is locked or
 * submitted on the student's behalf.
 *
 * @param props The in-progress attempt and its course.
 * @returns The runner.
 */
export function ExamRunner({ attempt, courseId }: ExamRunnerProps) {
  const { t } = useTranslation();
  const notify = useNotify();
  const { exam } = attempt;
  const { drafts, saved, latest, update } = useExamDraft(attempt.id, attempt.started_at);
  const answers = useExamAnswerCheck(attempt.id, latest);
  const [active, setActive] = useExamPlace(attempt);
  const questionRef = useTopOnChange<HTMLElement>(active);
  const focusFirstInvalid = useFirstInvalidFocus(questionRef);
  const [confirming, confirm] = useDisclosure(false);
  const submit = useSubmitMockExam(attempt.id, attempt.mock_exam_id, courseId);
  const left = useExamClock(attempt.started_at, exam.duration_minutes);
  const unreadable = questionsWithProblems(exam.questions, answers.problems);
  const refused = gradingProblemOf(submit.error) !== null && unreadable.length > 0;
  const progress = exam.questions.map((question) =>
    questionProgress(question, drafts[question.id]),
  );
  const question = exam.questions[active];

  /**
   * Merge a change into one part's draft, persist it and drop the part's mark.
   *
   * @param partId The leaf part of the question on screen.
   * @param change The fields that changed.
   */
  const updateDraft = (partId: string, change: Partial<ExamPartDraft>) => {
    if (submit.isPending || !question) return;
    answers.forget(question.id, partId);
    update(question.id, partId, change);
  };

  /** Send the answers; a refusal marks every unreadable one and brings up the first. */
  const send = () =>
    submit.mutate(collectExamAnswers(exam.questions, latest()), {
      onError: async (error) => {
        const problem = gradingProblemOf(error);
        const marked = problem ? await answers.reject(exam.questions, problem) : [];
        const [first] = questionsWithProblems(exam.questions, marked);
        confirm.close();
        if (!first) {
          notify.error(error);
          return;
        }
        setActive(exam.questions.indexOf(first));
        focusFirstInvalid();
      },
    });

  return (
    <div className="kh-runner" data-rejected={refused || undefined}>
      <ExamRunnerHeader
        courseId={courseId}
        exam={exam}
        secondsLeft={left}
        active={active}
        complete={progress.map((item) => item.required > 0 && isComplete(item))}
        flagged={exam.questions.map((item) => unreadable.includes(item))}
        rejection={
          refused
            ? t("exams.mock.runner.rejected", {
                count: answers.problems.length,
                where: t("exams.mock.runner.rejectedIn", {
                  count: unreadable.length,
                  list: questionNumbers(unreadable),
                }),
              })
            : null
        }
        answersKept={saved}
        onJump={setActive}
        onSubmit={confirm.open}
      />
      {left <= 0 && (
        <Text role="status" className="kh-runner-timeup">
          {t("exams.mock.runner.timeUp")}
        </Text>
      )}
      {!saved && (
        <Text role="alert" className="kh-error">
          {t("exams.mock.runner.notSaved")}
        </Text>
      )}
      <ExamWarnings warnings={exam.warnings} />
      {question && (
        <ExamQuestionView
          key={question.id}
          ref={questionRef}
          question={question}
          drafts={drafts[question.id] ?? {}}
          problems={answers.problems.filter((item) => item.question_id === question.id)}
          onDraft={updateDraft}
          onAnswerBlur={() => void answers.check([question])}
        />
      )}
      <Group justify="space-between">
        <Button variant="default" disabled={active === 0} onClick={() => setActive(active - 1)}>
          {t("exams.mock.runner.previous")}
        </Button>
        <Button
          variant="default"
          disabled={active >= exam.questions.length - 1}
          onClick={() => setActive(active + 1)}
        >
          {t("exams.mock.runner.next")}
        </Button>
      </Group>
      <ExamSubmitDialog
        opened={confirming}
        questions={exam.questions}
        progress={progress}
        sending={submit.isPending || (submit.isError && answers.checking)}
        onConfirm={send}
        onClose={confirm.close}
      />
    </div>
  );
}
