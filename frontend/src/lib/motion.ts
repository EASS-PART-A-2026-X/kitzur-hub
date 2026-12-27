/**
 * Motion helpers that respect the user's reduced-motion setting.
 */

/** Media query for users who asked the system to minimize motion. */
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/**
 * Report whether the user asked the system to minimize motion.
 *
 * @returns True when the reduced-motion media query matches.
 */
export function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

/**
 * Scroll an element into view, gliding unless the user prefers reduced motion.
 *
 * @param element The element to bring into view.
 * @param block Where the element lands vertically; "nearest" moves only as far as needed.
 */
export function scrollToElement(element: Element, block: ScrollLogicalPosition = "nearest"): void {
  element.scrollIntoView({ behavior: prefersReducedMotion() ? "instant" : "smooth", block });
}

/**
 * Ref callback for a step that appears as a form grows: brings it into view once, on mount.
 *
 * Developer note: React calls a stable ref callback only when the element mounts, so passing
 * this module-level function scrolls a new step in without re-scrolling on every render.
 *
 * @param element The mounted step, or null on unmount.
 */
export function revealOnMount(element: HTMLElement | null): void {
  if (element) scrollToElement(element);
}

/**
 * Bring an item to the middle of its own scrolling list when it is not fully inside it.
 *
 * Developer note: `scrollIntoView` would also scroll the page, which the reader is scrolling.
 *
 * @param scroller The scrolling list.
 * @param item An element inside it.
 */
export function centerInScroller(scroller: Element, item: Element): void {
  const box = scroller.getBoundingClientRect();
  const { top, bottom, height } = item.getBoundingClientRect();
  if (top >= box.top && bottom <= box.bottom) return;
  scroller.scrollTop += top - box.top - (box.height - height) / 2;
}
