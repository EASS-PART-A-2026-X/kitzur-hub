/**
 * The exam hint cards of one lecture: filtering by kind, the accent of an explicit mention, and
 * the timestamp action. The list is rendered alone, so its jumps are seen directly.
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { RADAR_SIGNAL_KIND, SPEAKER_ROLE } from "../src/api/generated";
import type { RadarHit, Segment } from "../src/api/types";
import { LectureRadarList } from "../src/components/lecture/LectureRadarList";
import { renderWithProviders } from "./render";

const HIT: RadarHit = {
  id: 1,
  lecture_id: 5,
  segment_index: 0,
  start_sec: 61,
  timestamp: "01:01",
  topic: "מקרי בסיס",
  signal_kind: RADAR_SIGNAL_KIND.EXPLICIT_EXAM,
  reason: "נאמר במפורש.",
  quote: "זה יהיה במבחן",
};
const EMPHASIS: RadarHit = {
  ...HIT,
  id: 2,
  start_sec: 71,
  signal_kind: RADAR_SIGNAL_KIND.EMPHASIS,
  reason: "הדגשה חוזרת.",
  quote: "שימו לב",
};
/** A student's words, which the model took for an explicit exam mention. */
const ASKED: RadarHit = {
  ...HIT,
  id: 3,
  segment_index: 1,
  start_sec: 81,
  reason: "המרצה הבטיח שאלה.",
  quote: "זה יהיה במבחן?",
};

/** One block by the lecturer and one by a student. */
const SEGMENTS: Segment[] = [
  { start_sec: 0, end_sec: 80, speaker: SPEAKER_ROLE.LECTURER, text: "זה יהיה במבחן" },
  { start_sec: 80, end_sec: 90, speaker: SPEAKER_ROLE.STUDENT, text: "זה יהיה במבחן?" },
];

/**
 * Render a lecture's hints.
 *
 * @param hits The hints.
 * @returns The jump handler, the section and a reader of the quotes on screen.
 */
function renderHints(hits: RadarHit[]) {
  const onJump = vi.fn();
  renderWithProviders(<LectureRadarList hits={hits} segments={SEGMENTS} onJump={onJump} />);
  const radar = within(screen.getByRole("region", { name: "רמזים למבחן" }));
  /** The quotes of the cards on screen. */
  const quotes = () =>
    radar.getAllByRole("listitem").map((card) => card.querySelector(".kh-quote-text")?.textContent);
  return { onJump, radar, quotes };
}

describe("Exam hint cards of a lecture", () => {
  it("accents only the lecturer's explicit mention and hides the reason of a student's", () => {
    const { radar } = renderHints([HIT, EMPHASIS, ASKED]);
    const cards = radar.getAllByRole("listitem");
    expect(cards.map((card) => card.hasAttribute("data-explicit"))).toEqual([true, false, false]);
    expect(within(cards[0]).getByText("נאמר במפורש.")).toBeInTheDocument();
    expect(within(cards[2]).getByText("נשאל בכיתה")).not.toHaveClass("kh-tag-accent");
    expect(radar.queryByText("המרצה הבטיח שאלה.")).toBeNull();
  });

  it("filters by the kinds its labels show", async () => {
    const { radar, quotes } = renderHints([HIT, EMPHASIS, ASKED]);
    const filter = within(radar.getByRole("group", { name: "סינון הרמזים" }));
    const explicit = filter.getByRole("button", { name: "נאמר שיופיע במבחן רמז אחד" });
    await userEvent.click(explicit);
    expect(explicit).toHaveAttribute("aria-pressed", "true");
    expect(quotes()).toEqual(["זה יהיה במבחן"]);
    expect(filter.getByRole("status")).toHaveTextContent("מוצג רמז אחד מתוך 3");

    await userEvent.click(filter.getByRole("button", { name: /^נשאל בכיתה/ }));
    expect(quotes()).toEqual(["זה יהיה במבחן", "זה יהיה במבחן?"]);

    await userEvent.click(filter.getByRole("button", { name: "ניקוי הסינון" }));
    expect(quotes()).toHaveLength(3);
    expect(filter.getByRole("button", { name: /^הכל/ })).toHaveFocus();
  });

  it("says on one compact row that there are no hints", () => {
    const { radar } = renderHints([]);
    expect(screen.getByRole("region", { name: "רמזים למבחן" })).toHaveClass("kh-la-radar-empty");
    expect(radar.getByRole("heading", { level: 2, name: "רמזים למבחן" })).toBeInTheDocument();
    expect(radar.getByText("בהרצאה הזו לא נמצאו רמזים למבחן.")).toBeInTheDocument();
    expect(radar.queryByRole("list")).toBeNull();
  });

  it("has no filters when every hint is of one kind", () => {
    const { radar } = renderHints([HIT, { ...HIT, id: 4 }]);
    expect(radar.queryByRole("group")).toBeNull();
    expect(radar.getByText("שני רמזים")).toBeInTheDocument();
  });

  it("jumps to the moment and quote of a filtered card", async () => {
    const { radar, onJump } = renderHints([HIT, ASKED]);
    await userEvent.click(radar.getByRole("button", { name: /^נשאל בכיתה/ }));
    await userEvent.click(radar.getByRole("button", { name: "מעבר לתמלול בדקה 1:21" }));
    expect(onJump).toHaveBeenCalledExactlyOnceWith(1, "זה יהיה במבחן?");
  });
});
