/**
 * Pure practice helpers: leaf parts, drafts to answers, key display, points and graph geometry.
 */
import { describe, expect, it } from "vitest";
import {
  awaitsSelfGrading,
  missedGroundings,
} from "../src/components/practice/practiceSessionHelpers";
import { GRAPH_LAYOUT } from "../src/config/graph";
import { formatPoints } from "../src/lib/format";
import { edgeLine, layoutEdges, placeNodes } from "../src/lib/graphLayout";
import { byPosition } from "../src/lib/keys";
import {
  collectAnswers,
  collectTicks,
  EMPTY_DRAFT,
  formatFinalKey,
  leafParts,
  practiceLectures,
  toAnswer,
} from "../src/lib/practice";
import { LECTURE } from "./fixtures";
import { RICH_Q, RICH_RESULT, RICH_SUBMITTED } from "./practiceFixtures";

const [CHOICE_PART, CONTAINER, NUMBER_PART] = RICH_Q.parts;

describe("leafParts", () => {
  it("replaces a container with its sub-parts, in order", () => {
    expect(leafParts(RICH_Q.parts).map((part) => part.id)).toEqual(["a", "b1", "b2", "c"]);
  });
});

describe("toAnswer", () => {
  it("leaves untouched parts unanswered", () => {
    for (const part of leafParts(RICH_Q.parts)) {
      expect(toAnswer(part, EMPTY_DRAFT)).toBeNull();
    }
  });

  it("trims a final value and drops a blank one", () => {
    expect(toAnswer(NUMBER_PART, { ...EMPTY_DRAFT, value: " 7 " })).toEqual({
      answer_type: "final",
      part_id: "c",
      value: "7",
    });
    expect(toAnswer(NUMBER_PART, { ...EMPTY_DRAFT, value: "   " })).toBeNull();
  });

  it("never sends a rubric part with the answers", () => {
    const rubric = CONTAINER.sub_parts?.[1] ?? CONTAINER;
    expect(toAnswer(rubric, { ...EMPTY_DRAFT, ticked: ["cut"] })).toBeNull();
  });

  it("keeps a choice of index 0", () => {
    expect(toAnswer(CHOICE_PART, { ...EMPTY_DRAFT, chosen: 0 })).toEqual({
      answer_type: "choice",
      part_id: "a",
      chosen_index: 0,
    });
  });
});

describe("awaitsSelfGrading", () => {
  it("waits only when the unsaved rubric is all that is missing", () => {
    // Its edge list is wrong, so the question is a mistake whatever the rubric gives.
    expect(awaitsSelfGrading(RICH_Q, RICH_SUBMITTED)).toBe(false);
    const onlyRubricLeft = {
      ...RICH_SUBMITTED,
      part_results: RICH_SUBMITTED.part_results.map((part) =>
        part.part_id === "b1" ? { ...part, correct: true, earned: 6 } : part,
      ),
    };
    expect(awaitsSelfGrading(RICH_Q, onlyRubricLeft)).toBe(true);
    expect(awaitsSelfGrading(RICH_Q, RICH_RESULT)).toBe(false);
    expect(awaitsSelfGrading(RICH_Q, undefined)).toBe(false);
  });

  it("waits when ticking a rubric would push out the wrong part that counts now", () => {
    const [choice, final] = RICH_RESULT.part_results;
    const proof = { id: "p", label: "ב", points: 10, answer_type: "rubric" as const };
    const question = { ...RICH_Q, choose_k: 1, parts: [CHOICE_PART, proof] };
    const wrong = { ...choice, correct: false, earned: 0 };
    const unticked = {
      ...final,
      part_id: "p",
      answer_type: "rubric" as const,
      answered: false,
      counted: false,
      points: 10,
    };
    const result = { ...RICH_SUBMITTED, earned_points: 0, part_results: [wrong, unticked] };
    expect(awaitsSelfGrading(question, result)).toBe(true);
    expect(awaitsSelfGrading({ ...question, choose_k: null }, result)).toBe(false);
  });
});

describe("collectAnswers", () => {
  it("sends only answered leaves", () => {
    expect(collectAnswers(RICH_Q.parts, { c: { ...EMPTY_DRAFT, value: "9" } })).toEqual([
      { answer_type: "final", part_id: "c", value: "9" },
    ]);
  });
});

describe("collectTicks", () => {
  it("sends every rubric part, an untouched one with no ticks", () => {
    expect(collectTicks(RICH_Q.parts, {})).toEqual([
      { answer_type: "rubric", part_id: "b2", ticked: [] },
    ]);
    expect(collectTicks(RICH_Q.parts, { b2: { ...EMPTY_DRAFT, ticked: ["light"] } })).toEqual([
      { answer_type: "rubric", part_id: "b2", ticked: ["light"] },
    ]);
  });
});

describe("formatFinalKey", () => {
  it("writes each format as a student would type it", () => {
    expect(formatFinalKey({ format: "number", value: 9, tolerance: 0.5 })).toBe("9 ± 0.5");
    expect(formatFinalKey({ format: "number", value: 9, tolerance: 0 })).toBe("9");
    expect(formatFinalKey({ format: "number", value: 0.1 + 0.2, tolerance: 0 })).toBe("0.3");
    expect(formatFinalKey({ format: "number", value: 1e-7, tolerance: 1e-9 })).toBe("1e-7 ± 1e-9");
    expect(formatFinalKey({ format: "number", value: 0.0000125, tolerance: 0 })).toBe("0.0000125");
    expect(formatFinalKey({ format: "number", value: 0, tolerance: 0 })).toBe("0");
    expect(
      formatFinalKey({
        format: "sequence",
        items: ["0", "0", "1"],
        ordered: true,
        case_sensitive: false,
      }),
    ).toBe("0, 0, 1");
    expect(
      formatFinalKey({
        format: "edge_list",
        edges: [
          ["A", "B"],
          ["C", "D"],
        ],
        ordered: false,
        directed: false,
      }),
    ).toBe("A-B, C-D");
    expect(
      formatFinalKey({
        format: "exact_string",
        value: "abab",
        case_sensitive: false,
        ignore_whitespace: true,
      }),
    ).toBe("abab");
  });
});

describe("practiceLectures", () => {
  it("offers lectures with a transcript and suggests the newest added", () => {
    const older = { ...LECTURE, id: 3 };
    const empty = { ...LECTURE, id: 9, segment_count: 0 };
    expect(practiceLectures([LECTURE, older, empty])).toEqual({
      usable: [LECTURE, older],
      newest: LECTURE.id,
    });
    expect(practiceLectures([empty])).toEqual({ usable: [], newest: null });
  });
});

describe("missedGroundings", () => {
  it("leaves out a part that choose-k did not count", () => {
    /** A lecture moment. @param segment_index Its segment. */
    const moment = (segment_index: number) => ({ lecture_id: 5, segment_index, timestamp: "1:00" });
    const parts = RICH_Q.parts.map((part) =>
      part.sub_parts
        ? {
            ...part,
            sub_parts: part.sub_parts.map((sub) => ({ ...sub, grounding: moment(1) })),
          }
        : { ...part, grounding: moment(part.id === "c" ? 2 : 3) },
    );
    expect(missedGroundings({ ...RICH_Q, parts }, RICH_RESULT)).toEqual([moment(1)]);
  });
});

describe("formatPoints", () => {
  it("drops trailing zeros and rounds to two places", () => {
    expect(formatPoints(10)).toBe("10");
    expect(formatPoints(2.5)).toBe("2.5");
    expect(formatPoints(1 / 3)).toBe("0.33");
  });
});

describe("byPosition", () => {
  it("keys each item by its index", () => {
    expect(byPosition(["a", "a"])).toEqual([
      { key: "0", value: "a" },
      { key: "1", value: "a" },
    ]);
  });
});

describe("graph layout", () => {
  it("insets given coordinates so edge nodes are whole, and puts the rest on a circle", () => {
    const places = placeNodes([
      { id: "A", label: "A", x: 0, y: 100 },
      { id: "B", label: "B" },
    ]);
    const inset = GRAPH_LAYOUT.NODE_RADIUS + GRAPH_LAYOUT.NODE_MARGIN;
    expect(places.get("A")).toEqual({ x: inset, y: GRAPH_LAYOUT.VIEW - inset });
    const b = places.get("B");
    expect(b && Math.hypot(b.x - GRAPH_LAYOUT.CENTER, b.y - GRAPH_LAYOUT.CENTER)).toBeCloseTo(
      GRAPH_LAYOUT.CIRCLE_RADIUS,
    );
  });

  it("starts the circle at the top", () => {
    const top = placeNodes([{ id: "A", label: "A" }]).get("A");
    expect(top?.x).toBeCloseTo(GRAPH_LAYOUT.CENTER);
    expect(top?.y).toBeCloseTo(GRAPH_LAYOUT.CENTER - GRAPH_LAYOUT.CIRCLE_RADIUS);
  });

  it("trims an edge to the node circles and sets the label beside it", () => {
    const line = edgeLine({ x: 0, y: 0 }, { x: 40, y: 0 });
    expect(line.from).toEqual({ x: GRAPH_LAYOUT.NODE_RADIUS, y: 0 });
    expect(line.to).toEqual({ x: 40 - GRAPH_LAYOUT.NODE_RADIUS, y: 0 });
    expect(line.label.x).toBeCloseTo(20);
    expect(line.label.y).toBeCloseTo(GRAPH_LAYOUT.LABEL_OFFSET);
  });

  it("does not divide by zero on two nodes at one place", () => {
    const line = edgeLine({ x: 5, y: 5 }, { x: 5, y: 5 });
    expect(Number.isFinite(line.from.x)).toBe(true);
  });

  it("shifts weight labels away when two crossing chords meet at the same midpoint", () => {
    const places = placeNodes([
      { id: "A", label: "A", x: 10, y: 10 },
      { id: "B", label: "B", x: 90, y: 90 },
      { id: "C", label: "C", x: 90, y: 10 },
      { id: "D", label: "D", x: 10, y: 90 },
    ]);
    const [first, second] = layoutEdges(
      [
        { source: "A", target: "B", weight: "7" },
        { source: "C", target: "D", weight: "9" },
      ],
      places,
    );
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    if (first && second) {
      const gap = Math.hypot(first.label.x - second.label.x, first.label.y - second.label.y);
      expect(gap).toBeGreaterThan(GRAPH_LAYOUT.LABEL_CLEARANCE);
    }
  });
});
