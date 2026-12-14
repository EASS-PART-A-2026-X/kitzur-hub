/**
 * Type guards that replace `as` casts on values coming back from Select and SegmentedControl.
 */
import { describe, expect, it } from "vitest";
import { isAnswerType, isMaterialKind, isTaskStatus } from "../src/lib/guards";

describe("enum guards", () => {
  it("accept every generated value", () => {
    expect(["todo", "doing", "done"].every(isTaskStatus)).toBe(true);
    expect(["syllabus", "past_exam"].every(isMaterialKind)).toBe(true);
    expect(["choice", "final", "rubric"].every(isAnswerType)).toBe(true);
  });

  it("reject unknown values and non-strings", () => {
    expect(isTaskStatus("archived")).toBe(false);
    expect(isMaterialKind("all")).toBe(false);
    expect(isAnswerType(null)).toBe(false);
  });
});
