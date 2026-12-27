/**
 * Moves keyboard focus into the content, on the skip link and after every page change.
 */
import { useCallback, useEffect, useRef } from "react";
import { useLocation } from "react-router";
import { CONTENT_ID, PAGE_HEADING_SELECTOR, PROGRAMMATIC_TAB_INDEX } from "../config/shell";

/**
 * Focus the page heading once the route changes, so the next Tab continues in the content.
 *
 * Developer note: the first page is left alone, because there the skip link must be the first
 * stop. A page that already put focus inside its content (a practice question) keeps it, and a
 * page whose heading is still loading gets focus on the content panel.
 *
 * @returns A function that moves focus to the content now.
 */
export function useNavigationFocus(): () => void {
  const { pathname } = useLocation();
  const shownPath = useRef(pathname);

  const focusContent = useCallback(() => {
    const content = document.getElementById(CONTENT_ID);
    const target = content?.querySelector<HTMLElement>(PAGE_HEADING_SELECTOR) ?? content;
    if (!target) return;
    target.tabIndex = PROGRAMMATIC_TAB_INDEX;
    target.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (shownPath.current === pathname) return;
    shownPath.current = pathname;
    if (!document.getElementById(CONTENT_ID)?.contains(document.activeElement)) focusContent();
  }, [pathname, focusContent]);

  return focusContent;
}
