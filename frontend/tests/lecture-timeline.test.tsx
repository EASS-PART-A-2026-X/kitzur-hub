/**
 * Lecture timeline bar: pure geometry, mark grouping for non-overlapping touch targets,
 * keyboard and click navigation, and empty-state omission when analysis or timestamps are absent.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LectureAnalysis, LectureDetail, LectureSummary, RadarHit } from "../src/api/types";
import {
  DESKTOP_MARK_GAP_PCT,
  TIMELINE_TOUCH_QUERY,
  TOUCH_MARK_GAP_PCT,
} from "../src/config/lectureTimeline";
import { buildLectureTimeline, groupTimelineMarks } from "../src/lib/lectureTimeline";
import { LECTURE, LECTURE_DETAIL } from "./fixtures";
import { ANALYSIS, emptyAnalysis } from "./lectureAnalysisFixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

const PAGE = "/courses/1/lectures/5";

/**
 * The fixture's summary, narrowed to non-null for test setup.
 *
 * @returns The fixture summary.
 */
function fixtureSummary(): LectureSummary {
  if (!ANALYSIS.summary) throw new Error("fixture has no summary");
  return ANALYSIS.summary;
}

const SUMMARY = fixtureSummary();

/**
 * Build a minimal radar hit at one timestamp.
 *
 * @param id Hit id.
 * @param startSec Timestamp in seconds.
 * @param topic Topic title.
 * @returns The radar hit.
 */
function hitAt(id: number, startSec: number, topic = `נושא ${id}`): RadarHit {
  return {
    id,
    lecture_id: 5,
    segment_index: 2,
    start_sec: startSec,
    quote: `ציטוט ${id}`,
    topic,
    reason: "רמז למבחן",
    signal_kind: "explicit_exam",
    timestamp: "00:00",
  };
}

/**
 * Serve lecture 5 with custom detail and analysis payloads.
 *
 * @param detail Lecture detail payload.
 * @param analysis Analysis payload.
 */
function serveLecture(detail: LectureDetail, analysis: LectureAnalysis) {
  serveFrame({ lectures: [LECTURE] });
  server.use(
    http.get(apiUrl("/lectures/5"), () => HttpResponse.json(detail)),
    http.get(apiUrl("/lectures/5/analysis"), () => HttpResponse.json(analysis)),
    http.get(apiUrl("/jobs"), () => HttpResponse.json([])),
  );
}

/**
 * Mock matchMedia so a specific query reports as matching.
 *
 * @param matchingQuery Query string that should match.
 */
function mockMatchMedia(matchingQuery: string) {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) =>
      ({
        matches: query === matchingQuery,
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }) as MediaQueryList,
  );
}

afterEach(() => vi.restoreAllMocks());

describe("buildLectureTimeline and groupTimelineMarks", () => {
  it("returns null when there is no analysis, no items, or no positive timestamps", () => {
    expect(buildLectureTimeline(3600, LECTURE_DETAIL.segments, undefined, 3)).toBeNull();
    expect(buildLectureTimeline(3600, LECTURE_DETAIL.segments, emptyAnalysis(5), 3)).toBeNull();
    expect(
      buildLectureTimeline(
        3600,
        LECTURE_DETAIL.segments,
        { ...ANALYSIS, summary: { ...SUMMARY, sections: [] }, radar_hits: [] },
        3,
      ),
    ).toBeNull();
    expect(
      buildLectureTimeline(
        0,
        [{ start_sec: 0, end_sec: 0, speaker: "lecturer", text: "ללא זמן" }],
        {
          ...ANALYSIS,
          summary: {
            ...SUMMARY,
            sections: [{ ...SUMMARY.sections[0], start_sec: 0 }],
          },
          radar_hits: [],
        },
        3,
      ),
    ).toBeNull();
  });

  it("derives proportional topic spans from real section start times without inventing duration", () => {
    const timeline = buildLectureTimeline(
      1000,
      [],
      {
        ...ANALYSIS,
        summary: {
          ...SUMMARY,
          sections: [
            { ...SUMMARY.sections[0], start_sec: 0 },
            { ...SUMMARY.sections[1], start_sec: 250 },
          ],
        },
        radar_hits: [],
      },
      DESKTOP_MARK_GAP_PCT,
    );

    expect(timeline?.endSec).toBe(1000);
    expect(timeline?.topics).toMatchObject([
      { sectionNumber: 1, startSec: 0, startPct: 0, widthPct: 25 },
      { sectionNumber: 2, startSec: 250, startPct: 25, widthPct: 75 },
    ]);
  });

  it("groups close marks so adjacent touch targets never overlap and stay inside track edges", () => {
    const hits = [hitAt(1, 0), hitAt(2, 50), hitAt(3, 500), hitAt(4, 580), hitAt(5, 1000)];
    const touchGroups = groupTimelineMarks(hits, 1000, TOUCH_MARK_GAP_PCT);
    expect(touchGroups).toHaveLength(3);
    expect(touchGroups[0].hits.map((h) => h.id)).toEqual([1, 2]);
    expect(touchGroups[1].hits.map((h) => h.id)).toEqual([3, 4]);
    expect(touchGroups[2].hits.map((h) => h.id)).toEqual([5]);

    const edge = TOUCH_MARK_GAP_PCT / 2;
    for (const group of touchGroups) {
      expect(group.centerPct).toBeGreaterThanOrEqual(edge);
      expect(group.centerPct).toBeLessThanOrEqual(100 - edge);
    }
    for (let index = 1; index < touchGroups.length; index += 1) {
      expect(
        touchGroups[index].centerPct - touchGroups[index - 1].centerPct,
      ).toBeGreaterThanOrEqual(TOUCH_MARK_GAP_PCT);
    }

    // At desktop spacing (3%), marks 8% apart (500s and 580s) stay separate.
    const desktopGroups = groupTimelineMarks(hits, 1000, DESKTOP_MARK_GAP_PCT);
    expect(desktopGroups).toHaveLength(5);
  });

  it("renders marks even when the summary is missing but radar hits have real timestamps", () => {
    const timeline = buildLectureTimeline(
      1000,
      LECTURE_DETAIL.segments,
      { ...ANALYSIS, summary: null, radar_hits: [hitAt(1, 400)] },
      DESKTOP_MARK_GAP_PCT,
    );
    expect(timeline?.topics).toEqual([]);
    expect(timeline?.marks).toHaveLength(1);
    expect(timeline?.marks[0].centerPct).toBe(40);
  });

  it("splits the span of topics that start together evenly between them", () => {
    const sections = [0, 200, 200, 600, 600].map((start_sec) => ({
      ...SUMMARY.sections[0],
      start_sec,
    }));
    const timeline = buildLectureTimeline(
      1000,
      [],
      { ...ANALYSIS, summary: { ...SUMMARY, sections }, radar_hits: [] },
      DESKTOP_MARK_GAP_PCT,
    );
    expect(timeline?.topics.map(({ startPct, widthPct }) => [startPct, widthPct])).toEqual([
      [0, 20],
      [20, 20],
      [40, 20],
      [60, 20],
      [80, 20],
    ]);
    expect(timeline?.topics.map((topic) => topic.startSec)).toEqual([0, 200, 200, 600, 600]);
  });

  it("keeps 20 topic segments proportional and ending exactly at the track edge", () => {
    const sections = Array.from({ length: 20 }, (_, index) => ({
      ...SUMMARY.sections[0],
      title: `נושא ${index + 1}`,
      segment_index: index,
      start_sec: index * 150,
    }));
    const timeline = buildLectureTimeline(
      3000,
      [],
      { ...ANALYSIS, summary: { ...SUMMARY, sections }, radar_hits: [] },
      TOUCH_MARK_GAP_PCT,
    );
    expect(timeline?.topics).toHaveLength(20);
    const last = timeline?.topics.at(-1);
    expect(last?.startPct).toBe(95);
    expect(last?.widthPct).toBe(5);
    expect((last?.startPct ?? 0) + (last?.widthPct ?? 0)).toBeLessThanOrEqual(100);
  });
});

describe("LectureTimelineBar on the lecture page", () => {
  it("renders above the tabs in LTR with real start and end times, and stays hidden without analysis", async () => {
    serveLecture(LECTURE_DETAIL, emptyAnalysis(5));
    renderRoute(PAGE);
    await screen.findByRole("region", { name: "ההרצאה עוד לא סוכמה" });
    expect(screen.queryByRole("region", { name: "ציר הזמן של ההרצאה" })).toBeNull();
  });

  it("shows topics and marks above the tabs, jumps to a topic from another tab, and opens a grouped mark menu", async () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    serveLecture(LECTURE_DETAIL, ANALYSIS);
    renderRoute(PAGE);

    const bar = await screen.findByRole("region", { name: "ציר הזמן של ההרצאה" });
    const tablist = screen.getByRole("tablist", { name: "מצב תצוגה בהרצאה" });
    expect(bar.compareDocumentPosition(tablist) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    expect(within(bar).getByText("0:00")).toBeInTheDocument();
    expect(within(bar).getByText("1:02:05")).toBeInTheDocument();
    expect(bar.querySelector(".kh-lbar-track")).toHaveAttribute("dir", "ltr");
    expect(bar.querySelector(".kh-lbar-ends")).toHaveAttribute("dir", "ltr");
    const tones = [...bar.querySelectorAll(".kh-lbar-topic")].map((el) =>
      el.getAttribute("data-tone"),
    );
    expect(tones).toEqual(["0", "1"]);

    // Switch to Ask, then pick topic 2 on the bar: returns to summary and scrolls to #kh-sum-s2.
    await userEvent.click(within(tablist).getByRole("tab", { name: "יש לי שאלה" }));
    await userEvent.click(within(bar).getByRole("button", { name: "נושא: PATCH מול PUT (1:11)" }));
    await waitFor(() =>
      expect(scroll.mock.contexts.at(-1)).toBe(document.getElementById("kh-sum-s2")),
    );

    // The two fixture radar hits (61s and 71s in a 3725s lecture) are grouped into one button.
    const grouped = within(bar).getByRole("button", { name: "שני רמזים למבחן סביב 1:01" });
    expect(grouped).toHaveTextContent("2");
    grouped.focus();
    await userEvent.keyboard("{Enter}");
    const menuItem = await screen.findByRole("menuitem", { name: /PATCH לעומת PUT/ });
    await userEvent.click(menuItem);
    const dialog = await screen.findByRole("dialog", { name: "מתוך תמלול ההרצאה" });
    expect(within(dialog).getByText("PATCH מעדכן רק את השדות שנשלחו.")).toBeInTheDocument();
  });

  it("opens a single gold mark directly when hints are well separated, and groups closer hints on touch", async () => {
    const spaced: LectureAnalysis = {
      ...ANALYSIS,
      radar_hits: [
        { ...ANALYSIS.radar_hits[1], start_sec: 100 },
        { ...ANALYSIS.radar_hits[0], start_sec: 350 },
      ],
    };
    const detail: LectureDetail = { ...LECTURE_DETAIL, duration_sec: 3000 };

    // On desktop, 100s (3.3%) and 350s (11.7%) are 8.3% apart -> two separate mark buttons.
    serveLecture(detail, spaced);
    const first = renderRoute(PAGE);
    const bar = await screen.findByRole("region", { name: "ציר הזמן של ההרצאה" });
    const mark = within(bar).getByRole("button", {
      name: "רמז למבחן: PATCH לעומת PUT (5:50)",
    });
    await userEvent.click(mark);
    expect(await screen.findByRole("dialog", { name: "מתוך תמלול ההרצאה" })).toBeInTheDocument();
    first.unmount();

    // On touch, 8.3% < 13% -> grouped into one 44px-safe button.
    mockMatchMedia(TIMELINE_TOUCH_QUERY);
    serveLecture(detail, spaced);
    renderRoute(PAGE);
    const touchBar = await screen.findByRole("region", { name: "ציר הזמן של ההרצאה" });
    expect(
      within(touchBar).getByRole("button", { name: "שני רמזים למבחן סביב 1:40" }),
    ).toBeInTheDocument();
  });
});

describe("The timeline's key", () => {
  it("says what the pieces and marks are, and keeps the pieces out of the Tab order", async () => {
    serveLecture(LECTURE_DETAIL, ANALYSIS);
    renderRoute(PAGE);
    const bar = await screen.findByRole("region", { name: "ציר הזמן של ההרצאה" });
    expect(within(bar).getByRole("heading", { name: "ציר הזמן של ההרצאה" })).toBeVisible();
    expect(within(bar).getByText("נושא (לחיצה מובילה אליו בסיכום)")).toBeInTheDocument();
    expect(within(bar).getByText("רמז למבחן (לחיצה פותחת את הציטוט)")).toBeInTheDocument();
    for (const piece of within(bar).getAllByRole("button", { name: /^נושא: / })) {
      expect(piece).toHaveAttribute("tabindex", "-1");
    }
  });

  it("leaves only the exam hints as targets on touch, and explains only what is drawn", async () => {
    mockMatchMedia(TIMELINE_TOUCH_QUERY);
    serveLecture(LECTURE_DETAIL, ANALYSIS);
    const first = renderRoute(PAGE);
    const bar = await screen.findByRole("region", { name: "ציר הזמן של ההרצאה" });
    expect(within(bar).getAllByRole("button")).toHaveLength(1);
    expect(bar.querySelectorAll(".kh-lbar-topic")).toHaveLength(SUMMARY.sections.length);
    expect(within(bar).getByText("נושא")).toBeInTheDocument();
    first.unmount();

    serveLecture(LECTURE_DETAIL, { ...ANALYSIS, radar_hits: [] });
    renderRoute(PAGE);
    const plain = await screen.findByRole("region", { name: "ציר הזמן של ההרצאה" });
    expect(within(plain).queryByText(/^רמז למבחן/)).toBeNull();
  });
});

describe("TIMELINE_TOUCH_QUERY", () => {
  it("is the query under which the stylesheet enlarges the marks", () => {
    const css = readFileSync(
      resolve(import.meta.dirname, "../src/app/lecture-timeline.css"),
      "utf8",
    );
    expect(css).toContain(`@media ${TIMELINE_TOUCH_QUERY} {`);
  });
});
