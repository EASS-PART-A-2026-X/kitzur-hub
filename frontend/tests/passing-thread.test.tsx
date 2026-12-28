/**
 * The passing background thread: its random curve, its pause between passes and its switch.
 */
import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PassingThread } from "../src/components/PassingThread";
import { ThreadToggle } from "../src/components/sidebar/ThreadToggle";
import { STORAGE_KEYS } from "../src/config/storage";
import { THREAD_PAUSE_MS, THREADS_PER_PASS } from "../src/config/thread";
import { threadPath } from "../src/lib/thread";
import { renderWithProviders } from "./render";

const AREA = { left: 100, top: 0, width: 1000, height: 800 };
const HIDE = "כיבוי החוטים ברקע";
const SHOW = "הפעלת החוטים ברקע";

/** The threads passing now. */
const lines = () => [...document.querySelectorAll(".kh-thread-line")];

/** Let the longest possible pause go by. */
const waitOutPause = () => act(() => vi.advanceTimersByTime(THREAD_PAUSE_MS.MAX));

/**
 * Finish one thread's animation.
 *
 * Developer note: React listens for the prefixed name here, because jsdom has no AnimationEvent.
 *
 * @param thread The thread.
 */
const endPass = (thread: Element) =>
  fireEvent(thread, new Event("webkitAnimationEnd", { bubbles: true }));

/** Render the thread beside its switch, as the page and the sidebar do. */
const renderThread = () =>
  renderWithProviders(
    <>
      <PassingThread />
      <ThreadToggle collapsed={false} />
    </>,
  );

beforeEach(() => {
  vi.useFakeTimers();
  // jsdom has no layout: on a page 0 px wide, two random curves can come out the same.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(AREA.left, AREA.top, AREA.width, AREA.height),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("threadPath", () => {
  it.each([
    { edge: "left", rolls: [0, 0.9], start: "M 100 " },
    { edge: "right", rolls: [0, 0], start: "M 1100 " },
    { edge: "top", rolls: [0.9, 0.9], start: "M 600 0 " },
    { edge: "bottom", rolls: [0.9, 0], start: "M 600 800 " },
  ])("can enter from the $edge edge", ({ rolls, start }) => {
    const queue = [...rolls];
    expect(threadPath(AREA, () => queue.shift() ?? 0.5)).toContain(start);
  });
});

describe("PassingThread", () => {
  it("sends its threads, waits for the last, rests, then passes again", () => {
    renderThread();
    expect(lines()).toHaveLength(0);
    waitOutPause();
    expect(new Set(lines().map((line) => line.getAttribute("d"))).size).toBe(THREADS_PER_PASS);
    const first = lines().at(0);
    const last = lines().at(-1);
    if (!first || !last) throw new Error("no threads passed");
    endPass(first);
    expect(lines()).toHaveLength(THREADS_PER_PASS);
    endPass(last);
    expect(lines()).toHaveLength(0);
    waitOutPause();
    expect(lines()).toHaveLength(THREADS_PER_PASS);
  });

  it("turns off and on from the sidebar, and remembers it", () => {
    renderThread();
    waitOutPause();
    fireEvent.click(screen.getByRole("button", { name: HIDE }));
    expect(lines()).toHaveLength(0);
    expect(localStorage.getItem(STORAGE_KEYS.backgroundThread)).toBe("false");
    waitOutPause();
    expect(lines()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: SHOW }));
    waitOutPause();
    expect(lines()).toHaveLength(THREADS_PER_PASS);
  });

  it("stays off, with no switch, for users who ask for less motion", () => {
    const real = window.matchMedia;
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      ...real(query),
      matches: query.includes("reduced-motion"),
    }));
    renderThread();
    waitOutPause();
    expect(lines()).toHaveLength(0);
    expect(screen.queryByRole("button", { name: HIDE })).not.toBeInTheDocument();
  });
});
