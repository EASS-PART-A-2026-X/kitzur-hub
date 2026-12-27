/**
 * Lecture page redesign checks: icon tabs with gold active marker (no transcript tab), asking featured,
 * exam hints above the summary with inline speaker quotes (serif only for the lecturer),
 * featured linked transcript row, and no video play symbols on lecture timestamps.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SPEAKER_ROLE } from "../src/api/generated";
import type { LectureAnalysis, LectureDetail } from "../src/api/types";
import { LECTURE, LECTURE_DETAIL } from "./fixtures";
import { ANALYSIS } from "./lectureAnalysisFixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

const PAGE = "/courses/1/lectures/5";

/**
 * Serve lecture 5 with the given detail and analysis.
 *
 * @param detail Lecture detail payload.
 * @param analysis Lecture analysis payload.
 */
function serveLecture(
  detail: LectureDetail = LECTURE_DETAIL,
  analysis: LectureAnalysis = ANALYSIS,
) {
  serveFrame({ lectures: [LECTURE] });
  server.use(
    http.get(apiUrl("/lectures/5"), () => HttpResponse.json(detail)),
    http.get(apiUrl("/lectures/5/analysis"), () => HttpResponse.json(analysis)),
    http.get(apiUrl("/jobs"), () => HttpResponse.json([])),
  );
}

afterEach(() => vi.restoreAllMocks());

describe("Lecture page tabs", () => {
  it("renders one row of three icon tabs, only the ask tab featured, without a transcript tab", async () => {
    serveLecture();
    renderRoute(PAGE);
    const tablist = await screen.findByRole("tablist", { name: "מצב תצוגה בהרצאה" });
    const tabs = within(tablist).getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual(["סיכום ההרצאה", "יש לי שאלה", "תרגול"]);
    for (const tab of tabs) expect(tab.querySelectorAll("svg[aria-hidden]")).toHaveLength(1);
    expect(tabs[1]).toHaveAttribute("data-featured", "true");
    expect(tablist.querySelectorAll("[data-featured]")).toHaveLength(1);
    expect(tabs[0]).toHaveAttribute("data-active", "true");
    expect(tabs[1]).not.toHaveAttribute("data-active");

    await userEvent.click(tabs[1]);
    expect(tabs[1]).toHaveAttribute("data-active", "true");
    expect(tabs[0]).not.toHaveAttribute("data-active");
  });

  it("opens the ask tab from the summary, scrolled to it and ready to type", async () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    serveLecture();
    renderRoute(PAGE);
    const map = await screen.findByRole("navigation", { name: "מפת נושאים" });
    await userEvent.click(within(map).getByRole("button", { name: "יש לי שאלה" }));
    const tab = await screen.findByRole("tab", { name: "יש לי שאלה", selected: true });
    const panel = screen.getByRole("tabpanel", { name: "יש לי שאלה" });
    await waitFor(() => expect(within(panel).getByRole("textbox")).toHaveFocus());
    const target = scroll.mock.contexts.at(-1);
    expect(target).toBe(tab.closest(".kh-lecture-modes"));
    expect(scroll.mock.lastCall?.[0]).toMatchObject({ block: "start" });
  });

  it("names the open panel after its tab and moves between tabs with the arrow keys", async () => {
    serveLecture();
    renderRoute(PAGE);
    const summary = await screen.findByRole("tab", { name: "סיכום ההרצאה" });
    const ask = screen.getByRole("tab", { name: "יש לי שאלה" });
    expect(screen.getByRole("tabpanel", { name: "סיכום ההרצאה" })).toHaveAttribute(
      "id",
      summary.getAttribute("aria-controls"),
    );
    expect(ask).toHaveAttribute("tabindex", "-1");

    // The page is right to left, so the next tab is on the left.
    summary.focus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(ask).toHaveFocus();
    expect(ask).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: "יש לי שאלה" })).toBeInTheDocument();
  });

  it("selects no tab for the transcript and keeps the tabs reachable by keyboard", async () => {
    serveLecture();
    renderRoute(`${PAGE}?seg=0`);
    await screen.findByRole("list", { name: "תמלול" });
    expect(screen.queryByRole("tabpanel")).toBeNull();
    for (const tab of screen.getAllByRole("tab")) expect(tab).toHaveAttribute("tabindex", "0");
    await userEvent.click(screen.getByRole("tab", { name: "סיכום ההרצאה" }));
    expect(await screen.findByRole("tabpanel", { name: "סיכום ההרצאה" })).toBeInTheDocument();
  });

  it("writes every transcript time left to right", async () => {
    serveLecture();
    renderRoute(`${PAGE}?seg=0`);
    const list = await screen.findByRole("list", { name: "תמלול" });
    const times = [...list.querySelectorAll(".kh-ts")];
    expect(times).toHaveLength(LECTURE_DETAIL.segments.length);
    expect(times.length).toBeGreaterThan(1);
    for (const time of times) expect(time).toHaveAttribute("dir", "ltr");
  });
});

describe("Light crossing the ask buttons", () => {
  const css = readFileSync(resolve(import.meta.dirname, "../src/app/lecture-page.css"), "utf8");
  const STRIP =
    /\.kh-lecture-tab\[data-featured="true"\]:not\(\[data-active="true"\]\)::before,\s*\.kh-ask-cta::before\s*\{[^}]*/g;

  it("moves on the closed ask tab and the summary's ask button, and stops for reduced motion", () => {
    const [moving, still, ...others] = css.match(STRIP) ?? [];
    expect(moving).toMatch(/background: var\(--kh-sheen\);[^}]*animation: kh-ask-sheen/);
    expect(still).toMatch(/animation: none/);
    expect(others).toEqual([]);
    const reduced = css.indexOf("prefers-reduced-motion: reduce");
    expect(css.lastIndexOf(".kh-ask-cta::before")).toBeGreaterThan(reduced);
  });
});

describe("Exam hints above the summary with inline quotes", () => {
  it("shows exam hints before the summary and renders quotes inline with serif only for the lecturer", async () => {
    serveLecture();
    renderRoute(PAGE);
    const radar = await screen.findByRole("region", { name: "רמזים למבחן" });
    const summary = await screen.findByRole("region", { name: "סיכום ההרצאה" });
    expect(radar.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Lecturer hit: quote shown directly in serif (.kh-quote without .kh-quote-other) + speaker.
    const lecturerQuote = within(radar).getByText("PATCH מעדכן רק את השדות שנשלחו.").parentElement;
    expect(lecturerQuote).toHaveClass("kh-quote", "kh-quote-featured");
    expect(lecturerQuote).not.toHaveClass("kh-quote-other");
    expect(lecturerQuote).toHaveTextContent("מרצה");

    // Student hit: quote shown directly WITHOUT serif (.kh-quote-other) + student speaker label.
    const studentQuote = within(radar).getByText("מה ההבדל בין PATCH ל-PUT?").parentElement;
    expect(studentQuote).toHaveClass("kh-quote", "kh-quote-other", "kh-quote-featured");
    expect(studentQuote).toHaveTextContent("סטודנט/ית");

    // Timestamp jumps show clean times without the video play triangle.
    const jump = within(radar).getByRole("button", { name: "מעבר לתמלול בדקה 1:11" });
    expect(jump).toHaveTextContent("1:11");
    expect(jump.textContent).not.toContain("▶");
  });

  it("keeps unknown speaker quotes out of the lecturer serif and omits the speaker label", async () => {
    const detail: LectureDetail = {
      ...LECTURE_DETAIL,
      segments: [
        { start_sec: 0, end_sec: 60, speaker: SPEAKER_ROLE.UNKNOWN, text: "קטע ללא דובר מזוהה." },
      ],
    };
    const analysis: LectureAnalysis = {
      ...ANALYSIS,
      radar_hits: [{ ...ANALYSIS.radar_hits[0], segment_index: 0, quote: "קטע ללא דובר מזוהה." }],
    };
    serveLecture(detail, analysis);
    renderRoute(PAGE);
    const radar = await screen.findByRole("region", { name: "רמזים למבחן" });
    const quote = within(radar).getByText("קטע ללא דובר מזוהה.").parentElement;
    expect(quote).toHaveClass("kh-quote", "kh-quote-other");
    expect(quote?.querySelector(".kh-speaker")).toBeNull();
  });
});

describe("Linked transcript moment", () => {
  it("highlights a linked lecturer block in serif with time, speaker, and block:start scroll", async () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    serveLecture();
    renderRoute(`${PAGE}?seg=2`);

    const transcript = await screen.findByRole("list", { name: "תמלול" });
    const linked = transcript.querySelector("li.kh-linked");
    expect(linked).not.toBeNull();
    expect(linked).toHaveAttribute("data-highlighted", "true");
    const quote = linked?.querySelector(".kh-linked-quote");
    expect(quote).toHaveClass("kh-quote");
    expect(quote).not.toHaveClass("kh-quote-other");
    expect(quote).toHaveTextContent("PATCH מעדכן רק את השדות שנשלחו.");
    expect(linked).toHaveTextContent("1:11");
    expect(linked).toHaveTextContent("מרצה");
    expect(scroll).toHaveBeenCalledWith({ behavior: "instant", block: "start" });
  });

  it("keeps a linked student block out of the lecturer serif while naming the student", async () => {
    serveLecture();
    renderRoute(`${PAGE}?seg=1`);

    const transcript = await screen.findByRole("list", { name: "תמלול" });
    const linked = transcript.querySelector("li.kh-linked");
    const quote = linked?.querySelector(".kh-linked-quote");
    expect(quote).toHaveClass("kh-quote", "kh-quote-other");
    expect(quote).toHaveTextContent("מה ההבדל בין PATCH ל-PUT?");
    expect(linked).toHaveTextContent("1:01");
    expect(linked).toHaveTextContent("סטודנט/ית");
  });
});

describe("Summary study sheet without nested boxes", () => {
  it("keeps one outer container, all content, timestamp jumps, and topic anchors without nested cards or chips", async () => {
    serveLecture();
    renderRoute(PAGE);
    const summary = await screen.findByRole("region", { name: "סיכום ההרצאה" });
    expect(summary.querySelectorAll(".kh-sum")).toHaveLength(1);
    expect(document.getElementById("kh-sum-s1")).toHaveTextContent("קודי סטטוס");
    expect(document.getElementById("kh-sum-s2")).toHaveTextContent("PATCH מול PUT");
    expect(
      within(summary).getByRole("button", { name: "מעבר לתמלול בדקה 1:11" }),
    ).toBeInTheDocument();

    const appDir = resolve(import.meta.dirname, "../src/app");
    const summaryCss = readFileSync(resolve(appDir, "lecture-summary.css"), "utf8");
    const blocksCss = readFileSync(resolve(appDir, "lecture-summary-blocks.css"), "utf8");
    const pageCss = readFileSync(resolve(appDir, "lecture-page.css"), "utf8");
    const timelineCss = readFileSync(resolve(appDir, "lecture-timeline.css"), "utf8");

    expect(summaryCss).not.toContain("--kh-sum-admin-bg");
    expect(summaryCss).not.toContain("--kh-accent");
    expect(blocksCss).not.toContain("--kh-accent");
    expect(summaryCss).not.toMatch(/\.kh-sum-step\s*\{[^}]*(?:background|border)\s*:/);
    expect(summaryCss).not.toMatch(/\.kh-sum-card\s*\{[^}]*(?:background|border)\s*:/);
    expect(blocksCss).not.toMatch(/\.kh-sum-check\s*\{[^}]*(?:background|border)\s*:/);

    // Lecture title uses the size every page title shares, and the active tab underline is unclipped gold.
    expect(pageCss).not.toMatch(/\.kh-lecture-title-row\s+h1\s*\{[^}]*font-size/);
    expect(pageCss).not.toMatch(/\.kh-lecture-tabs\s*\{[^}]*overflow-x:\s*auto/);
    expect(pageCss).toMatch(
      /\.kh-lecture-tab\[data-active="true"\]\s*\{[^}]*border-block-end-color:\s*var\(--kh-accent\)/,
    );
    expect(pageCss).not.toMatch(/\.kh-lecture-tab\s*\{[^}]*transition:[^;]*border-color/);

    // Timeline topic buttons override universal 44px min-inline-size while keeping 44px touch height.
    expect(timelineCss).toMatch(/\.kh-lbar-track\s+\.kh-lbar-topic\s*\{[^}]*min-inline-size:\s*0/);
    expect(timelineCss).toMatch(
      /\.kh-lbar-track\s+\.kh-lbar-mark\s*\{[^}]*inline-size:\s*var\(--kh-touch-min\)/,
    );
  });
});
