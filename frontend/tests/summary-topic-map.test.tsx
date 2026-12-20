/**
 * The summary's topic map: reading progress, jumping to a topic, saved read marks and the
 * scroll-spy that follows the topic on screen.
 */
import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LectureSummary } from "../src/api/types";
import { LectureSummaryView } from "../src/components/lecture/LectureSummaryView";
import { ANALYSIS } from "./lectureAnalysisFixtures";
import { renderWithProviders } from "./render";

const LECTURE_ID = 5;
const MAP = "מפת הנושאים";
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
 * Render the summary view for a lecture.
 *
 * @param lectureId The lecture whose read marks are used.
 * @returns Testing Library's render result.
 */
function renderSummary(lectureId = LECTURE_ID) {
  return renderWithProviders(
    <LectureSummaryView lectureId={lectureId} summary={SUMMARY} onJump={() => {}} />,
  );
}

/** The topic map navigation. @returns The nav element. */
const topicMap = () => screen.getByRole("navigation", { name: MAP });

/** A topic map item by its title. @param title The topic title. @returns The item button. */
const mapItem = (title: string) =>
  within(topicMap()).getByRole("button", { name: new RegExp(title) });

/** A topic card's own toggle by its title. @param title The topic title. @returns The toggle. */
const cardToggle = (title: string) => screen.getByRole("button", { name: `פתיחת הנושא ${title}` });

/** The progress line for a read count. @param read Topics read. @returns The expected text. */
const progress = (read: number) => `קראתם ${read} מתוך ${SUMMARY.sections.length} נושאים`;

afterEach(() => vi.unstubAllGlobals());

describe("summary topic map", () => {
  it("lists every topic and starts with nothing read", () => {
    renderSummary();
    expect(within(topicMap()).getAllByRole("listitem")).toHaveLength(SUMMARY.sections.length);
    expect(within(topicMap()).getByText(progress(0))).toBeInTheDocument();
    expect(within(topicMap()).queryByText("נקרא")).toBeNull();
  });

  it("opens a topic from the map, marks it read and remembers it for that lecture", async () => {
    const { unmount } = renderSummary();
    // Close the first topic, so jumping past it does not count it as read too.
    await userEvent.click(cardToggle(SUMMARY.sections[0].title));
    expect(cardToggle(SECOND)).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(mapItem(SECOND));
    expect(cardToggle(SECOND)).toHaveAttribute("aria-expanded", "true");
    expect(within(topicMap()).getByText(progress(1))).toBeInTheDocument();
    expect(mapItem(SECOND)).toHaveAccessibleName(new RegExp(`${SECOND}.*נקרא`));
    expect(JSON.parse(localStorage.getItem(`kh.summaryRead.${LECTURE_ID}`) ?? "null")).toEqual({
      version: SUMMARY.updated_at,
      read: [1],
    });

    unmount();
    renderSummary();
    expect(within(topicMap()).getByText(progress(1))).toBeInTheDocument();
    expect(mapItem(SECOND)).toHaveAccessibleName(/נקרא/);
  });

  it("keeps read marks per lecture", async () => {
    const { unmount } = renderSummary();
    await userEvent.click(mapItem(SECOND));
    unmount();
    renderSummary(LECTURE_ID + 1);
    expect(within(topicMap()).getByText(progress(0))).toBeInTheDocument();
  });

  it("marks a topic read when its own toggle opens it", async () => {
    renderSummary();
    await userEvent.click(cardToggle(THIRD));
    expect(cardToggle(THIRD)).toHaveAttribute("aria-expanded", "true");
    expect(within(topicMap()).getByText(progress(1))).toBeInTheDocument();
    expect(mapItem(THIRD)).toHaveAccessibleName(/נקרא/);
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
  it("moves the current topic as cards scroll by and marks an open topic read once passed", () => {
    FakeObserver.last = null;
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    renderSummary();
    const [firstTitle] = SUMMARY.sections.map((section) => section.title);
    expect(observer().targets).toHaveLength(SUMMARY.sections.length);
    expect(mapItem(firstTitle)).toHaveAttribute("aria-current", "location");

    // The first report is the page as it loaded: it moves the highlight but reads nothing.
    observer().fire([[1, true]]);
    expect(mapItem(SECOND)).toHaveAttribute("aria-current", "location");
    expect(within(topicMap()).getByText(progress(0))).toBeInTheDocument();
    observer().fire([
      [1, false],
      [0, true],
    ]);
    observer().fire([
      [0, false],
      [1, true],
    ]);
    expect(mapItem(SECOND)).toHaveAttribute("aria-current", "location");
    expect(mapItem(firstTitle)).not.toHaveAttribute("aria-current");
    expect(mapItem(firstTitle)).toHaveAccessibleName(/נקרא/);
    expect(within(topicMap()).getByText(progress(1))).toBeInTheDocument();

    observer().fire([
      [1, false],
      [2, true],
    ]);
    expect(mapItem(THIRD)).toHaveAttribute("aria-current", "location");
    expect(within(topicMap()).getByText(progress(1))).toBeInTheDocument();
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
    // Only the jump target is read: the open first topic was jumped over, not read on past.
    expect(within(topicMap()).getByText(progress(1))).toBeInTheDocument();
  });

  it("forgets read marks when the summary is rewritten", async () => {
    const { unmount } = renderSummary();
    await userEvent.click(mapItem(SECOND));
    unmount();
    renderWithProviders(
      <LectureSummaryView
        lectureId={LECTURE_ID}
        summary={{ ...SUMMARY, updated_at: "2027-01-01T00:00:00" }}
        onJump={() => {}}
      />,
    );
    expect(within(topicMap()).getByText(progress(0))).toBeInTheDocument();
  });
});
