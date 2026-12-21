/**
 * The summary's topic map: jumping to a topic and the scroll-spy that follows the topic on screen.
 */
import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LectureSummary } from "../src/api/types";
import { LectureSummaryView } from "../src/components/lecture/LectureSummaryView";
import { ANALYSIS } from "./lectureAnalysisFixtures";
import { renderWithProviders } from "./render";

const MAP = "מפת נושאים";
const SECOND = "PATCH מול PUT";
const THIRD = "שיטות בטוחות";

/**
 * The fixture summary plus a third topic, so the scroll-spy can move past more than one card.
 *
 * @returns A three-topic summary.
 */
function threeTopicSummary(): LectureSummary {
  const summary = ANALYSIS.summary;
  if (!summary) throw new Error("the analysis fixture has no summary");
  const [, second] = summary.sections;
  return {
    ...summary,
    sections: [...summary.sections, { ...second, title: THIRD, segment_index: 4, start_sec: 120 }],
  };
}

const SUMMARY = threeTopicSummary();

/**
 * Render the summary view.
 *
 * @returns Testing Library's render result.
 */
function renderSummary() {
  return renderWithProviders(<LectureSummaryView summary={SUMMARY} onJump={() => {}} />);
}

/** The topic map navigation. @returns The nav element. */
const topicMap = () => screen.getByRole("navigation", { name: MAP });

/** A topic map item by its title. @param title The topic title. @returns The item button. */
const mapItem = (title: string) =>
  within(topicMap()).getByRole("button", { name: new RegExp(title) });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("summary topic map", () => {
  it("lists every topic with its number and time, the first one current", () => {
    renderSummary();
    const items = within(topicMap()).getAllByRole("listitem");
    expect(items).toHaveLength(SUMMARY.sections.length);
    expect(within(items[2]).getByText("3")).toBeInTheDocument();
    expect(within(items[2]).getByText("2:00")).toBeInTheDocument();
    expect(mapItem(SUMMARY.sections[0].title)).toHaveAttribute("aria-current", "location");
  });

  it("scrolls to a topic's card and makes it current", async () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    renderSummary();
    await userEvent.click(mapItem(THIRD));
    expect(scroll.mock.contexts.at(-1)).toBe(document.getElementById("kh-sum-s3"));
    expect(mapItem(THIRD)).toHaveAttribute("aria-current", "location");
  });
});

/** A stand-in IntersectionObserver whose callback the test fires by hand. */
class FakeObserver implements IntersectionObserver {
  static last: FakeObserver | null = null;
  readonly root = null;
  readonly rootMargin: string;
  readonly scrollMargin = "";
  readonly thresholds = [];
  readonly targets: Element[] = [];
  private readonly callback: IntersectionObserverCallback;

  /**
   * Keep the callback and options, and remember this as the latest observer.
   *
   * @param callback What the hook runs on changes.
   * @param options The observer options.
   */
  constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
    this.callback = callback;
    this.rootMargin = options?.rootMargin ?? "";
    FakeObserver.last = this;
  }

  /** Record a watched element. @param target The element. */
  observe(target: Element) {
    this.targets.push(target);
  }

  /** No-op: the test never unwatches one element. */
  unobserve() {}

  /** No-op: nothing to release. */
  disconnect() {}

  /** No queued records. @returns An empty list. */
  takeRecords() {
    return [];
  }

  /**
   * Report which watched elements cross the reading band now.
   *
   * @param changes Pairs of watched index and whether it intersects.
   */
  fire(changes: [index: number, isIntersecting: boolean][]) {
    const entries = changes.map(([index, isIntersecting]): IntersectionObserverEntry => {
      const target = this.targets[index];
      const rect = target.getBoundingClientRect();
      return {
        target,
        isIntersecting,
        intersectionRatio: isIntersecting ? 1 : 0,
        boundingClientRect: rect,
        intersectionRect: rect,
        rootBounds: null,
        time: 0,
      };
    });
    act(() => this.callback(entries, this));
  }
}

/**
 * The observer the summary view created.
 *
 * @returns The latest fake observer.
 */
function observer(): FakeObserver {
  if (!FakeObserver.last) throw new Error("no IntersectionObserver was created");
  return FakeObserver.last;
}

describe("summary scroll-spy", () => {
  it("moves the current topic as cards scroll by", () => {
    FakeObserver.last = null;
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    renderSummary();
    const [firstTitle] = SUMMARY.sections.map((section) => section.title);
    expect(observer().targets).toHaveLength(SUMMARY.sections.length);
    expect(mapItem(firstTitle)).toHaveAttribute("aria-current", "location");

    observer().fire([
      [0, false],
      [1, true],
    ]);
    expect(mapItem(SECOND)).toHaveAttribute("aria-current", "location");
    expect(mapItem(firstTitle)).not.toHaveAttribute("aria-current");
    observer().fire([
      [1, false],
      [0, true],
    ]);
    observer().fire([
      [0, false],
      [1, true],
    ]);
    observer().fire([
      [1, false],
      [2, true],
    ]);
    expect(mapItem(THIRD)).toHaveAttribute("aria-current", "location");
  });

  it("keeps a map jump's target current while the cards glide past", async () => {
    FakeObserver.last = null;
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    renderSummary();
    observer().fire([[0, true]]);
    await userEvent.click(mapItem(THIRD));
    observer().fire([
      [0, false],
      [1, true],
    ]);
    expect(mapItem(THIRD)).toHaveAttribute("aria-current", "location");
  });
});
