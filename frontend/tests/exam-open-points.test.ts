/**
 * Unit tests for what a submitted exam still leaves open and what to study next, with "choose k"
 * counted like backend/app/grading.py.
 */
import { describe, expect, it } from "vitest";
import type {
  MockExamAttemptDetail,
  PartGrounding,
  PartResult,
  PracticePart,
  QuestionGradeResult,
} from "../src/api/types";
import { questionNeedsGrading, ungradedSummary } from "../src/lib/examOpenPoints";
import { studyNextGaps } from "../src/lib/examResults";
import { EXAM_Q1, MOCK_EXAM_PUBLIC, submittedAttempt } from "./mockExamFixtures";

/** One leaf of a test question: its points and what it earned; `null` is an ungraded rubric. */
interface Leaf {
  id: string;
  points: number;
  earned: number | null;
  counted?: boolean;
  /** Start of the lecture moment that teaches it. */
  taught?: string;
}

/** One top-level part, which holds its leaves as sub-parts when it has more than one. */
interface TestPart {
  leaves: Leaf[];
  taught?: string;
}

const TOPIC = "Graphs";

/**
 * Build a lecture moment.
 *
 * @param timestamp Its start, or undefined for none.
 * @returns The grounding.
 */
function moment(timestamp: string | undefined): PartGrounding | null {
  return timestamp ? { lecture_id: 10, segment_index: 1, timestamp, quote: null } : null;
}

/**
 * Build a submitted attempt holding one question.
 *
 * @param parts The question's top-level parts.
 * @param chooseK How many parts count, or null when all do.
 * @param maxPoints The most the question can score.
 * @returns The attempt.
 */
function attemptOf(
  parts: TestPart[],
  chooseK: number | null,
  maxPoints: number,
): MockExamAttemptDetail {
  const leaves = parts.flatMap((part) => part.leaves);
  const earned = leaves
    .filter((leaf) => leaf.counted !== false)
    .reduce((sum, leaf) => sum + (leaf.earned ?? 0), 0);
  const toPart = (leaf: Leaf): PracticePart => ({
    id: leaf.id,
    label: leaf.id,
    points: leaf.points,
    answer_type: "rubric",
    grounding: moment(leaf.taught),
  });
  const question = {
    ...EXAM_Q1,
    topic: TOPIC,
    choose_k: chooseK,
    parts: parts.map((part, index) =>
      part.leaves.length === 1
        ? toPart(part.leaves[0])
        : {
            id: `container${index}`,
            label: `${index}`,
            points: part.leaves.reduce((sum, leaf) => sum + leaf.points, 0),
            grounding: moment(part.taught),
            sub_parts: part.leaves.map(toPart),
          },
    ),
  };
  const result: QuestionGradeResult = {
    question_id: question.id,
    position: 1,
    topic: TOPIC,
    correct: false,
    earned_points: earned,
    max_points: maxPoints,
    part_results: leaves.map(
      (leaf): PartResult => ({
        part_id: leaf.id,
        answer_type: "rubric",
        answered: leaf.earned !== null,
        counted: leaf.counted ?? true,
        correct: false,
        earned: leaf.earned ?? 0,
        points: leaf.points,
        ticked: [],
      }),
    ),
  };
  return submittedAttempt({
    exam: { ...MOCK_EXAM_PUBLIC, questions: [question] },
    question_results: [result],
    topic_scores: [{ topic: TOPIC, earned_points: earned, max_points: maxPoints }],
  });
}

describe("open points", () => {
  it("counts an ungraded rubric part of the default attempt", () => {
    const attempt = submittedAttempt();
    const [q1, q2] = attempt.exam.questions;
    // The part is worth 25, but 80 points are only 20 below the exam's cap.
    expect(ungradedSummary(attempt)).toEqual({ count: 1, openPoints: 20 });
    expect(questionNeedsGrading(q1, attempt.question_results[0])).toBe(false);
    expect(questionNeedsGrading(q2, attempt.question_results[1])).toBe(true);
  });

  it("leaves nothing open once a bonus exam's score reached its cap", () => {
    const attempt = submittedAttempt({ earned_points: 105, capped_points: 100 });
    expect(ungradedSummary(attempt)).toEqual({ count: 0, openPoints: 0 });
  });

  it("adds only the best k parts of a blank choose-k question", () => {
    // The seeded Q4: wrong final sub-parts are lost, and 6, 5 and 6 rubric points are open.
    const attempt = attemptOf(
      [
        {
          leaves: [
            { id: "a1", points: 9, earned: 0 },
            { id: "a2", points: 6, earned: null },
          ],
        },
        {
          leaves: [
            { id: "b1", points: 10, earned: 0 },
            { id: "b2", points: 5, earned: null },
          ],
        },
        {
          leaves: [
            { id: "c1", points: 9, earned: 0 },
            { id: "c2", points: 6, earned: null },
          ],
        },
      ],
      2,
      30,
    );
    expect(ungradedSummary(attempt).openPoints).toBe(12);
    expect(studyNextGaps(attempt)[0].lostPoints).toBe(18);
  });

  it("takes the replaced part's points off what an ungraded part can add", () => {
    // The seeded Q3: C at 10 replaces one 3, so 13 is the best total and 7 are open.
    const attempt = attemptOf(
      [
        { leaves: [{ id: "a", points: 10, earned: 3 }] },
        { leaves: [{ id: "b", points: 10, earned: 3 }] },
        { leaves: [{ id: "c", points: 10, earned: null, counted: false }] },
      ],
      2,
      20,
    );
    expect(ungradedSummary(attempt)).toEqual({ count: 1, openPoints: 7 });
  });

  it.each([
    { name: "below full marks", graded: 8, open: 8 },
    { name: "at full marks", graded: 10, open: 10 },
  ])("is final when a skipped part cannot beat the counted ones, $name", ({ graded, open }) => {
    const attempt = attemptOf(
      [
        { leaves: [{ id: "a", points: 10, earned: graded }] },
        { leaves: [{ id: "b", points: 10, earned: graded }] },
        { leaves: [{ id: "c", points: open, earned: null, counted: false }] },
      ],
      2,
      20,
    );
    expect(ungradedSummary(attempt)).toEqual({ count: 0, openPoints: 0 });
    expect(questionNeedsGrading(attempt.exam.questions[0], attempt.question_results[0])).toBe(
      false,
    );
  });
});

describe("what to study next", () => {
  it("ranks up to 3 topics by really lost points, leaving open points out", () => {
    expect(studyNextGaps(submittedAttempt())).toEqual([]);

    const mixed = attemptOf(
      [
        { leaves: [{ id: "lost", points: 20, earned: 0 }] },
        { leaves: [{ id: "open", points: 30, earned: null }] },
      ],
      null,
      50,
    );
    const gaps = studyNextGaps({
      ...mixed,
      topic_scores: [
        { topic: "Small Gap", earned_points: 18, max_points: 20 },
        ...mixed.topic_scores,
        { topic: "Greedy", earned_points: 10, max_points: 20 },
        { topic: "Trees", earned_points: 5, max_points: 20 },
      ],
    });
    expect(gaps.map((gap) => [gap.topic, gap.lostPoints])).toEqual([
      [TOPIC, 20],
      ["Trees", 15],
      ["Greedy", 10],
    ]);
  });

  it("links the missed part, not one that choose-k left out", () => {
    const attempt = attemptOf(
      [
        { leaves: [{ id: "a", points: 10, earned: 0, counted: false, taught: "01:00" }] },
        { leaves: [{ id: "b", points: 10, earned: 4, taught: "02:00" }] },
      ],
      1,
      10,
    );
    expect(studyNextGaps(attempt)[0].grounding?.timestamp).toBe("02:00");
  });

  it("judges a grounded parent by its sub-parts", () => {
    const right = { id: "a1", points: 5, earned: 5 };
    const missed = { id: "b1", points: 5, earned: 0 };
    const timestampOf = (parts: TestPart[]) =>
      studyNextGaps(attemptOf(parts, null, 20))[0].grounding?.timestamp;

    // The first parent is fully right; the second lost points in a sub-part without a moment.
    expect(
      timestampOf([
        { taught: "01:00", leaves: [right, { ...right, id: "a2" }] },
        { taught: "02:00", leaves: [{ ...right, id: "b0" }, missed] },
      ]),
    ).toBe("02:00");
    // A sub-part's own moment is closer to the mistake than its parent's.
    expect(
      timestampOf([{ taught: "01:00", leaves: [right, { ...missed, taught: "03:00" }] }]),
    ).toBe("03:00");
  });
});
