/**
 * The Desk's next-step rule: one order all semester, the extra steps outside exam week (0 to 7
 * days before the exam), overdue tasks never taking the first spot, and the first-lecture fallback.
 */
import { describe, expect, it } from "vitest";
import type { CourseRadar, Lecture, MockExamSummary, Task } from "../src/api/types";
import { pickNextStep } from "../src/lib/nextStep";
import { TEMPLATE } from "./examFixtures";
import { LECTURE, TASK } from "./fixtures";
import { MOCK_EXAM_SUMMARY } from "./mockExamFixtures";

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

/** A course radar fixture with hits on the given lecture ids. */
function radarWith(lectureIds: number[]): CourseRadar {
  return {
    hits: lectureIds.map((lectureId, index) => ({
      id: index + 1,
      lecture_id: lectureId,
      lecture_title: `הרצאה ${lectureId}`,
      segment_index: index,
      start_sec: 60,
      timestamp: "01:00",
      quote: "זה יופיע במבחן",
      topic: "נושא",
      reason: "המרצה הדגיש",
      signal_kind: "explicit_exam",
      speaker: "lecturer",
    })),
    topic_weights: [],
  };
}

/** A mock exam fixture, optionally with a submitted attempt. */
function mockExam(id: number, submitted: boolean): MockExamSummary {
  return {
    ...MOCK_EXAM_SUMMARY,
    id,
    attempt_count: submitted ? 1 : 0,
    best_capped_points: submitted ? 82 : null,
  };
}

const NONE: ReadonlySet<number> = new Set();
/** A lecture the student already opened, so it is never the next step. */
const SEEN = lecture(5, "2026-12-01");
const SEEN_IDS: ReadonlySet<number> = new Set([SEEN.id]);
const CONFIRMED = { template: TEMPLATE, past_exam_count: 1 };

describe("pickNextStep outside exam week", () => {
  it("prefers an open task due within three days over an unopened lecture", () => {
    const step = pickNextStep(
      [task(1, "2026-12-12T23:59:00")],
      [lecture(5, "2026-12-01")],
      NONE,
      NOW,
    );
    expect(step).toEqual({ kind: "task", task: task(1, "2026-12-12T23:59:00") });
  });

  it("never puts an overdue task in the first spot", () => {
    const step = pickNextStep(
      [task(1, "2026-12-08T23:59:00")],
      [lecture(5, "2026-12-01")],
      NONE,
      NOW,
    );
    expect(step).toMatchObject({ kind: "lecture", lecture: { id: 5 } });
  });

  it("falls through to practice when the only task is overdue and all lectures were opened", () => {
    const step = pickNextStep([task(1, "2026-12-08T23:59:00")], [SEEN], SEEN_IDS, NOW);
    expect(step).toEqual({ kind: "practice" });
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
    expect(step?.kind).toBe("practice");
  });

  it("ignores a task without a due date", () => {
    const step = pickNextStep([task(1, null)], [SEEN], SEEN_IDS, NOW);
    expect(step?.kind).toBe("practice");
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
    expect(pickNextStep([], [SEEN], SEEN_IDS, NOW, { examState: state })).toEqual({
      kind: "practice",
    });
  });

  it("suggests confirming a template when the course has a past exam", () => {
    const state = { template: null, past_exam_count: 2 };
    expect(pickNextStep([], [], NONE, NOW, { examState: state })).toEqual({
      kind: "confirmTemplate",
    });
  });

  it("suggests confirming a draft template", () => {
    const state = { template: { ...TEMPLATE, confirmed: false }, past_exam_count: 0 };
    expect(pickNextStep([], [], NONE, NOW, { examState: state })).toEqual({
      kind: "confirmTemplate",
    });
  });

  it("suggests mock exams once the template is confirmed", () => {
    const context = { examState: CONFIRMED, mockExams: [] };
    expect(pickNextStep([], [], NONE, NOW, context)).toEqual({ kind: "mockExam" });
  });

  it("waits for the mock exams, and skips them when they failed to load", () => {
    const loaded = { examState: false, radar: false, mockExams: false };
    /** The step with every lecture opened. @param context The loaded context. */
    const pick = (context: Parameters<typeof pickNextStep>[4]) =>
      pickNextStep([], [SEEN], SEEN_IDS, NOW, context);
    const confirmed = { examState: CONFIRMED };
    expect(pick({ ...confirmed, pending: { ...loaded, mockExams: true } })).toBeNull();
    expect(pick({ ...confirmed, pending: loaded })).toEqual({ kind: "practice" });
  });

  it("moves on to practice once a mock exam was submitted", () => {
    const step = pickNextStep([], [SEEN], SEEN_IDS, NOW, {
      examState: CONFIRMED,
      mockExams: [mockExam(10, false), mockExam(11, true)],
    });
    expect(step).toEqual({ kind: "practice" });
  });

  it("keeps an urgent task ahead of a confirmed template", () => {
    const step = pickNextStep([task(1, "2026-12-11T09:00:00")], [], NONE, NOW, {
      examState: CONFIRMED,
    });
    expect(step?.kind).toBe("task");
  });

  it.each([
    ["8 days away", "2026-12-18"],
    ["over", "2026-12-09"],
    ["not set", null],
  ])("keeps the exam-hint, mock exam, practice order when the exam is %s", (_when, examDate) => {
    const lectures = [lecture(5, "2026-12-01"), lecture(6, "2026-12-05")];
    const soon = [task(1, "2026-12-12T09:00:00")];
    const context = { examDate, radar: radarWith([5]), examState: CONFIRMED, mockExams: [] };
    // Lecture 5 has the hints, so it beats the newer lecture 6 and a task due in two days.
    const hinted = pickNextStep(soon, lectures, NONE, NOW, context);
    expect(hinted).toMatchObject({ kind: "lecture", lecture: { id: 5 }, examHintCount: 1 });
    const next = pickNextStep(soon, lectures, SEEN_IDS, NOW, context);
    expect(next).toEqual({ kind: "mockExam" });
    // With the mock exam done, the task and then the new lecture still come before practice.
    const done = { ...context, mockExams: [mockExam(10, true)] };
    expect(pickNextStep(soon, lectures, SEEN_IDS, NOW, done)?.kind).toBe("task");
    const unhinted = pickNextStep([], lectures, SEEN_IDS, NOW, done);
    expect(unhinted).toMatchObject({ kind: "lecture", lecture: { id: 6 } });
    expect(pickNextStep([], lectures, new Set([5, 6]), NOW, done)).toEqual({ kind: "practice" });
  });
});

describe("pickNextStep when the exam is 0 to 7 days away", () => {
  const EXAM_IN_5_DAYS = "2026-12-15";

  it("lets a task due today or tomorrow win over exam-week steps", () => {
    const step = pickNextStep(
      [task(1, "2026-12-11T18:00:00")],
      [lecture(5, "2026-12-01")],
      NONE,
      NOW,
      { examDate: EXAM_IN_5_DAYS, radar: radarWith([5]), examState: CONFIRMED },
    );
    expect(step).toMatchObject({ kind: "task", task: { id: 1 } });
  });

  it("does not let an overdue task or a task due in 2 days beat exam-week steps", () => {
    const step = pickNextStep(
      [task(1, "2026-12-09T18:00:00"), task(2, "2026-12-12T18:00:00")],
      [lecture(5, "2026-12-01")],
      NONE,
      NOW,
      { examDate: EXAM_IN_5_DAYS, radar: radarWith([5]), examState: CONFIRMED },
    );
    expect(step).toMatchObject({ kind: "lecture", lecture: { id: 5 }, examHintCount: 1 });
  });

  it("picks the newest unopened lecture with exam hints first, ignoring newer unhinted ones", () => {
    const lectures = [lecture(5, "2026-12-01"), lecture(6, "2026-12-04"), lecture(7, "2026-12-09")];
    const step = pickNextStep([], lectures, NONE, NOW, {
      examDate: "2026-12-17",
      radar: radarWith([5, 6, 6]),
      examState: CONFIRMED,
    });
    expect(step).toMatchObject({ kind: "lecture", lecture: { id: 6 }, examHintCount: 2 });
  });

  it("skips a hinted lecture once it was opened and falls to mock exam when none was submitted", () => {
    const step = pickNextStep([], [lecture(5, "2026-12-01")], new Set([5]), NOW, {
      examDate: "2026-12-10",
      radar: radarWith([5]),
      examState: CONFIRMED,
      mockExams: [mockExam(10, false)],
    });
    expect(step).toEqual({ kind: "mockExam" });
  });

  it("falls through to general practice once a mock exam was submitted", () => {
    const step = pickNextStep([], [lecture(5, "2026-12-01")], new Set([5]), NOW, {
      examDate: EXAM_IN_5_DAYS,
      radar: radarWith([5]),
      examState: CONFIRMED,
      mockExams: [mockExam(10, true)],
    });
    expect(step).toEqual({ kind: "practice", examWeek: true });
  });

  it("still treats an in-progress mock exam attempt as not submitted", () => {
    const inProgress: MockExamSummary = {
      ...MOCK_EXAM_SUMMARY,
      attempt_count: 1,
      active_attempt_id: 99,
      best_capped_points: null,
    };
    const step = pickNextStep([], [SEEN], SEEN_IDS, NOW, {
      examDate: EXAM_IN_5_DAYS,
      examState: CONFIRMED,
      mockExams: [inProgress],
    });
    expect(step).toEqual({ kind: "mockExam" });
  });

  it("keeps the add-first-lecture step during exam week when a course has no lectures or template", () => {
    const step = pickNextStep([], [], NONE, NOW, { examDate: EXAM_IN_5_DAYS });
    expect(step).toEqual({ kind: "addLecture" });
  });

  describe("while its data loads", () => {
    const LOADED = { examState: false, radar: false, mockExams: false };
    const context = { examDate: EXAM_IN_5_DAYS, examState: CONFIRMED };

    it("suggests nothing yet while the radar or the mock exams are loading", () => {
      const waitsForRadar = { ...context, mockExams: [], pending: { ...LOADED, radar: true } };
      expect(pickNextStep([], [SEEN], NONE, NOW, waitsForRadar)).toBeNull();
      const waitsForExams = {
        ...context,
        radar: radarWith([]),
        pending: { ...LOADED, mockExams: true },
      };
      expect(pickNextStep([], [SEEN], NONE, NOW, waitsForExams)).toBeNull();
      const waitsForTemplate = {
        examDate: EXAM_IN_5_DAYS,
        radar: radarWith([]),
        mockExams: [],
        pending: { ...LOADED, examState: true },
      };
      expect(pickNextStep([], [SEEN], NONE, NOW, waitsForTemplate)).toBeNull();
    });

    it("does not wait when what is loading cannot change the step", () => {
      const pending = { examState: true, radar: true, mockExams: true };
      const urgent = pickNextStep([task(1, "2026-12-11T18:00:00")], [SEEN], NONE, NOW, {
        ...context,
        pending,
      });
      expect(urgent).toMatchObject({ kind: "task", task: { id: 1 } });
      const hinted = pickNextStep([], [SEEN], NONE, NOW, {
        ...context,
        radar: radarWith([SEEN.id]),
        pending: { ...pending, radar: false },
      });
      expect(hinted).toMatchObject({ kind: "lecture", lecture: { id: SEEN.id } });
    });

    it("does not wait for hints without an unopened lecture, or for exams without a template", () => {
      const noHints = { ...context, mockExams: [], pending: { ...LOADED, radar: true } };
      expect(pickNextStep([], [SEEN], SEEN_IDS, NOW, noHints)).toEqual({ kind: "mockExam" });
      const noTemplate = {
        examDate: EXAM_IN_5_DAYS,
        examState: { template: null, past_exam_count: 0 },
        pending: { ...LOADED, mockExams: true },
      };
      const step = pickNextStep([], [SEEN], SEEN_IDS, NOW, noTemplate);
      expect(step).toEqual({ kind: "practice", examWeek: true });
    });

    it("falls back to practice, not a mock exam, when the mock exams failed to load", () => {
      const step = pickNextStep([], [SEEN], NONE, NOW, { ...context, pending: LOADED });
      expect(step).toEqual({ kind: "practice", examWeek: true });
    });
  });
});
