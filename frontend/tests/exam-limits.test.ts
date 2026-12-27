/**
 * The exam constants hand-copied from the contracts package fail here when they drift:
 * limits against openapi.json, the solver formats and points tolerance against the contract.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  EXAM_YEAR_MAX,
  EXAM_YEAR_MIN,
  MAX_PARTS,
  MAX_SUB_PARTS,
  PART_LABEL_MAX,
  PART_POINTS_MAX,
  POINTS_TOLERANCE,
  SHORT_ID_MAX,
  SOLVER_FINAL_FORMAT,
  TEMPLATE_DURATION_MAX,
  TEMPLATE_DURATION_MIN,
  TEMPLATE_PATTERN_MAX,
  TEMPLATE_QUESTIONS_MAX,
  TEMPLATE_RULE_MAX,
  TEMPLATE_RULES_MAX,
  TOPIC_MAX,
} from "../src/config/exams";
import { WEIGHT_PCT_MAX } from "../src/config/forms";

const schemas = JSON.parse(readFileSync("openapi.json", "utf8")).components.schemas;
const spec = schemas["ExamTemplateSpec-Input"].properties;
const question = schemas["TemplateQuestion-Input"].properties;
const part = schemas["TemplatePart-Input"].properties;
const year = schemas.MaterialUpdate.properties.exam_year.anyOf[0];

describe("exam constants", () => {
  it("match the template limits in openapi.json", () => {
    expect(spec.duration_minutes.minimum).toBe(TEMPLATE_DURATION_MIN);
    expect(spec.duration_minutes.maximum).toBe(TEMPLATE_DURATION_MAX);
    expect(spec.rules.maxItems).toBe(TEMPLATE_RULES_MAX);
    expect(spec.rules.items.maxLength).toBe(TEMPLATE_RULE_MAX);
    expect(spec.questions.maxItems).toBe(TEMPLATE_QUESTIONS_MAX);
    expect(question.topic.maxLength).toBe(TOPIC_MAX);
    expect(question.parts.maxItems).toBe(MAX_PARTS);
    expect(part.id.maxLength).toBe(SHORT_ID_MAX);
    expect(part.label.maxLength).toBe(PART_LABEL_MAX);
    expect(part.points.maximum).toBe(PART_POINTS_MAX);
    expect(part.pattern.maxLength).toBe(TEMPLATE_PATTERN_MAX);
    expect(part.sub_parts.maxItems).toBe(MAX_SUB_PARTS);
  });

  it("match the past exam year bounds in openapi.json", () => {
    expect(year.minimum).toBe(EXAM_YEAR_MIN);
    expect(year.maximum).toBe(EXAM_YEAR_MAX);
  });

  it("match the contract's highest task weight", () => {
    const source = readFileSync("../contracts/kitzur_contracts/limits.py", "utf8");
    const value = source.match(/^TASK_WEIGHT_PCT_MAX\s*(?::[^=]+)?=\s*([^\s#]+)/m)?.[1];
    expect(Number(value)).toBe(WEIGHT_PCT_MAX);
  });

  it("match the contract's solver formats", () => {
    const source = readFileSync("../contracts/kitzur_contracts/templates.py", "utf8");
    const block = source.match(/^SOLVER_FINAL_FORMAT\s*:[^=]+=\s*\{([^}]*)\}/m)?.[1] ?? "";
    const pairs = [...block.matchAll(/SolverKind\.(\w+)\s*:\s*FinalFormat\.(\w+)/g)].map(
      ([, solver, format]) => [solver.toLowerCase(), format.toLowerCase()],
    );
    expect(pairs.length).toBeGreaterThan(0);
    expect(Object.fromEntries(pairs)).toEqual(SOLVER_FINAL_FORMAT);
  });

  it("match the contract's points tolerance", () => {
    const source = readFileSync("../contracts/kitzur_contracts/questions.py", "utf8");
    const value = source.match(/^POINTS_TOLERANCE\s*(?::[^=]+)?=\s*([^\s#]+)/m)?.[1];
    expect(Number(value)).toBe(POINTS_TOLERANCE);
  });
});
