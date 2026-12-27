/**
 * The summary's topic map: its ask button, jumping to a topic and the scroll-spy that follows the topic on screen.
 */
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LectureSummary } from "../src/api/types";
import { LectureSummaryView } from "../src/components/lecture/LectureSummaryView";
import { centerInScroller } from "../src/lib/motion";
import { ANALYSIS } from "./lectureAnalysisFixtures";
import { renderWithProviders } from "./render";

const MAP = "מפת נושאים";
const ASK = "יש לי שאלה";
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
 * @param summary The summary to show.
 * @param onAsk What the ask buttons call.
 * @returns Testing Library's render result.
 */
function renderSummary(summary = SUMMARY, onAsk = () => {}) {
  return renderWithProviders(
    <LectureSummaryView summary={summary} onJump={() => {}} onAsk={onAsk} />,
  );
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
  it("lists every topic with its number and time, then the glossary, the first one current", () => {
    renderSummary();
    const items = within(topicMap()).getAllByRole("listitem");
    expect(items).toHaveLength(SUMMARY.sections.length + 1);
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

describe("summary topic map on narrow screens", () => {
  it("opens the same map from a button, and an entry closes it and scrolls there", async () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    renderSummary();
    await userEvent.click(screen.getByRole("button", { name: MAP }));
    const dialog = await screen.findByRole("dialog", { name: MAP });
    await userEvent.click(within(dialog).getByRole("button", { name: "מונחים" }));
    expect(scroll.mock.contexts.at(-1)).toBe(screen.getByRole("region", { name: "מונחים" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("ask button beside the summary", () => {
  it("asks from the topic map and from the narrow bar", async () => {
    const onAsk = vi.fn();
    const { container } = renderSummary(SUMMARY, onAsk);
    await userEvent.click(within(topicMap()).getByRole("button", { name: ASK }));
    expect(onAsk).toHaveBeenCalledTimes(1);
    const bar = container.querySelector<HTMLElement>(".kh-topic-map-bar");
    if (!bar) throw new Error("the summary has no narrow bar");
    await userEvent.click(within(bar).getByRole("button", { name: ASK }));
    expect(onAsk).toHaveBeenCalledTimes(2);
  });

  it("stays when the summary has no topics, without an empty map", async () => {
    const onAsk = vi.fn();
    renderSummary({ ...SUMMARY, sections: [] }, onAsk);
    expect(screen.queryByRole("navigation", { name: MAP })).toBeNull();
    expect(screen.queryByRole("button", { name: MAP })).toBeNull();
    const buttons = screen.getAllByRole("button", { name: ASK });
    expect(buttons).toHaveLength(2);
    for (const button of buttons) await userEvent.click(button);
    expect(onAsk).toHaveBeenCalledTimes(2);
  });
});

describe("scroll buttons attached to the topic map", () => {
  const DOWN = "לסוף הדף";

  /** Make the page long enough to offer the buttons, and record its jumps. */
  function longPage() {
    vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(5000);
    return vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  }

  it("scrolls from the map's heading row and from the narrow bar, outside the topic entries", async () => {
    const scrollTo = longPage();
    const { container } = renderSummary();
    expect(container.querySelectorAll(".kh-scroll-controls")).toHaveLength(2);
    for (const place of [".kh-topic-map-head", ".kh-topic-map-bar"]) {
      const box = container.querySelector<HTMLElement>(place);
      if (!box) throw new Error(`the summary has no ${place}`);
      scrollTo.mockClear();
      await userEvent.click(within(box).getByRole("button", { name: DOWN }));
      await waitFor(() => expect(scrollTo).toHaveBeenCalled());
    }
    expect(within(topicMap()).queryByRole("button", { name: DOWN })).toBeNull();
  });

  it("does not repeat them in the drawer", async () => {
    longPage();
    renderSummary();
    await userEvent.click(screen.getByRole("button", { name: MAP }));
    const dialog = await screen.findByRole("dialog", { name: MAP });
    expect(within(dialog).queryByRole("button", { name: DOWN })).toBeNull();
  });

  it("keeps them beside the ask button when the summary has no topics", () => {
    longPage();
    const { container } = renderSummary({ ...SUMMARY, sections: [] });
    const head = container.querySelector<HTMLElement>(".kh-topic-map-head");
    if (!head) throw new Error("the ask panel has no heading row");
    expect(within(head).getByRole("button", { name: ASK })).toBeInTheDocument();
    expect(within(head).getByRole("button", { name: DOWN })).toBeInTheDocument();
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
    expect(observer().targets).toHaveLength(SUMMARY.sections.length + 1);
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

  it("marks the last block at the end of the page, where it cannot reach the reading band", () => {
    FakeObserver.last = null;
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    renderSummary();
    observer().fire([[2, true]]);
    vi.spyOn(window, "scrollY", "get").mockReturnValue(500);
    vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(500);
    fireEvent.scroll(window);
    expect(mapItem("מונחים")).toHaveAttribute("aria-current", "location");
  });
});

describe("centerInScroller", () => {
  /** An element at a vertical place. @param top Its top. @param height Its height. @returns It. */
  function boxAt(top: number, height: number): Element {
    const element = document.createElement("div");
    vi.spyOn(element, "getBoundingClientRect").mockReturnValue(new DOMRect(0, top, 0, height));
    return element;
  }

  it("scrolls the list, not the page, until an item outside it is in its middle", () => {
    const list = boxAt(100, 400);
    centerInScroller(list, boxAt(1000, 40));
    expect(list.scrollTop).toBe(720);
  });

  it("leaves the list alone while the item is fully visible", () => {
    const list = boxAt(100, 400);
    centerInScroller(list, boxAt(300, 40));
    expect(list.scrollTop).toBe(0);
  });
});
