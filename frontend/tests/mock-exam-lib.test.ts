/**
 * Unit tests for mock exam helpers, localStorage draft validation and strict route id parsing.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { MockExamQuestion } from "../src/api/types";
import { parseRouteId } from "../src/hooks/useCourseRoute";
import { examDraftKey, readExamDraft, writeExamDraft } from "../src/lib/examDraft";
import { isComplete, questionOfProblem, questionProgress } from "../src/lib/mockExam";
import { EXAM_Q1, EXAM_Q2 } from "./mockExamFixtures";

afterEach(() => window.localStorage.clear());

describe("questionProgress", () => {
  it("subtracts rubric-only parts from choose_k required count without over-counting", () => {
    // EXAM_Q2 has choose_k=2 across 2 answerable + 1 rubric-only -> required is 1.
    const empty = questionProgress(EXAM_Q2, {});
    expect(empty).toEqual({ answered: 0, required: 1, answerable: 2 });
    expect(isComplete(empty)).toBe(false);

    const oneDone = questionProgress(EXAM_Q2, {
      q2b: { chosen: 1, value: "", ticked: [] },
    });
    expect(oneDone).toEqual({ answered: 1, required: 1, answerable: 2 });
    expect(isComplete(oneDone)).toBe(true);
  });

  it("reports answerable=0 for paper-only rubric questions", () => {
    const rubricOnly: MockExamQuestion = {
      ...EXAM_Q1,
      id: 201,
      parts: [{ id: "r1", label: "א", prompt: "הוכיחו", points: 50, answer_type: "rubric" }],
    };
    const progress = questionProgress(rubricOnly, {});
    expect(progress).toEqual({ answered: 0, required: 0, answerable: 0 });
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
