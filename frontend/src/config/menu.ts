/**
 * Shared Mantine Menu settings for row menus.
 */

/** A short pop keeps the menu feeling attached to its button without slowing the user down. */
const MENU_TRANSITION_MS = 150;

/** Transition of row menus (task gear and add-to-calendar). */
export const MENU_TRANSITION = { transition: "pop", duration: MENU_TRANSITION_MS } as const;
