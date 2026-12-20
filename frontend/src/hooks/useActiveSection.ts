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

/**
 * Track the topmost element inside the reading band.
 *
 * Developer note: the observer reports only changes, so the visible set is kept between calls
 * and the current element is its lowest index; when nothing crosses the band, the last one stays.
 * During a jump the cards glide past the band, so updates pause until the scroll ends and the
 * jump's target stays current. The observer's first report describes the page as it loaded, so
 * `scrolled` stays false until a later report: only those come from the user reading on.
 *
 * @param count How many elements are registered; the observer restarts when it changes.
 * @returns The current index, whether the user scrolled to it, a stable ref callback per element,
 *   and a scroll-to action.
 */
export function useActiveSection(count: number) {
  const [{ active, scrolled }, setCurrent] = useState({ active: 0, scrolled: false });
  const elements = useRef<(Element | null)[]>([]);
  const refs = useRef(new Map<number, (element: Element | null) => void>());
  const jumping = useRef(false);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const visible = new Set<number>();
    let first = true;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const index = elements.current.indexOf(entry.target);
          if (entry.isIntersecting) visible.add(index);
          else visible.delete(index);
        }
        if (!jumping.current && visible.size > 0) {
          setCurrent({ active: Math.min(...visible), scrolled: !first });
        }
        first = false;
      },
      { rootMargin: READING_BAND },
    );
    for (const element of elements.current.slice(0, count)) {
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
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
    setCurrent({ active: index, scrolled: false });
    jumping.current = true;
    const done = () => {
      jumping.current = false;
    };
    window.addEventListener("scrollend", done, { once: true });
    window.setTimeout(done, JUMP_MAX_MS);
    scrollToElement(element, "start");
  }, []);

  return { active, scrolled, register, scrollTo };
}
