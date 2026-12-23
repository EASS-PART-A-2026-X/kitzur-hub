/**
 * The Desk's next-step rule: urgent task, then newest unopened lecture, then exam readiness,
 * then a first lecture, then practice.
 */
import { describe, expect, it } from "vitest";
import type { Lecture, Task } from "../src/api/types";
import { pickNextStep } from "../src/lib/nextStep";
import { TEMPLATE } from "./examFixtures";
import { LECTURE, TASK } from "./fixtures";

// 2026-12-10 12:00 in Israel (UTC+2 in December).
const NOW = new Date("2026-12-10T10:00:00Z");

/** A task fixture due at the given wall-clock time. */
function task(id: number, dueAt: string | null, status: Task["status"] = "todo"): Task {
  return { ...TASK, id, due_at: dueAt, status };
}

/** A lecture fixture held on the given date. */
function lecture(id: number, heldOn: string | null, createdAt = "2026-11-01T10:00:00Z"): Lecture {
  return { ...LECTURE, id, held_on: heldOn, created_at: createdAt };
}

const NONE: ReadonlySet<number> = new Set();
/** A lecture the student already opened, so it is never the next step. */
const SEEN = lecture(5, "2026-12-01");
const SEEN_IDS: ReadonlySet<number> = new Set([SEEN.id]);

describe("pickNextStep", () => {
  it("prefers an open task due within three days over an unopened lecture", () => {
    const step = pickNextStep(
      [task(1, "2026-12-12T23:59:00")],
      [lecture(5, "2026-12-01")],
      NONE,
      NOW,
    );
    expect(step).toEqual({ kind: "task", task: task(1, "2026-12-12T23:59:00") });
  });

  it("prefers an overdue open task", () => {
    const step = pickNextStep(
      [task(1, "2026-12-08T23:59:00")],
      [lecture(5, "2026-12-01")],
      NONE,
      NOW,
    );
    expect(step.kind).toBe("task");
  });

  it("counts a task due on the third day as urgent", () => {
    const step = pickNextStep(
      [task(1, "2026-12-13T23:59:00")],
      [lecture(5, "2026-12-01")],
      NONE,
      NOW,
    );
    expect(step).toMatchObject({ kind: "task", task: { id: 1 } });
  });

  it("does not count a task due on the fourth day", () => {
    const step = pickNextStep(
      [task(1, "2026-12-14T00:00:00")],
      [lecture(5, "2026-12-01")],
      NONE,
      NOW,
    );
    expect(step).toMatchObject({ kind: "lecture", lecture: { id: 5 } });
  });

  it("chooses the earlier due of two qualifying tasks", () => {
    const step = pickNextStep(
      [task(1, "2026-12-13T09:00:00"), task(2, "2026-12-11T09:00:00", "doing")],
      [],
      NONE,
      NOW,
    );
    expect(step).toMatchObject({ kind: "task", task: { id: 2 } });
  });

  it("ignores a done task due tomorrow", () => {
    const step = pickNextStep([task(1, "2026-12-11T09:00:00", "done")], [SEEN], SEEN_IDS, NOW);
    expect(step.kind).toBe("practice");
  });

  it("ignores a task without a due date", () => {
    const step = pickNextStep([task(1, null)], [SEEN], SEEN_IDS, NOW);
    expect(step.kind).toBe("practice");
  });

  it("chooses the newest unopened lecture when no task is due within three days", () => {
    const lectures = [
      lecture(5, "2026-11-20"),
      lecture(6, "2026-12-01", "2026-12-01T10:00:00Z"),
      lecture(7, "2026-12-01", "2026-12-02T10:00:00Z"),
      lecture(8, "2026-12-09"),
      lecture(9, null, "2026-12-09T10:00:00Z"),
    ];
    const step = pickNextStep([task(1, "2026-12-14T09:00:00")], lectures, new Set([8]), NOW);
    expect(step).toMatchObject({ kind: "lecture", lecture: { id: 7 } });
  });

  it("suggests practice when every lecture was opened and no task qualifies", () => {
    const step = pickNextStep([], [lecture(5, "2026-12-01")], new Set([5]), NOW);
    expect(step).toEqual({ kind: "practice" });
  });

  it("suggests adding a first lecture when there are no lectures and no tasks", () => {
    expect(pickNextStep([], [], NONE, NOW)).toEqual({ kind: "addLecture" });
  });

  it("suggests practice when the course has no past exam and no template", () => {
    const state = { template: null, past_exam_count: 0 };
    expect(pickNextStep([], [SEEN], SEEN_IDS, NOW, state)).toEqual({ kind: "practice" });
  });

  it("suggests confirming a template when the course has a past exam", () => {
    const state = { template: null, past_exam_count: 2 };
    expect(pickNextStep([], [], NONE, NOW, state)).toEqual({ kind: "confirmTemplate" });
  });

  it("suggests confirming a draft template", () => {
    const state = { template: { ...TEMPLATE, confirmed: false }, past_exam_count: 0 };
    expect(pickNextStep([], [], NONE, NOW, state)).toEqual({ kind: "confirmTemplate" });
  });

  it("suggests mock exams once the template is confirmed", () => {
    const state = { template: TEMPLATE, past_exam_count: 1 };
    expect(pickNextStep([], [], NONE, NOW, state)).toEqual({ kind: "mockExam" });
  });

  it("keeps an urgent task ahead of a confirmed template", () => {
    const state = { template: TEMPLATE, past_exam_count: 1 };
    const step = pickNextStep([task(1, "2026-12-11T09:00:00")], [], NONE, NOW, state);
    expect(step.kind).toBe("task");
  });
});
