/**
 * One template question: one-line collapsible summary header and, when open, topic, counting
 * rule, shared stimulus and parts. Questions with validation issues stay open.
 */
import { Group, UnstyledButton } from "@mantine/core";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { TemplatePart, TemplateQuestion } from "../../api/types";
import { MAX_PARTS, TEMPLATE_ISSUE, type TemplateIssueCode } from "../../config/exams";
import { formatPoints } from "../../lib/format";
import { newQuestionPart, partIds, removePart } from "../../lib/templateEditor";
import { templateQuestionPoints } from "../../lib/templatePoints";
import type { TemplateIssue } from "../../lib/templateValidation";
import { dirOf } from "../../lib/text";
import { TemplateIssueList } from "./TemplateIssueList";
import { TemplatePartRow } from "./TemplatePartRow";
import { TemplateQuestionFields } from "./TemplateQuestionFields";

interface TemplateQuestionCardProps {
  question: TemplateQuestion;
  /** 1-based position. */
  number: number;
  /** Questions before this one, which it may share a stimulus with. */
  earlier: readonly TemplateQuestion[];
  issues: readonly TemplateIssue[];
  expanded: boolean;
  hasIssues: boolean;
  onToggle: () => void;
  onChange: (question: TemplateQuestion) => void;
  /** Called when the student leaves a field that must not stay empty. */
  onLeaveField: (code: TemplateIssueCode, partId?: string) => void;
  onMove: (offset: number) => void;
  onRemove: (() => void) | null;
  isLast: boolean;
}

/**
 * Collapsible question card. Renders a one-line summary when closed; expands to the full
 * question and part fields when opened or when validation issues are present.
 *
 * @param props The question, position, collapse state, issues and handlers.
 * @returns The question card.
 */
export function TemplateQuestionCard(props: TemplateQuestionCardProps) {
  const { question, number, earlier, issues, expanded, hasIssues, onToggle, onChange } = props;
  const { t } = useTranslation();
  const headingId = useId();
  const bodyId = useId();
  const taken = partIds(question);
  const chooseK = question.choose_k != null;
  const topicText = question.topic.trim();
  const partsSummary =
    chooseK && Number.isFinite(question.choose_k)
      ? t("exams.editor.chooseKSummary", { k: question.choose_k, n: question.parts.length })
      : t("exams.editor.partCount", { count: question.parts.length });

  /** Replace one part. */
  const setPart = (index: number, part: TemplatePart) =>
    onChange({ ...question, parts: question.parts.map((p, i) => (i === index ? part : p)) });

  return (
    <section
      className="kh-template-question"
      data-expanded={expanded || undefined}
      aria-labelledby={headingId}
    >
      <header className="kh-template-question-head">
        <UnstyledButton
          type="button"
          className="kh-template-question-toggle"
          aria-expanded={expanded}
          aria-controls={bodyId}
          disabled={hasIssues}
          onClick={onToggle}
        >
          <h3 id={headingId}>{t("exams.editor.question", { n: number })}</h3>
          <span className="kh-muted kh-truncate" dir={topicText ? dirOf(topicText) : undefined}>
            {topicText || t("exams.editor.noTopic")}
          </span>
          <span className="kh-muted kh-small">{partsSummary}</span>
          <span className="kh-muted kh-small kh-figures">
            {t("exams.editor.questionPoints", {
              points: formatPoints(templateQuestionPoints(question)),
            })}
          </span>
          {hasIssues && (
            <span className="kh-tag kh-error">
              {t("exams.editor.issueBadge", { count: issues.length })}
            </span>
          )}
        </UnstyledButton>
      </header>
      {expanded && (
        <div id={bodyId} className="kh-template-question-body">
          <Group gap="md" className="kh-template-actions">
            {number > 1 && (
              <UnstyledButton className="kh-text-action" onClick={() => props.onMove(-1)}>
                {t("exams.editor.moveUp", { n: number })}
              </UnstyledButton>
            )}
            {!props.isLast && (
              <UnstyledButton className="kh-text-action" onClick={() => props.onMove(1)}>
                {t("exams.editor.moveDown", { n: number })}
              </UnstyledButton>
            )}
            {props.onRemove && (
              <UnstyledButton className="kh-text-action" onClick={props.onRemove}>
                {t("exams.editor.removeQuestion", { n: number })}
              </UnstyledButton>
            )}
          </Group>
          <TemplateQuestionFields
            question={question}
            earlier={earlier}
            markTopic={issues.some((issue) => issue.code === TEMPLATE_ISSUE.TOPIC_REQUIRED)}
            onLeaveTopic={() => props.onLeaveField(TEMPLATE_ISSUE.TOPIC_REQUIRED)}
            onChange={onChange}
          />
          <h4 className="kh-eyebrow">{t("exams.editor.parts")}</h4>
          {question.parts.map((part, index) => (
            <TemplatePartRow
              key={part.id}
              part={part}
              taken={taken}
              issues={issues}
              onLeavePattern={(partId) =>
                props.onLeaveField(TEMPLATE_ISSUE.PATTERN_REQUIRED, partId)
              }
              onChange={(next) => setPart(index, next)}
              onRemove={
                question.parts.length > 1 ? () => onChange(removePart(question, index)) : null
              }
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
        </div>
      )}
    </section>
  );
}
