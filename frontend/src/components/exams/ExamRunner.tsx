/**
 * A mock exam being taken: the sticky bar, one question at a time, a draft kept in
 * localStorage, and a confirmed submit whose grading errors land on their part.
 */
import { Button, Group, Text, Title } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { gradingProblemOf } from "../../api/errors";
import type { MockExamAttemptDetail } from "../../api/types";
import { useExamClock } from "../../hooks/useExamClock";
import { useSubmitMockExam } from "../../hooks/useMockExamAttempt";
import { useNotify } from "../../hooks/useNotify";
import { useTopOnChange } from "../../hooks/useTopOnChange";
import { type ExamDrafts, readExamDraft, writeExamDraft } from "../../lib/examDraft";
import {
  collectExamAnswers,
  isComplete,
  questionOfProblem,
  questionProgress,
} from "../../lib/mockExam";
import { EMPTY_DRAFT, type PartDraft } from "../../lib/practice";
import { dirOf } from "../../lib/text";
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
  const [drafts, setDrafts] = useState<ExamDrafts>(() =>
    readExamDraft(attempt.id, attempt.started_at),
  );
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;
  const [active, setActive] = useState(0);
  const questionRef = useTopOnChange<HTMLElement>(active);
  const [confirming, confirm] = useDisclosure(false);
  const submit = useSubmitMockExam(attempt.id, attempt.mock_exam_id, courseId);
  const left = useExamClock(attempt.started_at, exam.duration_minutes);
  const problem = gradingProblemOf(submit.error);
  const problemQuestion = problem ? questionOfProblem(exam.questions, problem, drafts) : null;
  const progress = exam.questions.map((question) =>
    questionProgress(question, drafts[question.id]),
  );
  const question = exam.questions[active];

  /**
   * Merge a change into one part's draft, persist it and clear any stale grading error.
   *
   * @param partId The leaf part of the question on screen.
   * @param change The fields that changed.
   */
  const updateDraft = (partId: string, change: Partial<PartDraft>) => {
    if (submit.isPending || !question) return;
    if (submit.error) submit.reset();
    const all = draftsRef.current;
    const own = all[question.id] ?? {};
    const part = { ...(own[partId] ?? EMPTY_DRAFT), ...change };
    const next = { ...all, [question.id]: { ...own, [partId]: part } };
    draftsRef.current = next;
    setDrafts(next);
    writeExamDraft(attempt.id, attempt.started_at, next);
  };

  /** Send the answers; a grading error closes the dialog and opens its question. */
  const send = () =>
    submit.mutate(collectExamAnswers(exam.questions, drafts), {
      onError: (error) => {
        confirm.close();
        const graded = gradingProblemOf(error);
        if (!graded) {
          notify.error(error);
          return;
        }
        const owner = questionOfProblem(exam.questions, graded, drafts);
        const index = exam.questions.findIndex((q) => q.id === owner);
        if (index >= 0) setActive(index);
      },
    });

  return (
    <div className="kh-runner">
      <Title order={1} size="h2" dir={dirOf(exam.title)}>
        {exam.title}
      </Title>
      <ExamRunnerHeader
        exam={exam}
        secondsLeft={left}
        active={active}
        complete={progress.map(
          (item) => item.answerable > 0 && item.answered > 0 && isComplete(item),
        )}
        onJump={setActive}
        onSubmit={confirm.open}
      />
      {left <= 0 && (
        <Text role="status" className="kh-runner-timeup">
          {t("exams.mock.runner.timeUp")}
        </Text>
      )}
      <ExamWarnings warnings={exam.warnings} />
      {question && (
        <ExamQuestionView
          key={question.id}
          ref={questionRef}
          question={question}
          drafts={drafts[question.id] ?? {}}
          problem={problemQuestion === question.id ? problem : null}
          onDraft={updateDraft}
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
        sending={submit.isPending}
        onConfirm={send}
        onClose={confirm.close}
      />
    </div>
  );
}
