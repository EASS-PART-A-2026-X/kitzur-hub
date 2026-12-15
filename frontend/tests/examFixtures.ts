/**
 * Exam template payloads for component and unit tests.
 */
import type { ExamTemplatePublic, ExamTemplateSpec, TemplatePart } from "../src/api/types";

/** A leaf part with an open (rubric) answer. */
export function part(id: string, points: number, extra: Partial<TemplatePart> = {}): TemplatePart {
  return {
    id,
    label: id,
    points,
    pattern: `pattern ${id}`,
    stimulus_kind: null,
    answer_type: "rubric",
    final_format: null,
    solver_kind: "none",
    sub_parts: [],
    ...extra,
  };
}

/**
 * Two questions: a knapsack question whose first part has two sub-parts, and a graph
 * question that asks for 2 of its 3 parts. Total 30 + (20 + 15) = 65 points.
 */
export const SPEC: ExamTemplateSpec = {
  duration_minutes: 180,
  cap_points: 60,
  rules: ["אסור חומר עזר"],
  questions: [
    {
      id: "q1",
      topic: "תרמיל 0/1",
      choose_k: null,
      shares_stimulus_with: null,
      parts: [
        part("p1", 20, {
          answer_type: null,
          sub_parts: [
            part("p1a", 10, {
              answer_type: "final",
              final_format: "number",
              solver_kind: "knapsack_01_value",
            }),
            part("p1b", 10),
          ],
        }),
        part("p2", 10),
      ],
    },
    {
      id: "q2",
      topic: "גרפים",
      choose_k: 2,
      shares_stimulus_with: "q1",
      parts: [part("p1", 20), part("p2", 15), part("p3", 10)],
    },
  ],
};

/** A confirmed template built from SPEC. */
export const TEMPLATE: ExamTemplatePublic = {
  id: 7,
  course_id: 1,
  spec: SPEC,
  total_points: 65,
  source_material_ids: [3],
  confirmed: true,
  confirmed_at: "2026-12-14T10:00:00Z",
  updated_at: "2026-12-14T10:00:00Z",
};
