/**
 * Days left until the course exam, or a prompt to set the exam date.
 */
import { UnstyledButton } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { daysUntil, formatNumericDate } from "../lib/dates";

interface ExamCountdownProps {
  /** Exam date ("YYYY-MM-DD"), or null when none is set yet. */
  examDate: string | null | undefined;
  /** Open the course form to set the date. */
  onSetDate: () => void;
}

/**
 * Show the big day count with the exam date, or explain that there is no date yet.
 *
 * @param props The exam date and the "set date" action.
 * @returns The countdown region.
 */
export function ExamCountdown({ examDate, onSetDate }: ExamCountdownProps) {
  const { t } = useTranslation();

  if (!examDate) {
    return (
      <section className="kh-countdown" aria-label={t("desk.countdown")}>
        <span className="kh-countdown-label">
          <span>{t("desk.noExamDate")}</span>
          <UnstyledButton className="kh-text-link" onClick={onSetDate}>
            {t("desk.setExamDate")}
          </UnstyledButton>
        </span>
      </section>
    );
  }

  const days = daysUntil(examDate);
  return (
    <section className="kh-countdown" aria-label={t("desk.countdown")}>
      {days > 0 && <span className="kh-num kh-countdown-number">{days}</span>}
      <span className="kh-countdown-label">
        <span>
          {days > 0
            ? t("desk.daysToExam", { count: days })
            : days === 0
              ? t("desk.examToday")
              : t("desk.examPassed")}
        </span>
        <span className="kh-num kh-muted">{formatNumericDate(examDate, true)}</span>
      </span>
    </section>
  );
}
