/**
 * Visual editor of a whole exam template: exam-level facts, rules and collapsible questions
 * (one open at a time, with any invalid question kept open automatically).
 */
import { NumberInput, Stack, UnstyledButton } from "@mantine/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { ExamTemplateSpec, TemplateQuestion } from "../../api/types";
import {
  TEMPLATE_DURATION_MAX,
  TEMPLATE_DURATION_MIN,
  TEMPLATE_ISSUE,
  TEMPLATE_QUESTIONS_MAX,
} from "../../config/exams";
import type { LeaveTemplateField } from "../../hooks/useTemplateIssues";
import { formatPoints } from "../../lib/format";
import {
  inputValue,
  moveItem,
  newQuestion,
  repairSharedRefs,
  toNumber,
} from "../../lib/templateEditor";
import { templateTotalPoints } from "../../lib/templatePoints";
import type { TemplateIssue } from "../../lib/templateValidation";
import { TemplateIssueList } from "./TemplateIssueList";
import { TemplateQuestionCard } from "./TemplateQuestionCard";
import { TemplateRulesEditor } from "./TemplateRulesEditor";

interface TemplateEditorProps {
  spec: ExamTemplateSpec;
  issues: readonly TemplateIssue[];
  /** Start with the first question open, for a template with nothing filled in yet. */
  firstOpen: boolean;
  onChange: (spec: ExamTemplateSpec) => void;
  onLeaveField: LeaveTemplateField;
}

/**
 * Edit the template as a form. Questions collapse to one-line summaries with one open at a
 * time, while questions with validation issues stay open so no error is hidden.
 *
 * @param props The draft, its issues and its handlers.
 * @returns The editor.
 */
export function TemplateEditor(props: TemplateEditorProps) {
  const { spec, issues, onChange, onLeaveField } = props;
  const { t } = useTranslation();
  const { questions } = spec;
  const [openId, setOpenId] = useState<string | null>(props.firstOpen ? questions[0].id : null);

  /** Set the questions, dropping shared-stimulus links a move or removal broke. */
  const setQuestions = (next: TemplateQuestion[]) =>
    onChange({ ...spec, questions: repairSharedRefs(next) });

  return (
    <Stack gap="lg">
      <div className="kh-template-bar">
        <NumberInput
          label={t("exams.editor.duration")}
          dir="auto"
          min={TEMPLATE_DURATION_MIN}
          max={TEMPLATE_DURATION_MAX}
          allowDecimal={false}
          className="kh-template-short"
          value={inputValue(spec.duration_minutes)}
          onChange={(value) => onChange({ ...spec, duration_minutes: toNumber(value) })}
        />
        <NumberInput
          label={t("exams.editor.cap")}
          dir="auto"
          min={0}
          className="kh-template-short"
          value={inputValue(spec.cap_points)}
          onChange={(value) => onChange({ ...spec, cap_points: toNumber(value) })}
        />
        <div>
          <p className="kh-field-label">{t("exams.editor.total")}</p>
          <p className="kh-template-total" data-testid="template-total">
            <span className="kh-num">{formatPoints(templateTotalPoints(spec))}</span>
          </p>
        </div>
      </div>
      <TemplateIssueList issues={issues.filter((issue) => issue.questionId === undefined)} />
      <TemplateRulesEditor
        rules={spec.rules ?? []}
        markEmpty={issues.some((issue) => issue.code === TEMPLATE_ISSUE.RULE_EMPTY)}
        onLeaveRule={() => onLeaveField(TEMPLATE_ISSUE.RULE_EMPTY)}
        onChange={(rules) => onChange({ ...spec, rules })}
      />
      <h2 className="kh-eyebrow">{t("exams.editor.questions")}</h2>
      {questions.map((question, index) => {
        const questionIssues = issues.filter((issue) => issue.questionId === question.id);
        const hasIssues = questionIssues.length > 0;
        const expanded = hasIssues || openId === question.id;
        return (
          <TemplateQuestionCard
            key={question.id}
            question={question}
            number={index + 1}
            earlier={questions.slice(0, index)}
            issues={questionIssues}
            expanded={expanded}
            hasIssues={hasIssues}
            isLast={index === questions.length - 1}
            onToggle={() => {
              if (!hasIssues)
                setOpenId((current) => (current === question.id ? null : question.id));
            }}
            onChange={(next) => {
              // Keep the question open if this edit resolves its last validation issue.
              setOpenId(question.id);
              setQuestions(questions.map((q, i) => (i === index ? next : q)));
            }}
            onLeaveField={(code, partId) => onLeaveField(code, question.id, partId)}
            onMove={(offset) => setQuestions(moveItem(questions, index, index + offset))}
            onRemove={
              questions.length > 1
                ? () => setQuestions(questions.filter((_, i) => i !== index))
                : null
            }
          />
        );
      })}
      {questions.length < TEMPLATE_QUESTIONS_MAX && (
        <UnstyledButton
          className="kh-text-action kh-self-start"
          onClick={() => {
            const added = newQuestion(questions);
            setQuestions([...questions, added]);
            setOpenId(added.id);
          }}
        >
          {t("exams.editor.addQuestion")}
        </UnstyledButton>
      )}
    </Stack>
  );
}
