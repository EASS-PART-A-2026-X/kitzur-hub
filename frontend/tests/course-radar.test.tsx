/**
 * The course-wide exam radar on the exams page: shown with and without a confirmed template,
 * topic weights that filter the flagged moments, deep links into lectures, the empty state
 * and the show or hide toggle.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { RADAR_SIGNAL_KIND, SPEAKER_ROLE } from "../src/api/generated";
import type { CourseRadar, CourseRadarHit } from "../src/api/types";
import { hitsOfTopic } from "../src/lib/radar";
import { TEMPLATE } from "./examFixtures";
import { serveExams } from "./msw/exams";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

/** A hit of lecture 7, the base the radar fixture varies. */
const HIT: CourseRadarHit = {
  id: 1,
  lecture_id: 7,
  lecture_title: "הרצאה 1: תכנות דינמי",
  segment_index: 8,
  start_sec: 190,
  timestamp: "03:10",
  topic: "מקרי בסיס",
  signal_kind: RADAR_SIGNAL_KIND.EXPLICIT_EXAM,
  reason: "המרצה אומר במפורש שזה במבחן.",
  quote: "ובמבחן זו נקודה שבודקים",
  speaker: SPEAKER_ROLE.LECTURER,
};

/** Two topics: the busiest one twice (once in other spacing), the other once. */
const RADAR: CourseRadar = {
  hits: [
    HIT,
    {
      ...HIT,
      id: 2,
      segment_index: 18,
      timestamp: "09:45",
      topic: "אלגוריתם חמדני",
      signal_kind: RADAR_SIGNAL_KIND.COMMON_TRAP,
      reason: "מלכודת קלאסית.",
      quote: "עכשיו מלכודת קלאסית",
    },
    {
      ...HIT,
      id: 3,
      lecture_id: 8,
      lecture_title: "הרצאה 2: גרפים",
      segment_index: 2,
      timestamp: "01:05",
      topic: "מקרי  בסיס",
      signal_kind: RADAR_SIGNAL_KIND.EMPHASIS,
      reason: "הדגשה חוזרת.",
      quote: "שימו לב למקרי הבסיס",
    },
  ],
  topic_weights: [
    { topic: "מקרי בסיס", hit_count: 2, weight: 1, quotes: [] },
    { topic: "אלגוריתם חמדני", hit_count: 1, weight: 0.5, quotes: [] },
  ],
};

/**
 * Serve course 1's radar.
 *
 * @param radar What the radar endpoint returns.
 */
function serveRadar(radar: CourseRadar) {
  server.use(http.get(apiUrl("/courses/1/radar"), () => HttpResponse.json(radar)));
}

/** The radar section, once loaded. */
const radarSection = () => screen.findByRole("region", { name: "רמזים למבחן" });

/** The quotes of the hits now listed. */
const listedQuotes = () =>
  within(screen.getByRole("list", { name: "רמזים מההרצאות" }))
    .getAllByRole("listitem")
    .map((item) => item.querySelector(".kh-quote-text")?.textContent);

describe("Course radar on the exams page", () => {
  it("shows under the empty template state", async () => {
    serveExams({ template: null, past_exam_count: 2 });
    serveRadar(RADAR);
    renderRoute("/courses/1/exams");
    expect(await screen.findByRole("button", { name: "חילוץ תבנית ממבחני העבר" })).toBeEnabled();
    const section = await radarSection();
    expect(within(section).getByText(/מקבלים משקל גבוה יותר במבחנים לדוגמה/)).toBeInTheDocument();
    expect(await within(section).findByText("ובמבחן זו נקודה שבודקים")).toBeInTheDocument();
  });

  it("shows under a confirmed template and its mock exams", async () => {
    serveExams({ template: TEMPLATE, past_exam_count: 1 });
    serveRadar(RADAR);
    renderRoute("/courses/1/exams");
    expect(await screen.findByRole("region", { name: "תבנית מאושרת" })).toBeInTheDocument();
    const section = await radarSection();
    expect(await within(section).findByText("עכשיו מלכודת קלאסית")).toBeInTheDocument();
  });

  it("lists weighted topics and every hit with its lecture, kind, reason and quote", async () => {
    serveExams({ template: null, past_exam_count: 0 });
    serveRadar(RADAR);
    renderRoute("/courses/1/exams");
    const section = await radarSection();
    const topics = await within(section).findByRole("list", { name: "משקל הנושאים" });
    const chips = within(topics).getAllByRole("button");
    expect(chips.map((chip) => chip.textContent)).toEqual([
      "הכל",
      "מקרי בסיסשני רמזים",
      "אלגוריתם חמדנירמז אחד",
    ]);
    expect(chips[0]).toHaveAttribute("aria-pressed", "true");

    expect(listedQuotes()).toHaveLength(3);
    expect(within(section).getByText("טעות נפוצה")).toHaveClass("kh-tag");
    expect(within(section).getByText("נאמר שיופיע במבחן")).toHaveClass("kh-tag-accent");
    expect(within(section).getByText("הודגש במיוחד")).not.toHaveClass("kh-tag-accent");
    expect(within(section).getByText("מלכודת קלאסית.")).toBeInTheDocument();
    expect(within(section).getByText("הרצאה 2: גרפים")).toBeInTheDocument();
  });

  it("filters hits by topic and clears the filter", async () => {
    serveExams({ template: null, past_exam_count: 0 });
    serveRadar(RADAR);
    renderRoute("/courses/1/exams");
    const section = await radarSection();
    const chip = await within(section).findByRole("button", { name: /^מקרי בסיס/ });

    await userEvent.click(chip);
    expect(chip).toHaveAttribute("aria-pressed", "true");
    // The differently spaced topic counts under the same weight, as the server grouped it.
    expect(listedQuotes()).toEqual(["ובמבחן זו נקודה שבודקים", "שימו לב למקרי הבסיס"]);

    await userEvent.click(chip);
    expect(listedQuotes()).toHaveLength(3);

    await userEvent.click(within(section).getByRole("button", { name: /^אלגוריתם חמדני/ }));
    expect(listedQuotes()).toEqual(["עכשיו מלכודת קלאסית"]);
    await userEvent.click(within(section).getByRole("button", { name: "הכל" }));
    expect(listedQuotes()).toHaveLength(3);
  });

  it("links each hit's timestamp to its lecture segment", async () => {
    serveExams({ template: null, past_exam_count: 0 });
    serveRadar(RADAR);
    renderRoute("/courses/1/exams");
    const section = await radarSection();
    const link = await within(section).findByRole("link", {
      name: "לקטע בתמלול של הרצאה 2: גרפים ב-01:05",
    });
    expect(link).toHaveAttribute("href", "/courses/1/lectures/8?seg=2");
    expect(link).toHaveAttribute("dir", "ltr");
    expect(link).toHaveTextContent("▶ 01:05");
    expect(
      within(section).getByRole("link", { name: "לקטע בתמלול של הרצאה 1: תכנות דינמי ב-03:10" }),
    ).toHaveAttribute("href", "/courses/1/lectures/7?seg=8");
  });

  it("shows a short empty state before any lecture is analyzed", async () => {
    serveExams({ template: null, past_exam_count: 0 });
    renderRoute("/courses/1/exams");
    const section = await radarSection();
    expect(
      await within(section).findByText(
        "עוד לא סוכמו הרצאות בקורס. סכמו הרצאה, והרמזים שהמרצה נתן יופיעו כאן.",
      ),
    ).toBeInTheDocument();
    expect(within(section).queryByRole("list")).toBeNull();
  });

  it("hides and shows the radar on request", async () => {
    serveExams({ template: null, past_exam_count: 0 });
    serveRadar(RADAR);
    renderRoute("/courses/1/exams");
    const section = await radarSection();
    await within(section).findByText("עכשיו מלכודת קלאסית");
    const toggle = within(section).getByRole("button", { name: "הסתרת הרמזים" });
    expect(toggle).toHaveAttribute("aria-expanded", "true");

    await userEvent.click(toggle);
    expect(within(section).queryByText("עכשיו מלכודת קלאסית")).toBeNull();
    await userEvent.click(within(section).getByRole("button", { name: "הצגת הרמזים" }));
    await waitFor(() =>
      expect(within(section).getByText("עכשיו מלכודת קלאסית")).toBeInTheDocument(),
    );
  });
});

describe("hitsOfTopic", () => {
  // Also read by backend/tests/test_radar_topic_pairs.py, so neither side can change its key alone.
  const pairs: { topics: [string, string]; same: boolean }[] = JSON.parse(
    readFileSync(
      resolve(import.meta.dirname, "../../backend/tests/fixtures/radar_topic_pairs.json"),
      "utf8",
    ),
  );

  it.each(pairs)("groups $topics as the server does", ({ topics: [chosen, other], same }) => {
    expect(hitsOfTopic([{ ...HIT, topic: other }], chosen)).toHaveLength(same ? 1 : 0);
  });
});
