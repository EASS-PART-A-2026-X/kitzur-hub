/**
 * Quotes whose payload does not say who spoke: the serif is the lecturer's voice, so they use the
 * neutral quote style.
 */
import { screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it } from "vitest";
import { RADAR_SIGNAL_KIND, SPEAKER_ROLE } from "../src/api/generated";
import { RadarHitRow } from "../src/components/exams/RadarHitRow";
import { PartRewatch } from "../src/components/practice/PartRewatch";
import { renderWithProviders } from "./render";

const QUOTE = "זו נקודה שבודקים";
const MOMENT = { lecture_id: 7, segment_index: 8, timestamp: "03:10", quote: QUOTE };
const HIT = {
  ...MOMENT,
  id: 1,
  lecture_title: "הרצאה 1",
  start_sec: 190,
  topic: "מקרי בסיס",
  reason: "נאמר במפורש",
  signal_kind: RADAR_SIGNAL_KIND.STUDENT_QA,
  speaker: SPEAKER_ROLE.UNKNOWN,
};

describe("A quote with no named speaker", () => {
  it.each([
    ["the course radar", <RadarHitRow key="radar" courseId={1} hit={HIT} />],
    ["a rewatch link", <PartRewatch key="rewatch" courseId={1} grounding={MOMENT} />],
  ])("is not set in the lecturer's serif in %s", (_place, element) => {
    renderWithProviders(<RouterProvider router={createMemoryRouter([{ path: "/", element }])} />);
    expect(screen.getByText(QUOTE).closest(".kh-quote")).toHaveClass("kh-quote-other");
  });
});
