/**
 * The course-wide exam radar on the exams page: shown with and without a confirmed template,
 * topic boxes and hint kinds that filter the flagged moments, deep links into lectures, the empty
 * states and the show or hide toggle.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { RADAR_SIGNAL_KIND, SPEAKER_ROLE } from "../src/api/generated";
import type { CourseRadar, CourseRadarHit } from "../src/api/types";
import { hitsOfTopics } from "../src/lib/radar";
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

/** The same radar with a student's question the model took for an explicit exam mention. */
const RADAR_WITH_QUESTION: CourseRadar = {
  hits: [
    ...RADAR.hits,
    {
      ...HIT,
      id: 4,
      segment_index: 30,
      timestamp: "15:20",
      topic: "אלגוריתם חמדני",
      reason: "המרצה הבטיח שאלה כזו.",
      quote: "זה יהיה במבחן?",
      speaker: SPEAKER_ROLE.STUDENT,
    },
  ],
  topic_weights: [RADAR.topic_weights[0], { ...RADAR.topic_weights[1], hit_count: 2, weight: 1 }],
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

/**
 * Open the exams page with a radar and wait for its filters.
 *
 * @param radar What the radar endpoint returns.
 * @returns The radar section, its filter bar and its topic list.
 */
async function openRadar(radar: CourseRadar) {
  serveExams({ template: null, past_exam_count: 0 });
  serveRadar(radar);
  renderRoute("/courses/1/exams");
  const section = await radarSection();
  const filter = await within(section).findByRole("group", { name: "סינון הרמזים" });
  const topics = within(section).getByRole("list", { name: "משקל הנושאים" });
  return { section, filter: within(filter), topics: within(topics) };
}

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
    const { section, filter, topics } = await openRadar(RADAR);
    const boxes = topics.getAllByRole("button");
    expect(boxes).toHaveLength(2);
    // The lecturer said the first topic will be on the exam.
    expect(boxes[0]).toHaveAccessibleName("מקרי בסיס נאמר שיופיע במבחן שני רמזים");
    expect(boxes[1]).toHaveAccessibleName("אלגוריתם חמדני רמז אחד");
    for (const box of boxes) expect(box).toHaveAttribute("aria-pressed", "false");
    const all = filter.getByRole("button", { name: "הכל 3 רמזים" });
    expect(all).toHaveAttribute("aria-pressed", "true");
    expect(filter.getByRole("status")).toBeEmptyDOMElement();

    expect(listedQuotes()).toHaveLength(3);
    const hits = within(within(section).getByRole("list", { name: "רמזים מההרצאות" }));
    expect(hits.getByText("טעות נפוצה")).toHaveClass("kh-tag");
    expect(hits.getByText("נאמר שיופיע במבחן")).toHaveClass("kh-tag-accent");
    expect(hits.getByText("הודגש במיוחד")).not.toHaveClass("kh-tag-accent");
    expect(hits.getByText("מלכודת קלאסית.")).toBeInTheDocument();
    expect(hits.getByText("הרצאה 2: גרפים")).toBeInTheDocument();
    const cards = hits.getAllByRole("listitem");
    expect(cards.map((card) => card.hasAttribute("data-explicit"))).toEqual([true, false, false]);
  });

  it("shows the hits of every chosen topic box and drops a box clicked again", async () => {
    const { filter, topics } = await openRadar(RADAR);
    const base = topics.getByRole("button", { name: /^מקרי בסיס/ });
    const greedy = topics.getByRole("button", { name: /^אלגוריתם חמדני/ });

    await userEvent.click(base);
    expect(base).toHaveAttribute("aria-pressed", "true");
    // The differently spaced topic counts under the same weight, as the server grouped it.
    expect(listedQuotes()).toEqual(["ובמבחן זו נקודה שבודקים", "שימו לב למקרי הבסיס"]);
    expect(filter.getByRole("status")).toHaveTextContent("מוצגים שני רמזים מתוך 3");

    await userEvent.click(greedy);
    expect(greedy).toHaveAttribute("aria-pressed", "true");
    expect(listedQuotes()).toHaveLength(3);

    await userEvent.click(base);
    expect(base).toHaveAttribute("aria-pressed", "false");
    expect(listedQuotes()).toEqual(["עכשיו מלכודת קלאסית"]);
    expect(filter.getByRole("status")).toHaveTextContent("מוצג רמז אחד מתוך 3");
  });

  it.each([/^הכל/, "ניקוי הסינון"])("clears both filters with %s", async (name) => {
    const { filter, topics } = await openRadar(RADAR);
    const base = topics.getByRole("button", { name: /^מקרי בסיס/ });
    const emphasis = filter.getByRole("button", { name: /^הודגש במיוחד/ });
    await userEvent.click(base);
    await userEvent.click(emphasis);
    expect(listedQuotes()).toEqual(["שימו לב למקרי הבסיס"]);
    const all = filter.getByRole("button", { name: /^הכל/ });
    expect(all).toHaveAttribute("aria-pressed", "false");

    await userEvent.click(filter.getByRole("button", { name }));
    expect(listedQuotes()).toHaveLength(3);
    for (const button of [base, emphasis]) expect(button).toHaveAttribute("aria-pressed", "false");
    expect(all).toHaveAttribute("aria-pressed", "true");
    expect(all).toHaveFocus();
    expect(filter.queryByRole("button", { name: "ניקוי הסינון" })).toBeNull();
  });

  it("filters by kind, counting a student's words as asked in class", async () => {
    const { section, filter } = await openRadar(RADAR_WITH_QUESTION);
    const explicit = filter.getByRole("button", { name: "נאמר שיופיע במבחן רמז אחד" });
    const asked = filter.getByRole("button", { name: "נשאל בכיתה רמז אחד" });

    await userEvent.click(explicit);
    expect(listedQuotes()).toEqual(["ובמבחן זו נקודה שבודקים"]);

    await userEvent.click(asked);
    expect(listedQuotes()).toEqual(["ובמבחן זו נקודה שבודקים", "זה יהיה במבחן?"]);

    await userEvent.click(explicit);
    expect(listedQuotes()).toEqual(["זה יהיה במבחן?"]);
    const hits = within(within(section).getByRole("list", { name: "רמזים מההרצאות" }));
    expect(hits.getByText("נשאל בכיתה")).not.toHaveClass("kh-tag-accent");
    expect(hits.getByRole("listitem")).not.toHaveAttribute("data-explicit");
    expect(hits.queryByText("המרצה הבטיח שאלה כזו.")).toBeNull();
  });

  it("offers only the kinds that were found, and none when there is just one", async () => {
    const { filter } = await openRadar({ ...RADAR, hits: [HIT] });
    expect(filter.getAllByRole("button")).toHaveLength(1);
  });

  it("offers a way back when no hit matches both filters", async () => {
    const { section, filter, topics } = await openRadar(RADAR);
    await userEvent.click(topics.getByRole("button", { name: /^אלגוריתם חמדני/ }));
    await userEvent.click(filter.getByRole("button", { name: /^הודגש במיוחד/ }));
    expect(within(section).getByText(/אין רמזים שמתאימים לסינון הזה/)).toBeInTheDocument();
    expect(filter.getByRole("status")).toHaveTextContent("מוצגים 0 מתוך 3 רמזים");
    expect(within(section).queryByRole("list", { name: "רמזים מההרצאות" })).toBeNull();

    await userEvent.click(within(section).getByRole("button", { name: "הצגת כל הרמזים" }));
    expect(listedQuotes()).toHaveLength(3);
    expect(filter.getByRole("button", { name: /^הכל/ })).toHaveFocus();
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

describe("hitsOfTopics", () => {
  // Also read by backend/tests/test_radar_topic_pairs.py, so neither side can change its key alone.
  const pairs: { topics: [string, string]; same: boolean }[] = JSON.parse(
    readFileSync(
      resolve(import.meta.dirname, "../../backend/tests/fixtures/radar_topic_pairs.json"),
      "utf8",
    ),
  );

  it.each(pairs)("groups $topics as the server does", ({ topics: [chosen, other], same }) => {
    expect(hitsOfTopics([{ ...HIT, topic: other }], [chosen])).toHaveLength(same ? 1 : 0);
  });
});
