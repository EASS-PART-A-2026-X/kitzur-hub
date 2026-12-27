/**
 * One part of a template question, with its one level of sub-parts.
 */
import { Group, NumberInput, Select, Textarea, TextInput, UnstyledButton } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { StimulusKindValues } from "../../api/generated";
import type { TemplatePart } from "../../api/types";
import {
  MAX_SUB_PARTS,
  PART_LABEL_MAX,
  PART_POINTS_MAX,
  TEMPLATE_ISSUE,
  TEMPLATE_PATTERN_MAX,
} from "../../config/exams";
import { formatPoints } from "../../lib/format";
import { isStimulusKind } from "../../lib/guards";
import { addSubPart, inputValue, removeSubPart, toNumber } from "../../lib/templateEditor";
import { subPartSum } from "../../lib/templatePoints";
import type { TemplateIssue } from "../../lib/templateValidation";
import { TemplateAnswerFields } from "./TemplateAnswerFields";

interface TemplatePartRowProps {
  part: TemplatePart;
  /** Every part id of the question, so a new sub-part gets a fresh one. */
  taken: readonly string[];
  /** True for a sub-part, which cannot have sub-parts of its own. */
  nested?: boolean;
  /** The question's problems on screen. */
  issues: readonly TemplateIssue[];
  /** Called when the student leaves the description of this part or of a sub-part. */
  onLeavePattern: (partId: string) => void;
  onChange: (part: TemplatePart) => void;
  onRemove: (() => void) | null;
}

/**
 * Edit a part: label, points, what it tests, its stimulus kind and how it is answered. A part
 * with sub-parts is answered through them, so it shows their points sum instead.
 *
 * @param props The part, its context and its handlers; `onRemove` is null for the last part.
 * @returns The part row.
 */
export function TemplatePartRow({
  part,
  taken,
  nested = false,
  issues,
  onLeavePattern,
  onChange,
  onRemove,
}: TemplatePartRowProps) {
  const { t } = useTranslation();
  const subs = part.sub_parts ?? [];
  const sum = subPartSum(part);
  /** Replace one sub-part. */
  const setSub = (index: number, sub: TemplatePart) =>
    onChange({ ...part, sub_parts: subs.map((s, i) => (i === index ? sub : s)) });

  return (
    <div className={nested ? "kh-template-part kh-template-sub" : "kh-template-part"}>
      <div className="kh-template-fields">
        <TextInput
          label={t("exams.editor.label")}
          dir="auto"
          maxLength={PART_LABEL_MAX}
          className="kh-template-short"
          value={part.label}
          onChange={(event) => onChange({ ...part, label: event.currentTarget.value })}
        />
        <NumberInput
          label={t("exams.editor.points")}
          dir="auto"
          min={0}
          max={PART_POINTS_MAX}
          className="kh-template-short"
          value={inputValue(part.points)}
          onChange={(value) => onChange({ ...part, points: toNumber(value) })}
        />
        <Select
          label={t("exams.editor.stimulusKind")}
          clearable
          value={part.stimulus_kind ?? null}
          data={StimulusKindValues.map((kind) => ({
            value: kind,
            label: t(`exams.stimulusKinds.${kind}`),
          }))}
          onChange={(value) =>
            onChange({ ...part, stimulus_kind: isStimulusKind(value) ? value : null })
          }
        />
        {sum === null && <TemplateAnswerFields part={part} onChange={onChange} />}
      </div>
      <Textarea
        label={t("exams.editor.pattern")}
        dir="auto"
        maxLength={TEMPLATE_PATTERN_MAX}
        value={part.pattern}
        error={issues.some(
          (issue) => issue.partId === part.id && issue.code === TEMPLATE_ISSUE.PATTERN_REQUIRED,
        )}
        onBlur={() => onLeavePattern(part.id)}
        onChange={(event) => onChange({ ...part, pattern: event.currentTarget.value })}
      />
      {sum !== null && (
        <p className="kh-muted kh-small kh-figures">
          {t("exams.editor.subPartSum", { sum: formatPoints(sum) })}
        </p>
      )}
      {subs.map((sub, index) => (
        <TemplatePartRow
          key={sub.id}
          part={sub}
          taken={taken}
          nested
          issues={issues}
          onLeavePattern={onLeavePattern}
          onChange={(next) => setSub(index, next)}
          onRemove={() => onChange(removeSubPart(part, index))}
        />
      ))}
      <Group gap="md">
        {!nested && subs.length < MAX_SUB_PARTS && (
          <UnstyledButton
            className="kh-text-action"
            onClick={() => onChange(addSubPart(part, taken))}
          >
            {t("exams.editor.addSubPart")}
          </UnstyledButton>
        )}
        {onRemove && (
          <UnstyledButton
            className="kh-text-action"
            aria-label={t("exams.editor.removePart", { label: part.label })}
            onClick={onRemove}
          >
            {t("common.delete")}
          </UnstyledButton>
        )}
      </Group>
    </div>
  );
}
