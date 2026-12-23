/**
 * Bring the student to the start of what just replaced the content they were on.
 */
import { type RefObject, useEffect, useRef } from "react";

/**
 * Scroll the page to its top and focus an element whenever a value changes, but not on the first
 * render, so opening or reloading a page keeps the browser's own scroll and focus.
 *
 * @param value What is on screen, such as a question index; undefined while it is not known.
 * @returns The ref of the element to focus; give it `tabIndex={-1}`.
 */
export function useTopOnChange<T extends HTMLElement>(
  value: string | number | undefined,
): RefObject<T | null> {
  const ref = useRef<T>(null);
  const shown = useRef(value);
  useEffect(() => {
    const previous = shown.current;
    shown.current = value;
    if (previous === undefined || previous === value) return;
    ref.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [value]);
  return ref;
}
