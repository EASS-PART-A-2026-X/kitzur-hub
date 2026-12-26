/**
 * Room for the fixed practice bar on phones: made once, by the panel that also holds what the
 * lecture tab shows under the session. jsdom has no layout, so this reads which elements the
 * stylesheet pads; the real geometry is checked in `e2e/ui-states-practice.spec.ts`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { LECTURE, LECTURE_DETAIL } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { startSession } from "./practiceActions";
import { CHOICE_Q } from "./practiceFixtures";
import { renderRoute } from "./render";

const CSS = readFileSync(
  join(import.meta.dirname, "..", "src", "app", "practice-session.css"),
  "utf8",
).replace(/\/\*[\s\S]*?\*\//g, "");
/** A rule that adds space for the bar at an element's end. */
const CLEARANCE_RULE = /([^{}]+)\{[^{}]*padding-block-end:[^;}]*safe-area-inset-bottom/g;

/** Every element on screen that the stylesheet pads for the bar. */
function paddedElements(): Element[] {
  const selectors = [...CSS.matchAll(CLEARANCE_RULE)].map(([, selector]) => selector.trim());
  return selectors.flatMap((selector) => [...document.querySelectorAll(selector)]);
}

/** Serve one question for the course and its lecture. */
function serveQuestion() {
  serveFrame({ lectures: [LECTURE] });
  server.use(
    http.get(apiUrl("/lectures/5"), () => HttpResponse.json(LECTURE_DETAIL)),
    http.get(apiUrl("/jobs"), () => HttpResponse.json([])),
    http.get(apiUrl("/courses/1/practice/summary"), () =>
      HttpResponse.json({
        questions: 1,
        attempted_questions: 0,
        attempts: 0,
        correct_attempts: 0,
        accuracy: null,
      }),
    ),
    http.get(apiUrl("/courses/1/practice"), () => HttpResponse.json([CHOICE_Q])),
  );
}

describe("room for the fixed practice bar", () => {
  it("is under the lecture tab's builder, not between it and the session", async () => {
    serveQuestion();
    renderRoute("/courses/1/lectures/5");
    await userEvent.click(await screen.findByRole("tab", { name: /^תרגול/ }));
    const another = await screen.findByRole("button", { name: "יצירת תרגול נוסף" });
    const padded = paddedElements();
    expect(padded).toHaveLength(1);
    expect(padded[0]).toContainElement(another);
  });

  it("is made once on the practice page, and only while a bar shows", async () => {
    serveQuestion();
    await startSession();
    await screen.findByText(CHOICE_Q.prompt);
    expect(paddedElements()).toEqual([screen.getByRole("main")]);
    await userEvent.click(screen.getByRole("button", { name: "סיום עכשיו" }));
    expect(paddedElements()).toEqual([]);
  });
});
