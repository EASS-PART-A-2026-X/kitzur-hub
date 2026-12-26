/**
 * Layout guards of the mock exam runner. jsdom has no layout, so these read the stylesheet and
 * the markup it depends on: a constant width, a stimuli column that starts below the sticky bar,
 * and phones that keep only the timer, submit and pills over the question.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import he from "../src/i18n/locales/he";
import { inProgressAttempt, MOCK_EXAM_PUBLIC } from "./mockExamFixtures";
import { serveMockExamAttempt } from "./msw/mockExams";
import { renderRoute } from "./render";

const CSS = readFileSync(resolve(import.meta.dirname, "../src/app/exam-runner.css"), "utf8");
const PHONE_QUERY = "@media (max-width: 37.5em)";
const [WIDE_CSS, PHONE_CSS] = CSS.split(PHONE_QUERY);
const RUNNER = he.exams.mock.runner;

/**
 * Find the declarations of a selector's own rules.
 *
 * @param css The stylesheet text.
 * @param selector One class selector.
 * @returns The bodies of every rule written for that selector alone, joined.
 */
function rulesOf(css: string, selector: string): string {
  const pattern = new RegExp(`(?:^|\\n)\\s*\\${selector}\\s*\\{([^}]*)\\}`, "g");
  return [...css.matchAll(pattern)].map((match) => match[1]).join("\n");
}

describe("exam runner layout", () => {
  it("fills the page whatever the question's length", () => {
    expect(rulesOf(WIDE_CSS, ".kh-runner")).toMatch(/[^-]inline-size: 100%/);
  });

  it("starts the sticky stimuli below the bar, from the bar's own height", () => {
    expect(rulesOf(WIDE_CSS, ".kh-runner-bar")).toContain("block-size: var(--kh-runner-bar-size)");
    expect(rulesOf(WIDE_CSS, ".kh-runner")).toMatch(
      /--kh-runner-stimuli-start: calc\(var\(--kh-runner-bar-size\) \+/,
    );
    expect(rulesOf(WIDE_CSS, ".kh-exam-stimuli-sticky")).toContain(
      "inset-block-start: var(--kh-runner-stimuli-start)",
    );
  });

  it("scrolls many question pills in one line instead of shrinking them", () => {
    expect(rulesOf(WIDE_CSS, ".kh-runner-pills")).toContain("overflow-x: auto");
    expect(rulesOf(WIDE_CSS, ".kh-runner-pill")).toContain("flex-shrink: 0");
  });

  it("keeps only the timer, submit and pills sticky on phones", async () => {
    expect(rulesOf(PHONE_CSS, ".kh-runner-bar")).toContain("display: contents");
    expect(rulesOf(PHONE_CSS, ".kh-runner-controls")).toContain("position: sticky");

    serveMockExamAttempt(inProgressAttempt());
    renderRoute("/courses/1/exams/50/attempts/90");
    const controls = (await screen.findByRole("timer")).closest<HTMLElement>(".kh-runner-controls");
    if (!controls) throw new Error("The timer is not inside the sticky controls");
    expect(within(controls).getByRole("button", { name: RUNNER.submit })).toBeInTheDocument();
    expect(within(controls).getByRole("navigation", { name: RUNNER.questions })).toBeVisible();
    expect(within(controls).queryByRole("link", { name: RUNNER.exit })).toBeNull();
    expect(within(controls).queryByRole("button", { name: RUNNER.rules })).toBeNull();
    expect(within(controls).queryByText(MOCK_EXAM_PUBLIC.title)).toBeNull();
  });
});
