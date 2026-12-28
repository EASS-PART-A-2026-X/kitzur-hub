/**
 * The lecture page's scroll buttons: when they show, which one is disabled, and the quick scroll.
 */
import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LectureScrollButtons } from "../src/components/lecture/LectureScrollButtons";
import { LectureTranscriptPanel } from "../src/components/lecture/LectureTranscriptPanel";
import { LECTURE_DETAIL } from "./fixtures";
import { renderWithProviders } from "./render";

const UP = "לראש הדף";
const DOWN = "לסוף הדף";
const VIEWPORT = 800;
const PAGE = 5000;
const BOTTOM = PAGE - VIEWPORT;

let scrollY = 0;
let pageHeight = PAGE;

/** Move the page as the user would. @param top Pixels from the top. */
function scrollPage(top: number) {
  scrollY = top;
  fireEvent.scroll(window);
}

/** Every position the page was moved to. @returns The vertical targets, in order. */
const positions = () => vi.mocked(window.scrollTo).mock.calls.map((call) => Number(call.at(1)));

/** Run the jump's frames. @param ms Milliseconds to pass. */
const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));

/** Answer the reduced-motion query. @param matches Whether the user asked for less motion. */
function reduceMotion(matches: boolean) {
  const original = window.matchMedia;
  vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
    ...original(query),
    matches: matches && query.includes("reduced-motion"),
  }));
}

beforeEach(() => {
  vi.useFakeTimers();
  scrollY = 0;
  pageHeight = PAGE;
  vi.spyOn(window, "innerHeight", "get").mockReturnValue(VIEWPORT);
  vi.spyOn(window, "scrollY", "get").mockImplementation(() => scrollY);
  vi.spyOn(document.documentElement, "scrollHeight", "get").mockImplementation(() => pageHeight);
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("LectureScrollButtons", () => {
  it("disables each button at its own end of the page without dropping focus", () => {
    renderWithProviders(<LectureScrollButtons />);
    const up = screen.getByRole("button", { name: UP });
    const down = screen.getByRole("button", { name: DOWN });
    expect(up).toHaveAttribute("aria-disabled", "true");
    expect(down).toHaveAttribute("aria-disabled", "false");
    // Clicking an aria-disabled button must not scroll.
    fireEvent.click(up);
    expect(window.scrollTo).not.toHaveBeenCalled();
    scrollPage(1000);
    expect(up).toHaveAttribute("aria-disabled", "false");
    expect(down).toHaveAttribute("aria-disabled", "false");
    down.focus();
    scrollPage(BOTTOM);
    expect(up).toHaveAttribute("aria-disabled", "false");
    expect(down).toHaveAttribute("aria-disabled", "true");
    expect(down).toHaveFocus();
  });

  it("stays hidden on a page that barely scrolls, until the page grows", () => {
    pageHeight = VIEWPORT + 50;
    let resized = () => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        /** Keep the callback. @param callback What runs when the page changes size. */
        constructor(callback: () => void) {
          resized = callback;
        }
        /** No-op: the test reports the change by hand. */
        observe() {}
        /** No-op. */
        disconnect() {}
      },
    );
    renderWithProviders(<LectureScrollButtons />);
    expect(screen.queryByRole("button", { name: DOWN })).toBeNull();
    pageHeight = PAGE;
    act(() => resized());
    expect(screen.getByRole("button", { name: DOWN })).toBeInTheDocument();
  });

  it("glides to the bottom in about 250 ms, slowing down on the way", () => {
    renderWithProviders(<LectureScrollButtons />);
    fireEvent.click(screen.getByRole("button", { name: DOWN }));
    expect(window.scrollTo).not.toHaveBeenCalled();
    pass(125);
    const halfway = positions().at(-1) ?? 0;
    expect(halfway).toBeGreaterThan(BOTTOM / 2);
    expect(halfway).toBeLessThan(BOTTOM);
    pass(175);
    expect(positions().at(-1)).toBe(BOTTOM);
    expect(positions()).toEqual([...positions()].sort((a, b) => a - b));
    const { length } = positions();
    pass(500);
    expect(positions()).toHaveLength(length);
  });

  it("glides to the top, and a new jump replaces the running one", () => {
    renderWithProviders(<LectureScrollButtons />);
    scrollPage(2000);
    fireEvent.click(screen.getByRole("button", { name: DOWN }));
    pass(50);
    fireEvent.click(screen.getByRole("button", { name: UP }));
    vi.mocked(window.scrollTo).mockClear();
    pass(300);
    expect(Math.max(...positions())).toBeLessThanOrEqual(2000);
    expect(positions().at(-1)).toBe(0);
  });

  it("sits in the transcript's sticky bar", () => {
    const { container } = renderWithProviders(
      <LectureTranscriptPanel
        segments={LECTURE_DETAIL.segments}
        target={null}
        onBack={() => undefined}
      />,
    );
    expect(screen.getByRole("button", { name: DOWN }).closest(".kh-scroll-controls")).toBe(
      container.querySelector(".kh-lecture-transcript-bar > .kh-scroll-controls"),
    );
  });

  it("jumps at once when the user prefers reduced motion", () => {
    reduceMotion(true);
    renderWithProviders(<LectureScrollButtons />);
    fireEvent.click(screen.getByRole("button", { name: DOWN }));
    expect(positions()).toEqual([BOTTOM]);
  });

  it("jumps at once without animation frames", () => {
    renderWithProviders(<LectureScrollButtons />);
    vi.stubGlobal("requestAnimationFrame", undefined);
    fireEvent.click(screen.getByRole("button", { name: DOWN }));
    expect(positions()).toEqual([BOTTOM]);
  });
});
