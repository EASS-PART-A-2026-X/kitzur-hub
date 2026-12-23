/**
 * One practice question: stem, stimuli and parts, checked as a whole by the server. Rubric
 * parts are ticked in a second step, after the result has shown their model solutions.
 */
import { Button, Stack, Text } from "@mantine/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { CHOICE_MODE, QUESTION_SOURCE } from "../../api/generated";
import type {
  AttemptResult,
  GradingProblem,
  PartAnswer,
  PartResult,
  PracticeQuestion,
  RubricAnswer,
} from "../../api/types";
import { formatPoints } from "../../lib/format";
import {
  collectAnswers,
  collectTicks,
  EMPTY_DRAFT,
  type PartDraft,
  rubricParts,
} from "../../lib/practice";
import { dirOf } from "../../lib/text";
import { FormulaText } from "../FormulaText";
import { PartCard } from "./PartCard";
import { StimulusView } from "./StimulusView";

interface QuestionCardProps {
  question: PracticeQuestion;
  /** The graded attempt once checked, or null before. */
  result: AttemptResult | null;
  /** True while the answers are being sent. */
  sending: boolean;
  /** True while the rubric ticks are being saved. */
  savingTicks: boolean;
  /** The part the server could not grade and why, or null. */
  problem: GradingProblem | null;
  onSubmit: (answers: PartAnswer[]) => void;
  onSaveTicks: (ticks: RubricAnswer[]) => void;
  /** Called on every edit, so a stale grading error is cleared. */
  onEdit: () => void;
}

/**
 * Render the question, keep the student's drafts per part, send them on "check", then let the
 * student tick and save the rubric of each rubric part.
 *
 * @param props The question, its result, the grading problem and the handlers.
 * @returns The question block.
 */
export function QuestionCard({
  question,
  result,
  sending,
  savingTicks,
  problem,
  onSubmit,
  onSaveTicks,
  onEdit,
}: QuestionCardProps) {
  const { t } = useTranslation();
  const [drafts, setDrafts] = useState<Record<string, PartDraft>>({});
  const answers = collectAnswers(question.parts, drafts);
  const rubrics = rubricParts(question.parts);
  const results: Record<string, PartResult> | null = result
    ? Object.fromEntries(result.part_results.map((part) => [part.part_id, part]))
    : null;
  const ticksSaved = rubrics.every((part) => results?.[part.id]?.answered);

  /**
   * Merge a change into one part's draft.
   *
   * @param partId The leaf part.
   * @param change The fields that changed.
   */
  const updateDraft = (partId: string, change: Partial<PartDraft>) => {
    onEdit();
    setDrafts((all) => ({ ...all, [partId]: { ...(all[partId] ?? EMPTY_DRAFT), ...change } }));
  };

  return (
    <Stack mt="md" gap="lg">
      <div>
        <div className="kh-question-meta">
          {question.topic && (
            <Text size="sm" className="kh-muted" dir={dirOf(question.topic)}>
              {question.topic}
            </Text>
          )}
          {/* A hand-written question needs no origin note; generated ones say where they came from. */}
          {question.source !== QUESTION_SOURCE.MANUAL && (
            <span className="kh-tag">{t(`practice.sources.${question.source}`)}</span>
          )}
        </div>
        <Text fw={600} size="xl" dir={dirOf(question.prompt)}>
          <FormulaText>{question.prompt}</FormulaText>
        </Text>
        <Text size="sm" className="kh-figures kh-muted">
          {question.choice_mode === CHOICE_MODE.CHOOSE_K
            ? t("practice.chooseK", {
                k: question.choose_k ?? question.parts.length,
                n: question.parts.length,
              })
            : t("practice.points", { points: formatPoints(question.points) })}
        </Text>
      </div>
      {question.stimuli.length > 0 && (
        <div className="kh-stimuli">
          {question.stimuli.map((stimulus) => (
            <StimulusView key={stimulus.id} stimulus={stimulus} />
          ))}
        </div>
      )}
      {question.parts.map((part) => (
        <PartCard
          key={part.id}
          part={part}
          drafts={drafts}
          results={results}
          problem={problem}
          disabled={result !== null || sending}
          ticksLocked={ticksSaved || savingTicks}
          onDraft={updateDraft}
          rewatchCourseId={question.course_id}
        />
      ))}
      {result && !ticksSaved && (
        <Button
          className="kh-self-start"
          loading={savingTicks}
          onClick={() => onSaveTicks(collectTicks(question.parts, drafts))}
        >
          {t("practice.saveRubric")}
        </Button>
      )}
      {result ? (
        <Text size="lg" fw={600} className={result.correct ? "kh-figures" : "kh-figures kh-error"}>
          {t("practice.questionScore", {
            earned: formatPoints(result.earned_points),
            max: formatPoints(result.max_points),
          })}
        </Text>
      ) : (
        <Button
          className="kh-self-start"
          // A question of rubric parts only is submitted empty: that opens its model solutions.
          disabled={answers.length === 0 && rubrics.length === 0}
          loading={sending}
          onClick={() => onSubmit(answers)}
        >
          {t("practice.check")}
        </Button>
      )}
    </Stack>
  );
}
