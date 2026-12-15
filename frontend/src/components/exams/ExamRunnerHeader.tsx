/**
 * The sticky bar of a running exam: the soft timer, the question pills, the rules and submit.
 */
import { Button, Popover, Text, UnstyledButton } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { MockExamPublic } from "../../api/types";
import { formatClock } from "../../lib/format";
import { byPosition } from "../../lib/keys";
import { timeIsShort } from "../../lib/mockExam";
import { dirOf } from "../../lib/text";

interface ExamRunnerHeaderProps {
  exam: MockExamPublic;
  /** Seconds left on the clock, negative once time is up. */
  secondsLeft: number;
  /** Index of the question on screen. */
  active: number;
  /** Per question, in order: whether it has every answer it requires. */
  complete: boolean[];
  onJump: (index: number) => void;
  onSubmit: () => void;
}

/**
 * Timer (accented under the warning threshold), one pill per question, the rules popover and
 * the submit button. The clock never locks anything: the student decides when to submit.
 *
 * @param props The exam, the clock, the pill states and handlers.
 * @returns The header bar.
 */
export function ExamRunnerHeader(props: ExamRunnerHeaderProps) {
  const { exam, secondsLeft, active, complete } = props;
  const { t } = useTranslation();
  const warning = timeIsShort(secondsLeft);
  return (
    <header className="kh-runner-bar">
      <div
        className={warning ? "kh-runner-timer kh-runner-timer-warn" : "kh-runner-timer"}
        role="timer"
        aria-label={t("exams.mock.runner.timer")}
      >
        <span className="kh-figures">{formatClock(Math.max(0, secondsLeft))}</span>
      </div>
      <nav className="kh-runner-pills" aria-label={t("exams.mock.runner.questions")}>
        {exam.questions.map((question, index) => (
          <UnstyledButton
            key={question.id}
            className="kh-runner-pill"
            data-done={complete[index] || undefined}
            aria-current={index === active ? "step" : undefined}
            aria-label={t(
              complete[index] ? "exams.mock.runner.pillAnswered" : "exams.mock.runner.question",
              { n: question.position },
            )}
            onClick={() => props.onJump(index)}
          >
            {t("exams.mock.runner.pill", { n: question.position })}
          </UnstyledButton>
        ))}
      </nav>
      <div className="kh-runner-actions">
        {exam.rules.length > 0 && (
          <Popover position="bottom-end" shadow="none">
            <Popover.Target>
              <Button variant="default">{t("exams.mock.runner.rules")}</Button>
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
        <Button variant="filled" onClick={props.onSubmit}>
          {t("exams.mock.runner.submit")}
        </Button>
      </div>
    </header>
  );
}
