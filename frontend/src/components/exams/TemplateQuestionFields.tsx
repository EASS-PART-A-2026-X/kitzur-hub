/**
 * Question-level fields of an exam template question: topic, counting mode, choose-k count
 * and shared-stimulus link.
 */
import { NumberInput, SegmentedControl, Select, TextInput } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { CHOICE_MODE } from "../../api/generated";
import type { TemplateQuestion } from "../../api/types";
import { CHOOSE_K_MIN_PARTS, TOPIC_MAX } from "../../config/exams";
import { inputValue, toNumber } from "../../lib/templateEditor";

interface TemplateQuestionFieldsProps {
  question: TemplateQuestion;
  /** Questions before this one, which it may share a stimulus with. */
  earlier: readonly TemplateQuestion[];
  /** Mark the topic as missing. */
  markTopic: boolean;
  onLeaveTopic: () => void;
  onChange: (question: TemplateQuestion) => void;
}

/**
 * Edit one template question's topic, counting rule, k value and shared stimulus reference.
 *
 * @param props The question, earlier questions, topic mark and handlers.
 * @returns The fields grid.
 */
export function TemplateQuestionFields({
  question,
  earlier,
  markTopic,
  onLeaveTopic,
  onChange,
}: TemplateQuestionFieldsProps) {
  const { t } = useTranslation();
  const chooseK = question.choose_k != null;

  return (
    <div className="kh-template-fields">
      <TextInput
        label={t("exams.editor.topic")}
        dir="auto"
        maxLength={TOPIC_MAX}
        value={question.topic}
        error={markTopic}
        onBlur={onLeaveTopic}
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
  );
}
