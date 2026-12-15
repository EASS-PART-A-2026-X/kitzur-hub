/**
 * Pure helpers of the exam template editor: starter values, edits and point math.
 *
 * The point math mirrors contracts/kitzur_contracts/templates.py.
 */
import { ANSWER_TYPE, FINAL_FORMAT, SOLVER_KIND } from "../api/generated";
import type {
  AnswerType,
  ExamTemplateSpec,
  SolverKind,
  TemplatePart,
  TemplateQuestion,
} from "../api/types";
import {
  SOLVER_FINAL_FORMAT,
  TEMPLATE_DEFAULT_CAP,
  TEMPLATE_DEFAULT_DURATION,
  TEMPLATE_DEFAULT_PART_POINTS,
} from "../config/exams";

/** Id prefixes of new questions and parts: `q1`, `p1`, and `p1a` style sub-parts. */
const QUESTION_ID_PREFIX = "q";
const PART_ID_PREFIX = "p";
const SUB_PART_SUFFIXES = "abcdefgh";

/**
 * The first id `<prefix><n>` (n from 1) that is not taken.
 *
 * @param prefix Id prefix.
 * @param taken Ids already in use.
 * @returns A fresh id.
 */
export function nextId(prefix: string, taken: readonly string[]): string {
  let n = 1;
  while (taken.includes(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

/**
 * Every part and sub-part id of a question (the contract keeps them unique per question).
 *
 * @param question A template question.
 * @returns The ids in reading order.
 */
export function partIds(question: TemplateQuestion): string[] {
  return question.parts.flatMap((part) => [part.id, ...(part.sub_parts ?? []).map((s) => s.id)]);
}

/**
 * A new answerable part, open-ended (rubric) until the user picks another answer type.
 *
 * @param id The part's id.
 * @param label The label printed before it, such as "1".
 * @returns The part.
 */
export function newPart(id: string, label: string): TemplatePart {
  return {
    id,
    label,
    points: TEMPLATE_DEFAULT_PART_POINTS,
    pattern: "",
    stimulus_kind: null,
    answer_type: ANSWER_TYPE.RUBRIC,
    final_format: null,
    solver_kind: SOLVER_KIND.NONE,
    sub_parts: [],
  };
}

/**
 * A new top-level part appended to a question.
 *
 * @param question The question it joins.
 * @returns The part, labelled by its position.
 */
export function newQuestionPart(question: TemplateQuestion): TemplatePart {
  return newPart(nextId(PART_ID_PREFIX, partIds(question)), String(question.parts.length + 1));
}

/**
 * A new question appended to a template, with one part.
 *
 * @param questions The template's questions so far.
 * @returns The question.
 */
export function newQuestion(questions: readonly TemplateQuestion[]): TemplateQuestion {
  const id = nextId(
    QUESTION_ID_PREFIX,
    questions.map((q) => q.id),
  );
  return {
    id,
    topic: "",
    choose_k: null,
    shares_stimulus_with: null,
    parts: [newPart(nextId(PART_ID_PREFIX, []), String(1))],
  };
}

/**
 * A starter template for manual creation: a typical exam length and cap, one question.
 *
 * @returns The template.
 */
export function newTemplate(): ExamTemplateSpec {
  return {
    duration_minutes: TEMPLATE_DEFAULT_DURATION,
    cap_points: TEMPLATE_DEFAULT_CAP,
    rules: [],
    questions: [newQuestion([])],
  };
}

/**
 * Add a sub-part. A leaf becomes a container: its first sub-part takes over its answer
 * fields and points, so the container's points still match its sub-parts.
 *
 * @param part The part to extend.
 * @param taken Every part id of the question.
 * @returns The part with one more sub-part.
 */
export function addSubPart(part: TemplatePart, taken: readonly string[]): TemplatePart {
  const subs = part.sub_parts ?? [];
  const suffix = SUB_PART_SUFFIXES.split("").find((s) => !taken.includes(`${part.id}${s}`)) ?? "";
  const id = suffix ? `${part.id}${suffix}` : nextId(`${part.id}_`, taken);
  const label = `${part.label}.${subs.length + 1}`;
  if (subs.length > 0) return { ...part, sub_parts: [...subs, newPart(id, label)] };
  const first: TemplatePart = { ...part, id, label, sub_parts: [] };
  return {
    ...part,
    answer_type: null,
    final_format: null,
    solver_kind: SOLVER_KIND.NONE,
    sub_parts: [first],
  };
}

/**
 * Remove a sub-part. Removing the last one turns the container back into a leaf.
 *
 * @param part The container.
 * @param index The sub-part's position.
 * @returns The changed part.
 */
export function removeSubPart(part: TemplatePart, index: number): TemplatePart {
  const subs = (part.sub_parts ?? []).filter((_, i) => i !== index);
  if (subs.length > 0) return { ...part, sub_parts: subs };
  return { ...part, answer_type: ANSWER_TYPE.RUBRIC, sub_parts: [] };
}

/**
 * Change a leaf's answer type. Only a final answer keeps a format and a solver.
 *
 * @param part The leaf.
 * @param answerType The new answer type.
 * @returns The changed part.
 */
export function withAnswerType(part: TemplatePart, answerType: AnswerType): TemplatePart {
  if (answerType === ANSWER_TYPE.FINAL) {
    return {
      ...part,
      answer_type: answerType,
      final_format: part.final_format ?? FINAL_FORMAT.NUMBER,
    };
  }
  return { ...part, answer_type: answerType, final_format: null, solver_kind: SOLVER_KIND.NONE };
}

/**
 * Change a leaf's solver. A solver fixes the final format its key comes in.
 *
 * @param part The leaf.
 * @param solver The new solver.
 * @returns The changed part.
 */
export function withSolver(part: TemplatePart, solver: SolverKind): TemplatePart {
  if (solver === SOLVER_KIND.NONE) return { ...part, solver_kind: solver };
  return {
    ...part,
    answer_type: ANSWER_TYPE.FINAL,
    final_format: SOLVER_FINAL_FORMAT[solver],
    solver_kind: solver,
  };
}

/**
 * Move an item of a list to another position.
 *
 * @param items The list.
 * @param from Current position.
 * @param to New position.
 * @returns A new list.
 */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/**
 * Drop shared-stimulus links that no longer point to an earlier question, after a move or
 * a removal (the contract only lets a question share with an earlier one).
 *
 * @param questions The questions in their new order.
 * @returns The questions with valid links only.
 */
export function repairSharedRefs(questions: readonly TemplateQuestion[]): TemplateQuestion[] {
  return questions.map((question, index) => {
    const ref = question.shares_stimulus_with;
    const earlier = questions.slice(0, index).some((q) => q.id === ref);
    return ref == null || earlier ? question : { ...question, shares_stimulus_with: null };
  });
}

/**
 * The sum of a container's sub-part points.
 *
 * @param part A part.
 * @returns The sum, or null for a leaf.
 */
export function subPartSum(part: TemplatePart): number | null {
  const subs = part.sub_parts ?? [];
  return subs.length > 0 ? subs.reduce((sum, sub) => sum + sub.points, 0) : null;
}

/**
 * The most a question can earn: all parts, or its `choose_k` largest.
 *
 * @param question A template question.
 * @returns Its maximum points.
 */
export function templateQuestionPoints(question: TemplateQuestion): number {
  const points = question.parts.map((part) => part.points).sort((a, b) => b - a);
  const counted = question.choose_k == null ? points : points.slice(0, question.choose_k);
  return counted.reduce((sum, p) => sum + p, 0);
}

/**
 * The most a whole exam can earn before its cap.
 *
 * @param spec A template.
 * @returns The sum of every question's maximum points.
 */
export function templateTotalPoints(spec: ExamTemplateSpec): number {
  return spec.questions.reduce((sum, question) => sum + templateQuestionPoints(question), 0);
}

/**
 * Read a number input's value. An empty field is NaN, which validation reports, so clearing
 * a field never silently turns it into 0.
 *
 * @param value What the input reports: a number, or text while it is empty or incomplete.
 * @returns The number, or NaN.
 */
export function toNumber(value: number | string): number {
  return value === "" ? Number.NaN : Number(value);
}

/**
 * Show a number in an input; NaN shows as an empty field.
 *
 * @param value The stored number.
 * @returns What the input displays.
 */
export function inputValue(value: number): number | "" {
  return Number.isFinite(value) ? value : "";
}
