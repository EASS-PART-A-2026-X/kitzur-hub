/**
 * Unit tests for mock exam helpers, localStorage draft validation and strict route id parsing.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { MockExamQuestion } from "../src/api/types";
import { parseRouteId } from "../src/hooks/useCourseRoute";
import { examDraftKey, readExamDraft, writeExamDraft } from "../src/lib/examDraft";
import {
  partStimuliFor,
  questionNeedsGrading,
  studyNextGaps,
  ungradedSummary,
} from "../src/lib/examResults";
import { isComplete, questionOfProblem, questionProgress } from "../src/lib/mockExam";
import { EXAM_Q1, EXAM_Q2, submittedAttempt } from "./mockExamFixtures";

afterEach(() => window.localStorage.clear());

describe("questionProgress", () => {
  it("counts solved-on-paper rubric parts alongside online answers under choose_k", () => {
    // EXAM_Q2 has choose_k=2 across 3 parts (final, choice, rubric).
    const empty = questionProgress(EXAM_Q2, {});
    expect(empty).toEqual({ answered: 0, required: 2, answerable: 3 });
    expect(isComplete(empty)).toBe(false);

    const oneOnline = questionProgress(EXAM_Q2, {
      q2b: { chosen: 1, value: "", ticked: [] },
    });
    expect(oneOnline).toEqual({ answered: 1, required: 2, answerable: 3 });
    expect(isComplete(oneOnline)).toBe(false);

    const withPaper = questionProgress(EXAM_Q2, {
      q2b: { chosen: 1, value: "", ticked: [] },
      q2c: { chosen: null, value: "", ticked: [], paperDone: true },
    });
    expect(withPaper).toEqual({ answered: 2, required: 2, answerable: 3 });
    expect(isComplete(withPaper)).toBe(true);
  });

  it("tracks paper-only rubric questions as incomplete until marked solved on paper", () => {
    const rubricOnly: MockExamQuestion = {
      ...EXAM_Q1,
      id: 201,
      parts: [{ id: "r1", label: "א", prompt: "הוכיחו", points: 50, answer_type: "rubric" }],
    };
    expect(questionProgress(rubricOnly, {})).toEqual({ answered: 0, required: 1, answerable: 1 });
    expect(
      questionProgress(rubricOnly, {
        r1: { chosen: null, value: "", ticked: [], paperDone: true },
      }),
    ).toEqual({ answered: 1, required: 1, answerable: 1 });
  });
});

describe("questionOfProblem", () => {
  const sharedChoiceQ: MockExamQuestion = {
    ...EXAM_Q1,
    id: 301,
    parts: [
      {
        id: "shared",
        label: "א",
        prompt: "בחרו",
        points: 20,
        answer_type: "choice",
        options: ["א", "ב"],
      },
    ],
  };
  const sharedNumberQ: MockExamQuestion = {
    ...EXAM_Q1,
    id: 302,
    parts: [
      {
        id: "shared",
        label: "א",
        prompt: "מספר",
        points: 20,
        answer_type: "final",
        final_format: "number",
      },
    ],
  };
  const sharedEdgeQ: MockExamQuestion = {
    ...EXAM_Q1,
    id: 303,
    parts: [
      {
        id: "shared",
        label: "א",
        prompt: "צלעות",
        points: 20,
        answer_type: "final",
        final_format: "edge_list",
      },
    ],
  };
  const sharedSeqQ: MockExamQuestion = {
    ...EXAM_Q1,
    id: 304,
    parts: [
      {
        id: "shared",
        label: "א",
        prompt: "סדרה",
        points: 20,
        answer_type: "final",
        final_format: "sequence",
      },
    ],
  };
  const sharedRubricQ: MockExamQuestion = {
    ...EXAM_Q1,
    id: 305,
    parts: [{ id: "shared", label: "א", prompt: "הוכחה", points: 20, answer_type: "rubric" }],
  };

  it("ignores cleared empty drafts when routing shared part ids", () => {
    const secondNumberQ: MockExamQuestion = { ...sharedNumberQ, id: 306 };
    const owner = questionOfProblem(
      [sharedNumberQ, secondNumberQ],
      { code: "number_invalid", part_id: "shared", message: "bad" },
      {
        302: { shared: { chosen: null, value: "", ticked: [] } },
        306: { shared: { chosen: null, value: "not-a-number", ticked: [] } },
      },
    );
    expect(owner).toBe(306);
  });

  it("matches leaf answer_type and final_format against the error code", () => {
    const questions = [sharedChoiceQ, sharedNumberQ, sharedEdgeQ, sharedSeqQ, sharedRubricQ];
    const allAnswered = {
      301: { shared: { chosen: 0, value: "", ticked: [] } },
      302: { shared: { chosen: null, value: "bad", ticked: [] } },
      303: { shared: { chosen: null, value: "bad", ticked: [] } },
      304: { shared: { chosen: null, value: ",,,", ticked: [] } },
      305: { shared: { chosen: null, value: "", ticked: ["r1"] } },
    };

    expect(
      questionOfProblem(
        questions,
        { code: "number_invalid", part_id: "shared", message: "" },
        allAnswered,
      ),
    ).toBe(302);
    expect(
      questionOfProblem(
        questions,
        { code: "edge_invalid", part_id: "shared", message: "" },
        allAnswered,
      ),
    ).toBe(303);
    expect(
      questionOfProblem(
        questions,
        { code: "sequence_empty", part_id: "shared", message: "" },
        allAnswered,
      ),
    ).toBe(304);
    expect(
      questionOfProblem(
        questions,
        { code: "sequence_unclear", part_id: "shared", message: "" },
        allAnswered,
      ),
    ).toBe(304);
    expect(
      questionOfProblem(
        questions,
        { code: "choice_out_of_range", part_id: "shared", message: "" },
        allAnswered,
      ),
    ).toBe(301);
    expect(
      questionOfProblem(
        questions,
        { code: "unknown_rubric_items", part_id: "shared", message: "" },
        allAnswered,
      ),
    ).toBe(305);
    expect(
      questionOfProblem(
        questions,
        { code: "duplicate_ticks", part_id: "shared", message: "" },
        allAnswered,
      ),
    ).toBe(305);
  });
});

describe("examDraft storage validation", () => {
  const STARTED_AT = "2026-12-15T12:00:00Z";

  it("drops negative, float chosen values and __proto__ / non-numeric question keys", () => {
    window.localStorage.setItem(
      examDraftKey(77),
      JSON.stringify({
        startedAt: STARTED_AT,
        answers: {
          __proto__: { p1: { chosen: 0, value: "", ticked: [] } },
          garbage: { p1: { chosen: 0, value: "", ticked: [] } },
          101: {
            neg: { chosen: -1, value: "", ticked: [] },
            flt: { chosen: 1.5, value: "", ticked: [] },
            ok: { chosen: 2, value: "", ticked: [] },
          },
        },
      }),
    );
    const drafts = readExamDraft(77, STARTED_AT);
    expect(Object.keys(drafts)).toEqual(["101"]);
    expect(drafts["101"]).toEqual({ ok: { chosen: 2, value: "", ticked: [] } });
  });

  it("removes the localStorage key instead of storing {} when all drafts are empty", () => {
    writeExamDraft(77, STARTED_AT, { 101: { p1: { chosen: null, value: "42", ticked: [] } } });
    expect(window.localStorage.getItem(examDraftKey(77))).not.toBeNull();

    writeExamDraft(77, STARTED_AT, { 101: { p1: { chosen: null, value: "", ticked: [] } } });
    expect(window.localStorage.getItem(examDraftKey(77))).toBeNull();
  });

  it("persists paperDone and rejects non-boolean paperDone values", () => {
    writeExamDraft(78, STARTED_AT, {
      102: { q2c: { chosen: null, value: "", ticked: [], paperDone: true } },
    });
    expect(readExamDraft(78, STARTED_AT)).toEqual({
      102: { q2c: { chosen: null, value: "", ticked: [], paperDone: true } },
    });

    window.localStorage.setItem(
      examDraftKey(78),
      JSON.stringify({
        startedAt: STARTED_AT,
        answers: { 102: { q2c: { chosen: null, value: "", ticked: [], paperDone: "yes" } } },
      }),
    );
    expect(readExamDraft(78, STARTED_AT)).toEqual({});
  });
});

describe("examResults helpers", () => {
  it("computes ungraded count, open points capped by question headroom, and grading need", () => {
    const attempt = submittedAttempt();
    expect(ungradedSummary(attempt.question_results)).toEqual({ count: 1, openPoints: 25 });
    expect(questionNeedsGrading(attempt.question_results[0])).toBe(false);
    expect(questionNeedsGrading(attempt.question_results[1])).toBe(true);
  });

  it("ranks up to 3 biggest topic gaps by really-lost points, excluding ungraded rubric headroom", () => {
    const base = submittedAttempt();
    // In submittedAttempt(), Dynamic Programming Proofs has 30/55 with q2c (30pt rubric) ungraded
    // -> headroom cap is 25, so 0 points are really lost yet and it must not appear as a gap.
    expect(studyNextGaps(base)).toEqual([]);

    // Adding a question with both a really-lost MCQ (20pts) and an ungraded rubric (30pts)
    // counts only the 20 really-lost points.
    const mixedAttempt = {
      ...base,
      question_results: [
        ...base.question_results,
        {
          question_id: 201,
          position: 3,
          topic: "Graphs",
          correct: false,
          earned_points: 0,
          max_points: 50,
          part_results: [
            {
              part_id: "g_mcq",
              answer_type: "choice" as const,
              answered: true,
              counted: true,
              correct: false,
              earned: 0,
              points: 20,
              correct_index: 0,
            },
            {
              part_id: "g_rubric",
              answer_type: "rubric" as const,
              answered: false,
              counted: true,
              correct: false,
              earned: 0,
              points: 30,
              ticked: [],
            },
          ],
        },
      ],
      topic_scores: [
        { topic: "תכנון דינמי", earned_points: 50, max_points: 50 },
        { topic: "Small Gap", earned_points: 18, max_points: 20 },
        { topic: "Dynamic Programming Proofs", earned_points: 30, max_points: 55 },
        { topic: "Graphs", earned_points: 0, max_points: 50 },
        { topic: "Greedy", earned_points: 10, max_points: 20 },
        { topic: "Trees", earned_points: 5, max_points: 20 },
      ],
    };
    const gaps = studyNextGaps(mixedAttempt);
    expect(gaps.map((g) => [g.topic, g.lostPoints])).toEqual([
      ["Graphs", 20],
      ["Trees", 15],
      ["Greedy", 10],
    ]);
  });

  it("resolves referenced stimuli for a part and falls back to all question stimuli", () => {
    const graphStimulus = {
      kind: "graph" as const,
      id: "g1",
      title: "גרף",
      directed: false,
      nodes: [{ id: "A", label: "A" }],
      edges: [],
    };
    const q: MockExamQuestion = {
      ...EXAM_Q1,
      stimuli: [...EXAM_Q1.stimuli, graphStimulus],
      parts: [{ ...EXAM_Q1.parts[0], stimulus_refs: ["g1"] }, EXAM_Q1.parts[1]],
    };
    expect(partStimuliFor(q, q.parts[0]).map((s) => s.id)).toEqual(["g1"]);
    expect(partStimuliFor(q, q.parts[1]).map((s) => s.id)).toEqual(["s1", "g1"]);
  });
});

describe("parseRouteId", () => {
  it("accepts only positive safe decimal integer strings", () => {
    expect(parseRouteId("1")).toBe(1);
    expect(parseRouteId("42")).toBe(42);
    expect(parseRouteId(undefined)).toBeNull();
    expect(parseRouteId("")).toBeNull();
    expect(parseRouteId("0")).toBeNull();
    expect(parseRouteId("-5")).toBeNull();
    expect(parseRouteId("1.0")).toBeNull();
    expect(parseRouteId("1e2")).toBeNull();
    expect(parseRouteId(" 1 ")).toBeNull();
    expect(parseRouteId("+1")).toBeNull();
    expect(parseRouteId("999999999999999999999")).toBeNull();
  });
});
