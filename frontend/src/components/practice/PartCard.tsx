/**
 * One part of a question: its label, prompt and points, the input for its answer type, and
 * after checking, how it scored. A part with sub-parts shows them in order instead.
 */
import { Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { ANSWER_TYPE } from "../../api/generated";
import type { GradingProblem, PartResult, PracticePart } from "../../api/types";
import { formatPoints } from "../../lib/format";
import { EMPTY_DRAFT, type PartDraft } from "../../lib/practice";
import { dirOf } from "../../lib/text";
import { FormulaText } from "../FormulaText";
import { ChoiceInput } from "./ChoiceInput";
import { FinalInput } from "./FinalInput";
import { PartRewatch } from "./PartRewatch";
import { RubricCheck } from "./RubricCheck";

interface PartCardProps {
  part: PracticePart;
  drafts: Record<string, PartDraft>;
  /** Results by part id once checked, or null before. */
  results: Record<string, PartResult> | null;
  /** The parts the server could not grade and why; empty when it could read every answer. */
  problems: readonly GradingProblem[];
  /** Locks choice and final inputs (sending, or already checked). */
  disabled: boolean;
  /** Locks rubric ticks (saving, or already saved). */
  ticksLocked: boolean;
  onDraft: (partId: string, change: Partial<PartDraft>) => void;
  /** Called when the student leaves a typed answer. */
  onAnswerBlur?: () => void;
  /** What a rubric part says before its result; the practice reminder when not given. */
  rubricNote?: string;
  /** When given, a checked part links to where it is taught (mock exams link per part instead). */
  rewatchCourseId?: number;
}

/**
 * The answer input that fits a leaf part.
 *
 * @param props See PartCardProps, plus the part's grading error text.
 * @returns The input, or nothing for an unknown answer type.
 */
function PartInput({
  part,
  drafts,
  results,
  error,
  disabled,
  ticksLocked,
  onDraft,
  onAnswerBlur,
  rubricNote,
}: PartCardProps & { error: string | null }) {
  const draft = drafts[part.id] ?? EMPTY_DRAFT;
  const result = results?.[part.id] ?? null;
  switch (part.answer_type) {
    case ANSWER_TYPE.CHOICE:
      return (
        <ChoiceInput
          partId={part.id}
          options={part.options ?? []}
          chosen={draft.chosen}
          result={result}
          disabled={disabled}
          onChoose={(chosen) => onDraft(part.id, { chosen })}
        />
      );
    case ANSWER_TYPE.FINAL:
      return part.final_format ? (
        <FinalInput
          format={part.final_format}
          value={draft.value}
          result={result}
          error={error}
          disabled={disabled}
          onChange={(value) => onDraft(part.id, { value })}
          onBlur={onAnswerBlur}
        />
      ) : null;
    case ANSWER_TYPE.RUBRIC: {
      // Read the caller's draft when supplied (supports optimistic mock-exam toggles); fall back
      // to server ticks when reviewing a saved practice attempt with no local draft.
      const hasDraft = part.id in drafts;
      const currentTicked = result?.answered && !hasDraft ? (result.ticked ?? []) : draft.ticked;
      return (
        <RubricCheck
          result={result}
          ticked={currentTicked}
          disabled={ticksLocked}
          note={rubricNote}
          onToggle={(itemId) =>
            onDraft(part.id, {
              ticked: currentTicked.includes(itemId)
                ? currentTicked.filter((id) => id !== itemId)
                : [...currentTicked, itemId],
            })
          }
        />
      );
    }
    default:
      return null;
  }
}

/**
 * How a checked leaf part scored, and its explanation.
 *
 * @param props The part's result.
 * @returns The outcome line.
 */
function PartOutcome({ result }: { result: PartResult }) {
  const { t } = useTranslation();
  // A rubric part is graded only once the student ticks it, so until then it is not "wrong".
  const awaiting = result.answer_type === ANSWER_TYPE.RUBRIC && !result.answered;
  const verdict = !result.counted
    ? t("practice.notCounted")
    : awaiting
      ? t("practice.awaitingRubric")
      : result.correct
        ? t("practice.right")
        : t("practice.wrong");
  // A part left out by choose_k is neither right nor wrong for the score, so it stays neutral.
  const tone = !result.counted || awaiting ? "kh-muted" : result.correct ? "" : "kh-error";
  return (
    <>
      <Text size="sm" className={`kh-figures ${tone}`.trim()}>
        {t("practice.outcome", {
          verdict,
          earned: formatPoints(result.earned),
          points: formatPoints(result.points),
        })}
      </Text>
      {result.explanation && (
        <Text className="kh-answer" dir={dirOf(result.explanation)}>
          <FormulaText>{result.explanation}</FormulaText>
        </Text>
      )}
    </>
  );
}

/**
 * A part block, recursing once into sub-parts.
 *
 * @param props See PartCardProps.
 * @returns The part.
 */
export function PartCard(props: PartCardProps) {
  const { t } = useTranslation();
  const { part, results, rewatchCourseId } = props;
  const result = results?.[part.id];
  const problem = props.problems.find((item) => item.part_id === part.id);
  const error = problem ? t(`practice.gradingError.${problem.code}`) : null;
  return (
    <section className="kh-part" aria-label={t("practice.partLabel", { label: part.label })}>
      <header className="kh-part-head">
        <span className="kh-part-label">{part.label}</span>
        {part.prompt && (
          <Text fw={500} dir={dirOf(part.prompt)} className="kh-part-prompt">
            <FormulaText>{part.prompt}</FormulaText>
          </Text>
        )}
        <span className="kh-figures kh-muted">
          {t("practice.points", { points: formatPoints(part.points) })}
        </span>
      </header>
      {part.sub_parts?.length ? (
        <div className="kh-sub-parts">
          {part.sub_parts.map((sub) => (
            <PartCard key={sub.id} {...props} part={sub} />
          ))}
        </div>
      ) : (
        <>
          <PartInput {...props} error={error} />
          {error && part.answer_type !== ANSWER_TYPE.FINAL && (
            <Text size="sm" className="kh-error" role="alert">
              {error}
            </Text>
          )}
          {/* Only after checking, so the lecture moment never hints at the answer. */}
          {result && (
            <div className="kh-part-feedback" data-practice-feedback>
              <PartOutcome result={result} />
              {rewatchCourseId !== undefined && (
                <PartRewatch
                  courseId={rewatchCourseId}
                  grounding={result.grounding ?? part.grounding}
                />
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
