/**
 * The passing background thread: its random curve, its pause between passes and its switch.
 */
import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PassingThread } from "../src/components/PassingThread";
import { ThreadToggle } from "../src/components/sidebar/ThreadToggle";
import { STORAGE_KEYS } from "../src/config/storage";
import { THREAD_PAUSE_MS } from "../src/config/thread";
import { threadPath } from "../src/lib/thread";
import { renderWithProviders } from "./render";

const AREA = { left: 100, top: 0, width: 1000, height: 800 };
const HIDE = "כיבוי החוט ברקע";
const SHOW = "הפעלת החוט ברקע";

/** The drawn thread, if one is passing. */
const line = () => document.querySelector(".kh-thread-line");

/** Let the longest possible pause go by. */
const waitOutPause = () => act(() => vi.advanceTimersByTime(THREAD_PAUSE_MS.MAX));

/** Render the thread beside its switch, as the page and the sidebar do. */
const renderThread = () =>
  renderWithProviders(
    <>
      <PassingThread />
      <ThreadToggle collapsed={false} />
    </>,
  );

beforeEach(() => vi.useFakeTimers());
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
  it("passes once, rests, then passes along a new curve", () => {
    renderThread();
    expect(line()).toBeNull();
    waitOutPause();
    const first = line();
    if (!first) throw new Error("no thread passed");
    // React listens for the prefixed name here, because jsdom has no AnimationEvent.
    fireEvent(first, new Event("webkitAnimationEnd", { bubbles: true }));
    expect(line()).toBeNull();
    waitOutPause();
    expect(line()).not.toBeNull();
  });

  it("turns off and on from the sidebar, and remembers it", () => {
    renderThread();
    waitOutPause();
    fireEvent.click(screen.getByRole("button", { name: HIDE }));
    expect(line()).toBeNull();
    expect(localStorage.getItem(STORAGE_KEYS.backgroundThread)).toBe("false");
    waitOutPause();
    expect(line()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: SHOW }));
    waitOutPause();
    expect(line()).not.toBeNull();
  });

  it("stays off, with no switch, for users who ask for less motion", () => {
    const real = window.matchMedia;
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      ...real(query),
      matches: query.includes("reduced-motion"),
    }));
    renderThread();
    waitOutPause();
    expect(line()).toBeNull();
    expect(screen.queryByRole("button", { name: HIDE })).not.toBeInTheDocument();
  });
});
