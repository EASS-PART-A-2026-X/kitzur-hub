/**
 * How a template leaf part is answered: answer type, final format and solver.
 */
import { Select } from "@mantine/core";
import { useTranslation } from "react-i18next";
import {
  ANSWER_TYPE,
  AnswerTypeValues,
  FinalFormatValues,
  SOLVER_KIND,
  SolverKindValues,
} from "../../api/generated";
import type { TemplatePart } from "../../api/types";
import { isAnswerType, isFinalFormat, isSolverKind } from "../../lib/guards";
import { withAnswerType, withSolver } from "../../lib/templateEditor";

interface TemplateAnswerFieldsProps {
  part: TemplatePart;
  onChange: (part: TemplatePart) => void;
}

/**
 * Answer type, then for a final answer its format and solver. A solver fixes the format,
 * so the format is locked while one is chosen.
 *
 * @param props The leaf part and its change handler.
 * @returns The answer inputs.
 */
export function TemplateAnswerFields({ part, onChange }: TemplateAnswerFieldsProps) {
  const { t } = useTranslation();
  const final = part.answer_type === ANSWER_TYPE.FINAL;
  const solved = part.solver_kind !== SOLVER_KIND.NONE;
  return (
    <>
      <Select
        label={t("exams.editor.answerType")}
        allowDeselect={false}
        value={part.answer_type ?? null}
        data={AnswerTypeValues.map((type) => ({ value: type, label: t(`practice.types.${type}`) }))}
        onChange={(value) => isAnswerType(value) && onChange(withAnswerType(part, value))}
      />
      {final && (
        <Select
          label={t("exams.editor.solver")}
          allowDeselect={false}
          value={part.solver_kind}
          data={SolverKindValues.map((kind) => ({
            value: kind,
            label: t(`exams.solvers.${kind}`),
          }))}
          onChange={(value) => isSolverKind(value) && onChange(withSolver(part, value))}
        />
      )}
      {final && (
        <Select
          label={t("exams.editor.finalFormat")}
          allowDeselect={false}
          disabled={solved}
          value={part.final_format ?? null}
          data={FinalFormatValues.map((format) => ({
            value: format,
            label: t(`exams.finalFormats.${format}`),
          }))}
          onChange={(value) => isFinalFormat(value) && onChange({ ...part, final_format: value })}
        />
      )}
    </>
  );
}
