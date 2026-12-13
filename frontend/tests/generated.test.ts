import { describe, expect, it } from "vitest";
import { FieldLimits, JobEventTypeValues, TaskKindValues } from "../src/api/generated";
import { TASK_KINDS } from "../src/config/constants";

describe("generated constants", () => {
  it("keeps the task kind display order in step with the backend enum", () => {
    expect(new Set(TASK_KINDS)).toEqual(new Set(TaskKindValues));
  });

  it("reads field limits from the API schema", () => {
    expect(FieldLimits.CourseCreate.name).toBe(80);
    expect(FieldLimits.TaskUpdate.weight_pct).toBe(100);
  });

  it("lists every job event type", () => {
    expect(JobEventTypeValues).toContain("answer_saved");
  });
});
