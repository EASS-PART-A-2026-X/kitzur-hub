/**
 * An exam hint whose words are a student's: labelled "asked in class" with no claim about the
 * lecturer, in the lecture's own list and in the course's.
 */
import { screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { RADAR_SIGNAL_KIND, SPEAKER_ROLE } from "../src/api/generated";
import type { RadarHit, SpeakerRole } from "../src/api/types";
import { RadarHitRow } from "../src/components/exams/RadarHitRow";
import { LectureRadarList } from "../src/components/lecture/LectureRadarList";
import { renderWithProviders } from "./render";

const ASKED = "נשאל בכיתה";
const KIND = "נאמר שיופיע במבחן";
const REASON = "המרצה הדגיש שזה במבחן";

const HIT: RadarHit = {
  id: 1,
  lecture_id: 5,
  segment_index: 0,
  start_sec: 10,
  timestamp: "00:10",
  topic: "Select",
  quote: "צריך לדעת להוכיח?",
  reason: REASON,
  signal_kind: RADAR_SIGNAL_KIND.EXPLICIT_EXAM,
};

/** The lecture page's list. @param speaker Who says the quote. @returns The element. */
function lectureList(speaker: SpeakerRole) {
  const segments = [{ start_sec: 10, end_sec: 20, speaker, text: HIT.quote }];
  return <LectureRadarList hits={[HIT]} segments={segments} onJump={vi.fn()} />;
}

/** The exams page's row. @param speaker Who says the quote. @returns The element. */
function courseRow(speaker: SpeakerRole) {
  return <RadarHitRow courseId={1} hit={{ ...HIT, speaker, lecture_title: "הרצאה 1" }} />;
}

/** Render inside a router. @param element What to render. */
function show(element: ReactElement) {
  renderWithProviders(<RouterProvider router={createMemoryRouter([{ path: "/", element }])} />);
}

describe.each([
  ["the lecture's hints", lectureList],
  ["the course's hints", courseRow],
])("%s", (_place, hint) => {
  it("say a student's words were asked in class, without crediting the lecturer", () => {
    show(hint(SPEAKER_ROLE.STUDENT));
    expect(screen.getByText(ASKED)).not.toHaveClass("kh-tag-accent");
    expect(screen.queryByText(KIND)).toBeNull();
    expect(screen.queryByText(REASON)).toBeNull();
  });

  it.each([SPEAKER_ROLE.LECTURER, SPEAKER_ROLE.UNKNOWN])(
    "keep the kind and reason of %s",
    (speaker) => {
      show(hint(speaker));
      expect(screen.getByText(KIND)).toHaveClass("kh-tag-accent");
      expect(screen.getByText(REASON)).toBeInTheDocument();
      expect(screen.queryByText(ASKED)).toBeNull();
    },
  );
});
