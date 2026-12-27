/**
 * Constants of the app shell: the sidebar rail and the colour scheme switch (kept apart from
 * constants.ts, which is at its size limit).
 */
import type { CourseSection } from "./constants";

/** Rail tooltips open toward the content; the sidebar sits on the right in this RTL app. */
export const RAIL_TOOLTIP_POSITION = "left";

/** Mantine colour schemes the theme switch moves between. */
export const COLOR_SCHEME = { LIGHT: "light", DARK: "dark" } as const;

/** Widths where the sidebar can be a rail; mirrors the breakpoint in `frame.css`. */
export const RAIL_MEDIA_QUERY = "(width > 52.5em)";

/** Course menu width when it opens from the narrow rail, where it cannot match its button. */
export const RAIL_MENU_WIDTH = 240;

/** Course menu: below its full-width button, or beside the rail toward the content (RTL). */
export const COURSE_MENU_POSITION = { FULL: "bottom-start", RAIL: "left-start" } as const;

/**
 * Mantine Drawer side for the phone menu. Mantine maps "left" to `justify-content: flex-start` and
 * flips the slide transition in RTL, so "left" opens from the start side (right in Hebrew).
 */
export const DRAWER_START_POSITION = "left";

/** Width of the phone navigation Drawer, matching the desktop sidebar's widest size. */
export const PHONE_DRAWER_SIZE = "var(--kh-sidebar-max)";

/**
 * Course sections in the sidebar, split into visual groups with a divider between them. The first
 * group follows the desk and lectures links; together the groups list every course section once.
 */
export const SIDEBAR_SECTION_GROUPS: readonly (readonly CourseSection[])[] = [
  ["ask"],
  ["practice", "exams"],
  ["tasks", "materials"],
];

/** Id of the content panel: where the skip link leads and where focus goes after navigation. */
export const CONTENT_ID = "kh-content";

/** The page's main heading, which gets focus after navigation. */
export const PAGE_HEADING_SELECTOR = "h1";

/** Lets script focus a heading or panel without making it a Tab stop. */
export const PROGRAMMATIC_TAB_INDEX = -1;

/** A first load longer than this says it is slow and offers a retry; normal loads take under 1 s. */
export const SLOW_LOADING_MS = 6000;
