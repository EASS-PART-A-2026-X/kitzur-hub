/**
 * Exam template editor helpers: point math, solver and answer type syncing, and validation.
 */
import { describe, expect, it } from "vitest";
import type { ExamTemplateSpec } from "../src/api/types";
import {
  addSubPart,
  moveItem,
  newQuestion,
  newQuestionPart,
  newTemplate,
  removePart,
  removeSubPart,
  repairSharedRefs,
  withAnswerType,
  withSolver,
} from "../src/lib/templateEditor";
import { templateQuestionPoints, templateTotalPoints } from "../src/lib/templatePoints";
import { validateTemplate } from "../src/lib/templateValidation";
import { part, SPEC } from "./examFixtures";

/** The issue codes of a draft. */
const codes = (spec: ExamTemplateSpec) => validateTemplate(spec).map((issue) => issue.code);

describe("template point math", () => {
  it("counts every part of a mandatory question", () => {
    expect(templateQuestionPoints(SPEC.questions[0])).toBe(30);
  });

  it("counts only the k largest parts of a choose-k question", () => {
    expect(templateQuestionPoints(SPEC.questions[1])).toBe(35);
  });

  it("sums the questions for the total", () => {
    expect(templateTotalPoints(SPEC)).toBe(65);
  });

  it("counts an emptied points field as 0, never NaN", () => {
    const q1 = SPEC.questions[0];
    const parts = [q1.parts[0], { ...q1.parts[1], points: Number.NaN }];
    const spec = { ...SPEC, questions: [{ ...q1, parts }, SPEC.questions[1]] };
    expect(templateQuestionPoints(spec.questions[0])).toBe(20);
    expect(templateTotalPoints(spec)).toBe(55);
    expect(codes(spec)).toContain("pointsRange");
  });
});

describe("template edits", () => {
  it("starts manual creation with one question and fresh ids", () => {
    const spec = newTemplate();
    expect(spec.cap_points).toBe(10);
    expect(spec.questions).toHaveLength(1);
    expect(spec.questions[0].id).toBe("q1");
    expect(spec.questions[0].parts[0].id).toBe("p1");
    expect(newQuestion(spec.questions).id).toBe("q2");
    expect(newQuestionPart(SPEC.questions[0]).id).toBe("p3");
  });

  it("turns a leaf into a container whose first sub-part keeps its answer and points", () => {
    const leaf = part("p2", 10, { answer_type: "final", final_format: "sequence" });
    const container = addSubPart(leaf, ["p1", "p2"]);
    expect(container.answer_type).toBeNull();
    expect(container.final_format).toBeNull();
    expect(container.sub_parts).toEqual([{ ...leaf, id: "p2a", label: "p2.1", sub_parts: [] }]);
    const two = addSubPart(container, ["p1", "p2", "p2a"]);
    expect(two.sub_parts?.map((sub) => sub.id)).toEqual(["p2a", "p2b"]);
  });

  it("keeps a derived sub-part id and label within the contract's limits", () => {
    const long = part("p".repeat(20), 10, { label: "l".repeat(19) });
    const container = addSubPart(long, [long.id, "p1"]);
    const [sub] = container.sub_parts ?? [];
    expect(sub.id).toBe("p2");
    expect(sub.label).toBe("1");
  });

  it("resets choose-k when removing a part leaves one, and clamps it otherwise", () => {
    const q2 = SPEC.questions[1];
    expect(removePart(q2, 0).choose_k).toBe(1);
    const two = { ...q2, parts: q2.parts.slice(0, 2), choose_k: 1 };
    expect(removePart(two, 1)).toMatchObject({ parts: [q2.parts[0]], choose_k: null });
    const four = { ...q2, parts: [...q2.parts, part("p4", 5)], choose_k: 3 };
    expect(removePart(four, 0).choose_k).toBe(2);
  });

  it("turns a container back into a leaf when its last sub-part goes", () => {
    const container = addSubPart(part("p2", 10), ["p2"]);
    const leaf = removeSubPart(container, 0);
    expect(leaf.sub_parts).toEqual([]);
    expect(leaf.answer_type).toBe("rubric");
  });

  it("locks the final format a solver needs", () => {
    const solved = withSolver(part("p1", 10), "prim_order");
    expect(solved).toMatchObject({
      answer_type: "final",
      final_format: "edge_list",
      solver_kind: "prim_order",
    });
    expect(withSolver(solved, "none").final_format).toBe("edge_list");
  });

  it("drops the format and solver when the answer is no longer final", () => {
    const solved = withSolver(part("p1", 10), "kmp_prefix");
    expect(withAnswerType(solved, "choice")).toMatchObject({
      answer_type: "choice",
      final_format: null,
      solver_kind: "none",
    });
    expect(withAnswerType(part("p1", 10), "final").final_format).toBe("number");
  });

  it("drops a shared stimulus that no longer points back", () => {
    const moved = repairSharedRefs(moveItem(SPEC.questions, 1, 0));
    expect(moved.map((q) => q.id)).toEqual(["q2", "q1"]);
    expect(moved[0].shares_stimulus_with).toBeNull();
  });
});

describe("validateTemplate", () => {
  it("accepts a valid template", () => {
    expect(validateTemplate(SPEC)).toEqual([]);
  });

  it("rejects a cap above the total", () => {
    const issues = validateTemplate({ ...SPEC, cap_points: 70 });
    expect(issues).toEqual([{ code: "capAboveTotal", params: { cap: 70, total: 65 } }]);
  });

  it("rejects sub-parts that do not sum to their container", () => {
    const [q1, q2] = SPEC.questions;
    const parts = [{ ...q1.parts[0], points: 25 }, q1.parts[1]];
    const spec = { ...SPEC, cap_points: 10, questions: [{ ...q1, parts }, q2] };
    expect(validateTemplate(spec)).toContainEqual({
      code: "subPartSum",
      questionId: "q1",
      partId: "p1",
      partLabel: "p1",
      params: { sum: 20, points: 25 },
    });
  });

  it("rejects a choose-k that does not leave a part out", () => {
    const q2 = { ...SPEC.questions[1], choose_k: 3 };
    expect(codes({ ...SPEC, questions: [SPEC.questions[0], q2] })).toContain("chooseKRange");
  });

  it("flags missing text, out-of-range numbers and empty rules", () => {
    const blank = { ...newTemplate(), cap_points: 100 };
    expect(codes({ ...blank, duration_minutes: 5, rules: [" "] })).toEqual([
      "durationRange",
      "capAboveTotal",
      "ruleEmpty",
      "topicRequired",
      "patternRequired",
    ]);
    const q = { ...SPEC.questions[0], parts: [part("p1", 0, { label: "" })] };
    expect(codes({ ...SPEC, cap_points: 1, questions: [q] })).toEqual([
      "capAboveTotal",
      "labelRequired",
      "pointsRange",
    ]);
  });
});
