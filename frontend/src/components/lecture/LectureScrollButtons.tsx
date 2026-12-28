/**
 * Two small buttons that jump to the top and the bottom of a lecture page, placed inside a bar or
 * panel that stays on screen.
 */
import { Tooltip } from "@mantine/core";
import { IconArrowDown, IconArrowUp } from "@tabler/icons-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ICON_SIZE } from "../../config/constants";
import { prefersReducedMotion } from "../../lib/motion";

/** Length of a jump: long enough to see the direction, short enough not to wait for it. */
const SCROLL_MS = 250;

/** A page with less than this left to scroll is short enough to need no buttons. */
const MIN_SCROLLABLE_PX = 200;

/** How far from an end the page still counts as being there (fractional scroll positions). */
const EDGE_SLACK_PX = 8;

/** Power of the ease-out curve: starts fast and settles. */
const EASE_POWER = 3;

/** Above the pair, because a sideways label would cover the other button or leave the screen. */
const TOOLTIP_POSITION = "top";

/** The furthest the page scrolls. @returns The distance in pixels. */
const maxScroll = () => document.documentElement.scrollHeight - window.innerHeight;

/**
 * Follow whether the page is long enough to scroll and which end it is at.
 *
 * Developer note: the page also grows and shrinks without a scroll (a tab opens, an answer
 * arrives), so its size is observed too.
 *
 * @returns Whether to offer the jumps, and whether the page is at its top or bottom.
 */
function usePageEnds() {
  const [scrollable, setScrollable] = useState(false);
  const [atTop, setAtTop] = useState(true);
  const [atBottom, setAtBottom] = useState(false);

  useEffect(() => {
    /** Read the page's size and position. */
    const update = () => {
      const max = maxScroll();
      setScrollable(max > MIN_SCROLLABLE_PX);
      setAtTop(window.scrollY <= EDGE_SLACK_PX);
      setAtBottom(window.scrollY >= max - EDGE_SLACK_PX);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(document.body);
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  return { scrollable, atTop, atBottom };
}

/**
 * A quick eased page scroll, or an instant one when the user prefers reduced motion.
 *
 * Developer note: the browser's own smooth scroll takes longer the further it goes, over a second
 * on a long summary, so this one runs for a fixed time. A new jump replaces the running one.
 *
 * @returns The scroll action, taking the target in pixels from the top.
 */
function useQuickScroll() {
  const frame = useRef<number | null>(null);

  const stop = useCallback(() => {
    if (frame.current !== null) window.cancelAnimationFrame(frame.current);
    frame.current = null;
  }, []);
  useEffect(() => stop, [stop]);

  return (target: number) => {
    stop();
    if (prefersReducedMotion() || typeof window.requestAnimationFrame !== "function") {
      window.scrollTo(0, target);
      return;
    }
    const from = window.scrollY;
    const startedAt = performance.now();
    /** Move to where the page should be now, until the time is up. */
    const step = () => {
      const progress = Math.min((performance.now() - startedAt) / SCROLL_MS, 1);
      window.scrollTo(0, from + (target - from) * (1 - (1 - progress) ** EASE_POWER));
      frame.current = progress < 1 ? window.requestAnimationFrame(step) : null;
    };
    frame.current = window.requestAnimationFrame(step);
  };
}

/**
 * The up and down buttons; hidden on a page that barely scrolls, each disabled at its own end.
 *
 * @returns The pair, or null on a short page.
 */
export function LectureScrollButtons() {
  const { t } = useTranslation();
  const { scrollable, atTop, atBottom } = usePageEnds();
  const scrollTo = useQuickScroll();
  if (!scrollable) return null;

  const top = t("lectureAnalysis.scrollToTop");
  const bottom = t("lectureAnalysis.scrollToBottom");
  return (
    <div className="kh-scroll-controls">
      <Tooltip label={top} position={TOOLTIP_POSITION}>
        <button
          type="button"
          className="kh-scroll-button"
          aria-label={top}
          aria-disabled={atTop}
          onClick={() => {
            if (!atTop) scrollTo(0);
          }}
        >
          <IconArrowUp size={ICON_SIZE.MENU} aria-hidden />
        </button>
      </Tooltip>
      <Tooltip label={bottom} position={TOOLTIP_POSITION}>
        <button
          type="button"
          className="kh-scroll-button"
          aria-label={bottom}
          aria-disabled={atBottom}
          onClick={() => {
            if (!atBottom) scrollTo(maxScroll());
          }}
        >
          <IconArrowDown size={ICON_SIZE.MENU} aria-hidden />
        </button>
      </Tooltip>
    </div>
  );
}
