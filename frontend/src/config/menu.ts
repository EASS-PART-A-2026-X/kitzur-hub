/**
 * Shared Mantine transition presets for pop-up menus, modals, drawers and tooltips.
 */

/** Short pop keeps menus attached to their trigger without feeling sluggish. */
const MENU_TRANSITION_MS = 150;

/** Calm entrance for dialogs so they settle cleanly instead of snapping into view. */
const MODAL_TRANSITION_MS = 180;

/** Smooth slide duration matching the sidebar rail collapse token (`--kh-duration-med`). */
const DRAWER_TRANSITION_MS = 240;

/** Crisp fade for hover tooltips. */
const TOOLTIP_TRANSITION_MS = 120;

/** Shared easing token matching tokens.css. */
const EASE_OUT = "var(--kh-ease-out)";

/** Transition of every pop-up menu (gears, course switcher, add-to-calendar, timeline marks). */
export const MENU_TRANSITION = {
  transition: "pop",
  duration: MENU_TRANSITION_MS,
  timingFunction: EASE_OUT,
} as const;

/** Transition of every modal dialog. */
export const MODAL_TRANSITION = {
  transition: "fade-up",
  duration: MODAL_TRANSITION_MS,
  timingFunction: EASE_OUT,
} as const;

/** Transition of drawers (mobile navigation). */
export const DRAWER_TRANSITION = {
  duration: DRAWER_TRANSITION_MS,
  timingFunction: EASE_OUT,
} as const;

/** Transition of tooltips. */
export const TOOLTIP_TRANSITION = {
  transition: "fade",
  duration: TOOLTIP_TRANSITION_MS,
  timingFunction: EASE_OUT,
} as const;
