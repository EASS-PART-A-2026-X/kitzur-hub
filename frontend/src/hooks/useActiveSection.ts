/**
 * Scroll-spy: which of a list of elements is the one the user is reading now.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { scrollToElement } from "../lib/motion";

/**
 * The reading band: an element counts as current while it crosses the area from 15% to 35% of
 * the viewport height, where the eye rests while scrolling down a page.
 */
const READING_BAND = "-15% 0px -65% 0px";

/** Upper bound of a smooth jump, for browsers without the `scrollend` event. */
const JUMP_MAX_MS = 1000;

/** How far from its end a page still counts as scrolled to the end (fractional scroll positions). */
const PAGE_END_SLACK_PX = 2;

/**
 * Whether a page that scrolls is at its end, where a short last element never reaches the band.
 *
 * @returns True at the end of the page.
 */
function atPageEnd(): boolean {
  const { scrollHeight, clientHeight } = document.documentElement;
  return window.scrollY > 0 && window.scrollY + clientHeight >= scrollHeight - PAGE_END_SLACK_PX;
}

/**
 * Track the topmost element inside the reading band, or the last one at the end of the page.
 *
 * Developer note: the observer reports only changes, so the visible set is kept between calls
 * and the current element is its lowest index; when nothing crosses the band, the last one stays.
 * During a jump the cards glide past the band, so updates pause until the scroll ends and the
 * jump's target stays current.
 *
 * @param count How many elements are registered; the observer restarts when it changes.
 * @returns The current index, a stable ref callback per element, and a scroll-to action.
 */
export function useActiveSection(count: number) {
  const [active, setActive] = useState(0);
  const elements = useRef<(Element | null)[]>([]);
  const refs = useRef(new Map<number, (element: Element | null) => void>());
  const jumping = useRef(false);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const visible = new Set<number>();
    /** Mark what is being read, unless a jump is gliding past. */
    const update = () => {
      if (jumping.current) return;
      if (atPageEnd()) setActive(count - 1);
      else if (visible.size > 0) setActive(Math.min(...visible));
    };
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const index = elements.current.indexOf(entry.target);
          if (entry.isIntersecting) visible.add(index);
          else visible.delete(index);
        }
        update();
      },
      { rootMargin: READING_BAND },
    );
    for (const element of elements.current.slice(0, count)) {
      if (element) observer.observe(element);
    }
    window.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", update);
    };
  }, [count]);

  /**
   * The ref callback of one element, the same function on every render so React does not
   * detach and reattach it each commit.
   */
  const register = useCallback((index: number) => {
    let ref = refs.current.get(index);
    if (!ref) {
      ref = (element: Element | null) => {
        elements.current[index] = element;
      };
      refs.current.set(index, ref);
    }
    return ref;
  }, []);

  /** Bring an element's top into view and make it current. */
  const scrollTo = useCallback((index: number) => {
    const element = elements.current[index];
    if (!element) return;
    setActive(index);
    jumping.current = true;
    const done = () => {
      jumping.current = false;
    };
    window.addEventListener("scrollend", done, { once: true });
    window.setTimeout(done, JUMP_MAX_MS);
    scrollToElement(element, "start");
  }, []);

  return { active, register, scrollTo };
}
