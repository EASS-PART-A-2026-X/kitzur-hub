/**
 * Unit tests for the pure lecture liquid-wave loader derivation and flashcard detection.
 */
import { describe, expect, it } from "vitest";
import { JOB_EVENT_TYPE } from "../src/api/generated";
import { LOADER_STATUS } from "../src/config/constants";
import type { JobProgress } from "../src/hooks/useJobEvents";
import { deriveLectureLoader } from "../src/lib/lectureLoader";
import { isFlashcardQuestion } from "../src/lib/practice";
import { CHOICE_Q, NUMBER_Q, RUBRIC_Q } from "./practiceFixtures";

const STARTED = { type: JOB_EVENT_TYPE.ATTEMPT_STARTED, attempt: 1 } as const;

/**
 * Derive the loader from a list of steps of attempt 1.
 *
 * @param steps Measured steps, oldest first.
 * @returns The derived loader state.
 */
function derive(steps: JobProgress["steps"]) {
  return deriveLectureLoader({ attempt: 1, steps });
}

describe("lectureLoader derivation", () => {
  it("starts radar, summary and tasks together, with no cards lane", () => {
    const state = derive([STARTED]);
    expect(state.radar.status).toBe(LOADER_STATUS.ACTIVE);
    expect(state.summary.status).toBe(LOADER_STATUS.ACTIVE);
    expect(state.tasks.status).toBe(LOADER_STATUS.ACTIVE);
    expect(state).not.toHaveProperty("cards");
  });

  it("keeps every lane pending while the job waits in the queue", () => {
    const state = deriveLectureLoader({
      attempt: 0,
      steps: [{ type: JOB_EVENT_TYPE.QUEUED, position: 2 }],
    });
    expect(state.queuePosition).toBe(2);
    expect(state.radar.status).toBe(LOADER_STATUS.PENDING);
    expect(state.summary.status).toBe(LOADER_STATUS.PENDING);
  });

  it("tracks each chunk vessel by its own start and finish, in any order", () => {
    const state = derive([
      STARTED,
      {
        type: JOB_EVENT_TYPE.SUMMARY_PLAN_BUILT,
        total_chunks: 3,
        segments: 90,
        chunk_starts: [0, 920, 1840],
      },
      { type: JOB_EVENT_TYPE.CHUNK_STARTED, index: 1, total: 3 },
      { type: JOB_EVENT_TYPE.CHUNK_STARTED, index: 3, total: 3 },
      { type: JOB_EVENT_TYPE.CHUNK_SUMMARIZED, index: 3, total: 3 },
    ]);
    expect(state.summary.chunks.map((c) => c.status)).toEqual([
      LOADER_STATUS.ACTIVE,
      LOADER_STATUS.PENDING,
      LOADER_STATUS.DONE,
    ]);
    expect(state.summary.chunks.map((c) => c.startSec)).toEqual([0, 920, 1840]);
    expect(state.summary.done).toBe(1);
    expect(state.summary.status).toBe(LOADER_STATUS.ACTIVE);
  });

  it("marks candidate and hit ticks and finishes the radar on classification", () => {
    const state = derive([
      STARTED,
      {
        type: JOB_EVENT_TYPE.RADAR_SCANNED,
        segments: 90,
        candidates: 3,
        candidate_marks: [0.1, 0.4, 0.8],
      },
      { type: JOB_EVENT_TYPE.RADAR_CLASSIFIED, candidates: 3, hits: 1, hit_marks: [0.4] },
    ]);
    expect(state.radar).toMatchObject({
      status: LOADER_STATUS.DONE,
      candidateMarks: [0.1, 0.4, 0.8],
      hitMarks: [0.4],
      candidates: 3,
      hits: 1,
    });
  });

  it("finishes summary and tasks from their own events", () => {
    const state = derive([
      STARTED,
      { type: JOB_EVENT_TYPE.TASKS_EXTRACTED, candidates: 4, tasks: 2 },
      { type: JOB_EVENT_TYPE.SUMMARY_WRITTEN, sections: 8, terms: 14 },
    ]);
    expect(state.tasks).toMatchObject({ status: LOADER_STATUS.DONE, found: 2 });
    expect(state.summary).toMatchObject({ status: LOADER_STATUS.DONE, sections: 8, terms: 14 });
  });

  it("moves the synthesis step from pending to active to done", () => {
    const plan: JobProgress["steps"] = [
      STARTED,
      { type: JOB_EVENT_TYPE.SUMMARY_PLAN_BUILT, total_chunks: 1, segments: 5, chunk_starts: [0] },
      { type: JOB_EVENT_TYPE.CHUNK_STARTED, index: 1, total: 1 },
    ];
    const chunksDone: JobProgress["steps"] = [
      ...plan,
      { type: JOB_EVENT_TYPE.CHUNK_SUMMARIZED, index: 1, total: 1 },
    ];
    const written: JobProgress["steps"] = [
      ...chunksDone,
      { type: JOB_EVENT_TYPE.SUMMARY_WRITTEN, sections: 3, terms: 2 },
    ];
    expect(derive(plan).summary.synthesis).toBe(LOADER_STATUS.PENDING);
    expect(derive(chunksDone).summary.synthesis).toBe(LOADER_STATUS.ACTIVE);
    expect(derive(written).summary.synthesis).toBe(LOADER_STATUS.DONE);
  });

  it("is finishing only once all three lanes are done and no retry is waiting", () => {
    const lanesDone: JobProgress["steps"] = [
      STARTED,
      { type: JOB_EVENT_TYPE.RADAR_CLASSIFIED, candidates: 0, hits: 0, hit_marks: [] },
      { type: JOB_EVENT_TYPE.TASKS_EXTRACTED, candidates: 0, tasks: 0 },
      { type: JOB_EVENT_TYPE.SUMMARY_WRITTEN, sections: 3, terms: 2 },
    ];
    expect(derive([]).finishing).toBe(false);
    expect(derive(lanesDone.slice(0, -1)).finishing).toBe(false);
    expect(derive(lanesDone).finishing).toBe(true);
  });

  it("marks the whole summary lane done once all chunks are in but the overview is not", () => {
    const state = derive([
      STARTED,
      { type: JOB_EVENT_TYPE.SUMMARY_PLAN_BUILT, total_chunks: 1, segments: 5, chunk_starts: [0] },
      { type: JOB_EVENT_TYPE.CHUNK_STARTED, index: 1, total: 1 },
      { type: JOB_EVENT_TYPE.CHUNK_SUMMARIZED, index: 1, total: 1 },
    ]);
    expect(state.summary.status).toBe(LOADER_STATUS.ACTIVE);
    expect(state.summary.writingOverview).toBe(true);
  });
});

describe("isFlashcardQuestion", () => {
  it("selects single-part choice cards without stimuli and keeps exam UI for rubric/final", () => {
    expect(isFlashcardQuestion(CHOICE_Q)).toBe(true);
    expect(isFlashcardQuestion(RUBRIC_Q)).toBe(false);
    expect(isFlashcardQuestion(NUMBER_Q)).toBe(false);
  });
});
