/**
 * One template question: topic, counting rule, shared stimulus and its parts.
 */
import {
  Group,
  NumberInput,
  SegmentedControl,
  Select,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { CHOICE_MODE } from "../../api/generated";
import type { TemplatePart, TemplateQuestion } from "../../api/types";
import { CHOOSE_K_MIN_PARTS, MAX_PARTS, TOPIC_MAX } from "../../config/exams";
import {
  inputValue,
  newQuestionPart,
  partIds,
  removePart,
  toNumber,
} from "../../lib/templateEditor";
import { templateQuestionPoints } from "../../lib/templatePoints";
import type { TemplateIssue } from "../../lib/templateValidation";
import { TemplateIssueList } from "./TemplateIssueList";
import { TemplatePartRow } from "./TemplatePartRow";

interface TemplateQuestionCardProps {
  question: TemplateQuestion;
  /** 1-based position. */
  number: number;
  /** Questions before this one, which it may share a stimulus with. */
  earlier: readonly TemplateQuestion[];
  issues: readonly TemplateIssue[];
  onChange: (question: TemplateQuestion) => void;
  onMove: (offset: number) => void;
  onRemove: (() => void) | null;
  isLast: boolean;
}

/**
 * Edit one question. "Choose k" asks for k of its parts; the question is worth its k largest,
 * so it needs at least two parts.
 *
 * @param props The question, its position, earlier questions, issues and handlers.
 * @returns The question card.
 */
export function TemplateQuestionCard({
  question,
  number,
  earlier,
  issues,
  onChange,
  onMove,
  onRemove,
  isLast,
}: TemplateQuestionCardProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const taken = partIds(question);
  const chooseK = question.choose_k != null;
  /** Replace one part. */
  const setPart = (index: number, part: TemplatePart) =>
    onChange({ ...question, parts: question.parts.map((p, i) => (i === index ? part : p)) });

  return (
    <section className="kh-template-question" aria-labelledby={headingId}>
      <header className="kh-template-question-head">
        <h3 id={headingId}>{t("exams.editor.question", { n: number })}</h3>
        <span className="kh-muted kh-small">
          {t("exams.editor.questionPoints", { points: templateQuestionPoints(question) })}
        </span>
        <Group gap="md" className="kh-template-actions">
          {number > 1 && (
            <UnstyledButton className="kh-text-action" onClick={() => onMove(-1)}>
              {t("exams.editor.moveUp", { n: number })}
            </UnstyledButton>
          )}
          {!isLast && (
            <UnstyledButton className="kh-text-action" onClick={() => onMove(1)}>
              {t("exams.editor.moveDown", { n: number })}
            </UnstyledButton>
          )}
          {onRemove && (
            <UnstyledButton className="kh-text-action" onClick={onRemove}>
              {t("exams.editor.removeQuestion", { n: number })}
            </UnstyledButton>
          )}
        </Group>
      </header>
      <div className="kh-template-fields">
        <TextInput
          label={t("exams.editor.topic")}
          dir="auto"
          maxLength={TOPIC_MAX}
          value={question.topic}
          onChange={(event) => onChange({ ...question, topic: event.currentTarget.value })}
        />
        <div>
          <p className="kh-field-label">{t("exams.editor.counting")}</p>
          <SegmentedControl
            aria-label={t("exams.editor.counting")}
            value={chooseK ? CHOICE_MODE.CHOOSE_K : CHOICE_MODE.MANDATORY}
            data={[
              { value: CHOICE_MODE.MANDATORY, label: t("exams.editor.mandatory") },
              {
                value: CHOICE_MODE.CHOOSE_K,
                label: t("exams.editor.chooseK"),
                disabled: question.parts.length < CHOOSE_K_MIN_PARTS,
              },
            ]}
            onChange={(mode) =>
              onChange({
                ...question,
                choose_k: mode === CHOICE_MODE.CHOOSE_K ? question.parts.length - 1 : null,
              })
            }
          />
        </div>
        {chooseK && (
          <NumberInput
            label={t("exams.editor.k")}
            dir="auto"
            min={1}
            className="kh-template-short"
            allowDecimal={false}
            value={inputValue(question.choose_k ?? Number.NaN)}
            onChange={(k) => onChange({ ...question, choose_k: toNumber(k) })}
          />
        )}
        {earlier.length > 0 && (
          <Select
            label={t("exams.editor.sharesWith")}
            clearable
            value={question.shares_stimulus_with ?? null}
            data={earlier.map((q, index) => ({
              value: q.id,
              label: t("exams.editor.sharesOption", { n: index + 1, topic: q.topic }),
            }))}
            onChange={(ref) => onChange({ ...question, shares_stimulus_with: ref })}
          />
        )}
      </div>
      <h4 className="kh-eyebrow">{t("exams.editor.parts")}</h4>
      {question.parts.map((part, index) => (
        <TemplatePartRow
          key={part.id}
          part={part}
          taken={taken}
          onChange={(next) => setPart(index, next)}
          onRemove={question.parts.length > 1 ? () => onChange(removePart(question, index)) : null}
        />
      ))}
      {question.parts.length < MAX_PARTS && (
        <UnstyledButton
          className="kh-text-action kh-self-start"
          onClick={() =>
            onChange({ ...question, parts: [...question.parts, newQuestionPart(question)] })
          }
        >
          {t("exams.editor.addPart")}
        </UnstyledButton>
      )}
      <TemplateIssueList issues={issues} />
    </section>
  );
}
