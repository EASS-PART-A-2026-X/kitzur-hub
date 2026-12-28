/**
 * Scalable per-lecture question bank list on the Practice hub, with 1-click practice or creation.
 */
import { UnstyledButton } from "@mantine/core";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { ANSWER_TYPE, AnswerTypeValues } from "../../api/generated";
import type { AnswerType, Lecture, PracticeLectureCount } from "../../api/types";
import { courseOnlyCounts, type QuestionCounts, questionCounts } from "../../lib/practiceCounts";
import { dirOf } from "../../lib/text";

/** Separator between summary items in a bank row's metadata line. */
const META_SEP = " · ";

/** Explicit pluralized locale key per answer type, statically checked against `he.ts`. */
const BANK_TYPE_KEY: Record<
  AnswerType,
  | "practice.hub.bankTypeCounts.choice"
  | "practice.hub.bankTypeCounts.final"
  | "practice.hub.bankTypeCounts.rubric"
> = {
  [ANSWER_TYPE.CHOICE]: "practice.hub.bankTypeCounts.choice",
  [ANSWER_TYPE.FINAL]: "practice.hub.bankTypeCounts.final",
  [ANSWER_TYPE.RUBRIC]: "practice.hub.bankTypeCounts.rubric",
};

interface PracticeLectureBankProps {
  lectures: Lecture[];
  counts: PracticeLectureCount[];
  onPracticeLecture: (lectureId: number) => void;
  onCreateForLecture: (lectureId: number) => void;
  onPracticeGeneral: () => void;
}

/**
 * List every lecture of the course with its question counts and answer-type breakdown, plus a
 * row for unattached course questions when present.
 *
 * @param props Course lectures, per-lecture counts and row action handlers.
 * @returns The bank section, or null when there are neither lectures nor general questions.
 */
export function PracticeLectureBank({
  lectures,
  counts,
  onPracticeLecture,
  onCreateForLecture,
  onPracticeGeneral,
}: PracticeLectureBankProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const general = courseOnlyCounts(counts);

  if (lectures.length === 0 && general.questions === 0) return null;

  /**
   * Build the count and non-zero answer-type summary for a bank row.
   *
   * @param item Counts of one lecture or of general course questions.
   * @returns A concise Hebrew metadata line.
   */
  const breakdownOf = (item: QuestionCounts): string => {
    const parts = [t("practice.optionCount", { count: item.questions })];
    for (const type of AnswerTypeValues) {
      const count = item.byType[type];
      if (count > 0) {
        parts.push(t(BANK_TYPE_KEY[type], { count }));
      }
    }
    return parts.join(META_SEP);
  };

  return (
    <section className="kh-bank" aria-labelledby={headingId}>
      <h2 id={headingId} className="kh-bank-heading">
        {t("practice.hub.bankHeading")}
      </h2>
      <ul className="kh-bank-list">
        {lectures.map((lecture) => {
          const item = questionCounts(counts, lecture.id);
          const hasQuestions = item.questions > 0;
          const hasTranscript = lecture.segment_count > 0;
          return (
            <li key={lecture.id} className="kh-bank-row">
              <div className="kh-bank-info">
                <span className="kh-bank-title">
                  <bdi dir={dirOf(lecture.title)}>{lecture.title}</bdi>
                </span>
                <span className="kh-bank-meta kh-figures">
                  {hasQuestions
                    ? breakdownOf(item)
                    : t(
                        hasTranscript
                          ? "practice.hub.bankNoQuestionsTranscript"
                          : "practice.hub.bankNoQuestionsNoTranscript",
                      )}
                </span>
              </div>
              {hasQuestions ? (
                <UnstyledButton
                  className="kh-text-action kh-bank-action"
                  onClick={() => onPracticeLecture(lecture.id)}
                >
                  {t("practice.hub.bankPractice")}
                </UnstyledButton>
              ) : (
                hasTranscript && (
                  <UnstyledButton
                    className="kh-text-action kh-bank-action kh-bank-action-accent"
                    onClick={() => onCreateForLecture(lecture.id)}
                  >
                    {t("practice.hub.bankCreate")}
                  </UnstyledButton>
                )
              )}
            </li>
          );
        })}

        {general.questions > 0 && (
          <li className="kh-bank-row">
            <div className="kh-bank-info">
              <span className="kh-bank-title">{t("practice.hub.bankGeneral")}</span>
              <span className="kh-bank-meta kh-figures">{breakdownOf(general)}</span>
            </div>
            <UnstyledButton className="kh-text-action kh-bank-action" onClick={onPracticeGeneral}>
              {t("practice.hub.bankPracticeGeneral")}
            </UnstyledButton>
          </li>
        )}
      </ul>
    </section>
  );
}
