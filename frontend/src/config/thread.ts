/**
 * Constants of the threads that now and then pass behind the Home and Desk content.
 */

/** Threads in one pass: a single hairline was too easy to miss. */
export const THREADS_PER_PASS = 3;

/** Pause between two passes: a short breath, uneven so it never feels like a loop. */
export const THREAD_PAUSE_MS = { MIN: 1000, MAX: 2500 } as const;

/** A pass enters and leaves within this share of its edges, so it never hugs a corner. */
export const THREAD_EDGE_SHARE = { MIN: 0.1, MAX: 0.9 } as const;

/** Largest sideways sway of the S-curve, as a share of the area: gentle, with no loops. */
export const THREAD_MAX_SWAY = 0.25;

/** Where the curve's two control points sit along the way. */
export const THREAD_CONTROL_AT = { FIRST: 0.33, SECOND: 0.67 } as const;

/** An even chance, for choosing an axis and a direction. */
export const COIN_FLIP = 0.5;

/** The path counts as one unit long, so the CSS dash is a share of any curve. */
export const THREAD_PATH_LENGTH = 1;
