/**
 * How long a running attempt still has, beside the button that returns to it.
 */
import { useTranslation } from "react-i18next";
import { useExamClock } from "../../hooks/useExamClock";
import { formatClock } from "../../lib/format";
import { timeIsShort } from "../../lib/mockExam";

interface ExamTimeLeftProps {
  /** When the server started the attempt. */
  startedAt: string;
  durationMinutes: number;
}

/**
 * Show the live clock of an attempt that runs while its page is closed.
 *
 * @param props The attempt's start and the exam's length.
 * @returns The time left, or that it is over.
 */
export function ExamTimeLeft({ startedAt, durationMinutes }: ExamTimeLeftProps) {
  const { t } = useTranslation();
  const left = useExamClock(startedAt, durationMinutes);
  return (
    <span className={timeIsShort(left) ? "kh-error kh-figures" : "kh-figures"}>
      {left > 0
        ? t("exams.mock.timeLeft", { time: formatClock(left) })
        : t("exams.mock.runner.timeUp")}
    </span>
  );
}
