/**
 * Unit tests for the pure lecture liquid-wave loader derivation and flashcard detection.
 */
import { describe, expect, it } from "vitest";
import { ANSWER_MODE, JOB_EVENT_TYPE } from "../src/api/generated";
import { LIQUID_LOADER, LOADER_STAGE, LOADER_STATUS } from "../src/config/constants";
import type { JobProgress } from "../src/hooks/useJobEvents";
import { deriveLectureLoader, fillFromChars } from "../src/lib/lectureLoader";
import { isFlashcardQuestion } from "../src/lib/practice";
import { CHOICE_Q, NUMBER_Q, RUBRIC_Q } from "./practiceFixtures";

describe("lectureLoader derivation", () => {
  it("fills monotonically from real chars_received without ever reaching 1.0 before completion", () => {
    const start = fillFromChars(0);
    const mid = fillFromChars(1600);
    const high = fillFromChars(50_000);
    expect(start).toBeCloseTo(LIQUID_LOADER.MIN_ACTIVE_FILL, 4);
    expect(mid).toBeGreaterThan(start);
    expect(high).toBeGreaterThan(mid);
    expect(high).toBeLessThan(LIQUID_LOADER.MAX_STREAMING_FILL);
  });

  it("tracks X summary chunk vessels, merge state, cards and tasks from measured events", () => {
    const progress: JobProgress = {
      attempt: 1,
      steps: [
        { type: JOB_EVENT_TYPE.ATTEMPT_STARTED, attempt: 1 },
        { type: JOB_EVENT_TYPE.RADAR_SCANNED, segments: 90, candidates: 4 },
        { type: JOB_EVENT_TYPE.RADAR_CLASSIFIED, candidates: 4, hits: 2 },
        { type: JOB_EVENT_TYPE.SUMMARY_PLAN_BUILT, total_chunks: 3, segments: 90 },
        { type: JOB_EVENT_TYPE.AI_REQUEST_SENT, model: "test", mode: ANSWER_MODE.LECTURE_SUMMARY },
        { type: JOB_EVENT_TYPE.CHARS_RECEIVED, chars: 900 },
        { type: JOB_EVENT_TYPE.CHUNK_SUMMARIZED, index: 1, total: 3 },
        { type: JOB_EVENT_TYPE.AI_REQUEST_SENT, model: "test", mode: ANSWER_MODE.LECTURE_SUMMARY },
        { type: JOB_EVENT_TYPE.CHARS_RECEIVED, chars: 600 },
      ],
    };
    const state = deriveLectureLoader(progress);
    expect(state.stages[LOADER_STAGE.RADAR].status).toBe(LOADER_STATUS.DONE);
    expect(state.stages[LOADER_STAGE.SUMMARY].status).toBe(LOADER_STATUS.ACTIVE);
    expect(state.chunks).toHaveLength(3);
    expect(state.chunks[0]).toMatchObject({ index: 1, status: LOADER_STATUS.DONE, fillRatio: 1 });
    expect(state.chunks[1]).toMatchObject({ index: 2, status: LOADER_STATUS.ACTIVE, chars: 600 });
    expect(state.chunks[2]).toMatchObject({
      index: 3,
      status: LOADER_STATUS.PENDING,
      fillRatio: 0,
    });
    expect(state.merging).toBe(false);

    const merging = deriveLectureLoader({
      attempt: 1,
      steps: [
        ...progress.steps,
        { type: JOB_EVENT_TYPE.CHUNK_SUMMARIZED, index: 2, total: 3 },
        { type: JOB_EVENT_TYPE.CHUNK_SUMMARIZED, index: 3, total: 3 },
        { type: JOB_EVENT_TYPE.AI_REQUEST_SENT, model: "test", mode: ANSWER_MODE.LECTURE_SUMMARY },
        { type: JOB_EVENT_TYPE.CHARS_RECEIVED, chars: 350 },
      ],
    });
    expect(merging.merging).toBe(true);
    expect(merging.mergeChars).toBe(350);
    expect(merging.chunks.every((c) => c.status === LOADER_STATUS.DONE)).toBe(true);
  });
});

describe("isFlashcardQuestion", () => {
  it("selects single-part choice cards without stimuli and keeps exam UI for rubric/final", () => {
    expect(isFlashcardQuestion(CHOICE_Q)).toBe(true);
    expect(isFlashcardQuestion(RUBRIC_Q)).toBe(false);
    expect(isFlashcardQuestion(NUMBER_Q)).toBe(false);
  });
});
