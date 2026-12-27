/**
 * Slim focus header of a running exam: exam name, soft timer, way out stating that the attempt is
 * kept, question pills, rules popover and submit action. All of it sticks on wide screens; phones
 * keep only the timer, submit and the pills in view (exam-runner.css).
 */
import { Button, Popover, Text, Title, UnstyledButton } from "@mantine/core";
import { useDisclosure, useHotkeys } from "@mantine/hooks";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { MockExamPublic } from "../../api/types";
import { KEY, ROUTES } from "../../config/constants";
import { formatClock } from "../../lib/format";
import { byPosition } from "../../lib/keys";
import { timeIsShort } from "../../lib/mockExam";
import { dirOf } from "../../lib/text";

interface ExamRunnerHeaderProps {
  courseId: number;
  exam: MockExamPublic;
  /** Seconds left on the clock, negative once time is up. */
  secondsLeft: number;
  /** Index of the question on screen. */
  active: number;
  /** Per question, in order: whether it has every answer it requires. */
  complete: boolean[];
  /** Per question, in order: whether it holds an answer the server could not read. */
  flagged: boolean[];
  /** Why the last submit was refused, or null. */
  rejection: string | null;
  /** False when the browser could not store the answers, so leaving would lose them. */
  answersKept: boolean;
  onJump: (index: number) => void;
  onSubmit: () => void;
}

/**
 * Focus-mode top bar: exam title, timer (accented under the warning threshold), way out that
 * reassures the student the attempt stays saved, question pills, rules and submit.
 *
 * Developer note: Mantine closes a popover on Escape only while the focus is inside it, and opening
 * the rules leaves the focus on their button, so Escape is heard on the whole page while they show.
 *
 * @param props The course, exam, clock, pill states and handlers.
 * @returns The header bar.
 */
export function ExamRunnerHeader(props: ExamRunnerHeaderProps) {
  const { courseId, exam, secondsLeft, active, complete, flagged } = props;
  const { t } = useTranslation();
  const [rulesOpen, rules] = useDisclosure(false);
  useHotkeys(rulesOpen ? [[KEY.ESCAPE, rules.close]] : [], []);
  const warning = timeIsShort(secondsLeft);
  /** What a pill says: a problem first, then whether the question is done. */
  const pillLabel = (index: number) => {
    if (flagged[index]) return "exams.mock.runner.pillProblem";
    return complete[index] ? "exams.mock.runner.pillAnswered" : "exams.mock.runner.question";
  };
  return (
    <header className="kh-runner-bar">
      <div className="kh-runner-intro">
        <div className="kh-runner-identity">
          <div className="kh-runner-exit-group">
            <Link className="kh-text-action" to={ROUTES.section(courseId, "exams")}>
              {t("exams.mock.runner.exit")}
            </Link>
            {props.answersKept && (
              <span className="kh-muted kh-runner-exit-note">
                {t("exams.mock.runner.exitKept")}
              </span>
            )}
          </div>
          <Title order={1} size="h3" className="kh-runner-title" dir={dirOf(exam.title)}>
            {exam.title}
          </Title>
        </div>
        {exam.rules.length > 0 && (
          <Popover position="bottom-end" shadow="none" opened={rulesOpen} onChange={rules.set}>
            <Popover.Target>
              <Button variant="default" onClick={rules.toggle}>
                {t("exams.mock.runner.rules")}
              </Button>
            </Popover.Target>
            <Popover.Dropdown className="kh-runner-rules">
              <ul>
                {byPosition(exam.rules).map(({ key, value: rule }) => (
                  <li key={key}>
                    <Text size="sm" dir={dirOf(rule)}>
                      {rule}
                    </Text>
                  </li>
                ))}
              </ul>
            </Popover.Dropdown>
          </Popover>
        )}
      </div>
      <div className="kh-runner-controls">
        <div className="kh-runner-actions">
          <div
            className={warning ? "kh-runner-timer kh-runner-timer-warn" : "kh-runner-timer"}
            role="timer"
            aria-label={t("exams.mock.runner.timer")}
          >
            <span className="kh-figures">{formatClock(Math.max(0, secondsLeft))}</span>
          </div>
          <Button variant="filled" onClick={props.onSubmit}>
            {t("exams.mock.runner.submit")}
          </Button>
        </div>
        {props.rejection && (
          <p role="alert" className="kh-error kh-runner-rejected" title={props.rejection}>
            {props.rejection}
          </p>
        )}
        <nav className="kh-runner-pills" aria-label={t("exams.mock.runner.questions")}>
          {exam.questions.map((question, index) => (
            <UnstyledButton
              key={question.id}
              className="kh-runner-pill"
              data-done={complete[index] || undefined}
              data-problem={flagged[index] || undefined}
              aria-current={index === active ? "step" : undefined}
              aria-label={t(pillLabel(index), { n: question.position })}
              onClick={() => props.onJump(index)}
            >
              {t("exams.mock.runner.pill", { n: question.position })}
            </UnstyledButton>
          ))}
        </nav>
      </div>
    </header>
  );
}
