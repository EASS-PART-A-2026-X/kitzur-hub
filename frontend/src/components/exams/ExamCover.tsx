/**
 * Exam cover page shown before a new attempt begins: facts, answer rules, time-up policy
 * and the start button that creates the attempt and starts the clock.
 */
import { Button, Stack, Text, Title } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { CHOICE_MODE } from "../../api/generated";
import type { MockExamPublic } from "../../api/types";
import { ROUTES } from "../../config/constants";
import { formatPoints } from "../../lib/format";
import { byPosition } from "../../lib/keys";
import { rubricParts } from "../../lib/practice";
import { dirOf } from "../../lib/text";
import { ExamWarnings } from "./ExamWarnings";

interface ExamCoverProps {
  exam: MockExamPublic;
  starting: boolean;
  onStart: () => void;
}

/**
 * Show the exam's rules and structure before the timer starts.
 *
 * @param props The mock exam, pending flag and start handler.
 * @returns The cover page content.
 */
export function ExamCover({ exam, starting, onStart }: ExamCoverProps) {
  const { t } = useTranslation();
  const choiceQuestions = exam.questions.filter(
    (question) => question.choice_mode === CHOICE_MODE.CHOOSE_K && question.choose_k !== null,
  );
  const hasPaperParts = exam.questions.some((question) => rubricParts(question.parts).length > 0);
  const hasRules = exam.rules.length > 0 || choiceQuestions.length > 0 || hasPaperParts;

  return (
    <Stack gap="lg" className="kh-exam-cover">
      <Link className="kh-text-action kh-self-start" to={ROUTES.section(exam.course_id, "exams")}>
        {t("exams.mock.cover.back")}
      </Link>
      <Title order={1} size="h2" dir={dirOf(exam.title)}>
        {exam.title}
      </Title>
      <section className="kh-cover-card" aria-label={exam.title}>
        <p className="kh-facts kh-cover-facts">
          <span>{t("exams.facts.duration", { minutes: exam.duration_minutes })}</span>
          <span>{t("exams.facts.questions", { count: exam.questions.length })}</span>
          <span>{t("exams.mock.facts.cap", { points: formatPoints(exam.cap_points) })}</span>
          {exam.total_points > exam.cap_points && (
            <span className="kh-muted">
              {t("exams.mock.cover.totalPoints", { points: formatPoints(exam.total_points) })}
            </span>
          )}
        </p>

        <div className="kh-cover-section">
          <Title order={2} size="h4">
            {t("exams.mock.cover.rulesTitle")}
          </Title>
          {hasRules ? (
            <ul className="kh-cover-rules">
              {byPosition(exam.rules).map(({ key, value: rule }) => (
                <li key={key}>
                  <Text dir={dirOf(rule)}>{rule}</Text>
                </li>
              ))}
              {choiceQuestions.map((question) => (
                <li key={`choose-${question.id}`}>
                  <Text>
                    {t("exams.mock.cover.chooseKRule", {
                      n: question.position,
                      k: question.choose_k ?? question.parts.length,
                      total: question.parts.length,
                    })}
                  </Text>
                </li>
              ))}
              {hasPaperParts && (
                <li>
                  <Text>{t("exams.mock.cover.paperPartsRule")}</Text>
                </li>
              )}
            </ul>
          ) : (
            <Text className="kh-muted">{t("exams.mock.cover.noRules")}</Text>
          )}
        </div>

        <div className="kh-cover-section">
          <Title order={2} size="h4">
            {t("exams.mock.cover.timeUpTitle")}
          </Title>
          <Text className="kh-muted">{t("exams.mock.cover.timeUpBody")}</Text>
        </div>

        <ExamWarnings warnings={exam.warnings} />

        <div>
          <Button variant="filled" loading={starting} onClick={onStart}>
            {t("exams.mock.cover.startAction")}
          </Button>
        </div>
      </section>
    </Stack>
  );
}
