/**
 * Constants of the lecture timeline bar (kept apart from constants.ts, which is at its size limit).
 */
import { TOUCH_OR_PHONE_QUERY } from "./touch";

/** Media query where timeline marks need 44px touch targets and wider grouping gaps. */
export const TIMELINE_TOUCH_QUERY = TOUCH_OR_PHONE_QUERY;

/**
 * Minimum percentage gap between two gold mark buttons on desktop, matching a 20px hit target on
 * a typical desktop track so neighbouring marks never overlap.
 */
export const DESKTOP_MARK_GAP_PCT = 3;

/**
 * Minimum percentage gap between two gold mark buttons on touch screens, matching a 44px hit
 * target on a 358px phone track (~12.3%) so neighbouring marks never overlap.
 */
export const TOUCH_MARK_GAP_PCT = 13;

/** Divisor that turns a minimum mark gap into the safe inset from each track edge. */
export const HALF = 2;

/** Full width of the timeline track in percent. */
export const TRACK_END_PCT = 100;

/** Distinct calm editorial colours cycled across neighbouring timeline topics (gold stays for hints). */
export const TIMELINE_TOPIC_TONE_COUNT = 5;

/** Tone identifiers shown in the timeline legend, capped at three so the key stays compact. */
export const TIMELINE_KEY_TONES = ["0", "1", "2"] as const;
