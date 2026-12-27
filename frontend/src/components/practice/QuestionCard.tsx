/**
 * One practice question: stem, stimuli and parts, checked as a whole by the server. Rubric
 * parts are ticked in a second step, after the result has shown their model solutions.
 */
import { Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { CHOICE_MODE, QUESTION_SOURCE } from "../../api/generated";
import type { AttemptResult, GradingProblem, PartResult, PracticeQuestion } from "../../api/types";
import { formatPoints } from "../../lib/format";
import { type PartDraft, rubricParts } from "../../lib/practice";
import { dirOf } from "../../lib/text";
import { FormulaText } from "../FormulaText";
import { PartCard } from "./PartCard";
import { StimulusView } from "./StimulusView";

interface QuestionCardProps {
  question: PracticeQuestion;
  /** What the student entered, by part id. */
  drafts: Record<string, PartDraft>;
  /** The graded attempt once checked, or null before. */
  result: AttemptResult | null;
  /** True while the answers are being sent. */
  sending: boolean;
  /** True while the rubric ticks are being saved. */
  savingTicks: boolean;
  /** The part the server could not grade and why, or null. */
  problem: GradingProblem | null;
  onDraft: (partId: string, change: Partial<PartDraft>) => void;
}

/**
 * Render the question, its stimuli and parts, and its score once graded. Check and Save Rubric
 * live in the session's fixed bottom bar.
 *
 * @param props The question, drafts, result, problem and draft handler.
 * @returns The question block.
 */
export function QuestionCard({
  question,
  drafts,
  result,
  sending,
  savingTicks,
  problem,
  onDraft,
}: QuestionCardProps) {
  const { t } = useTranslation();
  const rubrics = rubricParts(question.parts);
  const results: Record<string, PartResult> | null = result
    ? Object.fromEntries(result.part_results.map((part) => [part.part_id, part]))
    : null;
  const ticksSaved = rubrics.every((part) => results?.[part.id]?.answered);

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
          problems={problem ? [problem] : []}
          disabled={result !== null || sending}
          ticksLocked={ticksSaved || savingTicks}
          onDraft={onDraft}
          rewatchCourseId={question.course_id}
        />
      ))}
      {/* Before the ticks are saved the score would count every rubric part as zero. */}
      {result && ticksSaved && (
        <Text size="lg" fw={600} className={result.correct ? "kh-figures" : "kh-figures kh-error"}>
          {t("practice.questionScore", {
            earned: formatPoints(result.earned_points),
            max: formatPoints(result.max_points),
          })}
        </Text>
      )}
    </Stack>
  );
}
