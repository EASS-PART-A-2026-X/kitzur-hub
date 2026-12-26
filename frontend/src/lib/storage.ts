/**
 * JSON helpers over localStorage that never throw.
 *
 * Developer note: storage can throw in private mode or when blocked, so every access is
 * wrapped. What is stored here is a convenience, not a rule the server needs, so losing
 * it is always acceptable.
 */

/**
 * Parse a stored JSON text without throwing.
 *
 * @param raw The stored text, or null when nothing is stored.
 * @param fallback Returned when there is no text or it is malformed.
 * @returns The parsed value, or the fallback.
 */
export function parseJson(raw: string | null, fallback: unknown): unknown {
  if (raw === null) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/**
 * Read a JSON value from localStorage.
 *
 * Returns `unknown`: storage is user-editable, so callers check the shape themselves.
 *
 * @param key Storage key.
 * @param fallback Returned when nothing is stored, the value is malformed, or storage throws.
 * @returns The parsed value, or the fallback.
 */
export function readJson(key: string, fallback: unknown): unknown {
  try {
    return parseJson(window.localStorage.getItem(key), fallback);
  } catch {
    return fallback;
  }
}

/**
 * Write a value to localStorage as JSON, doing nothing when storage throws.
 *
 * @param key Storage key.
 * @param value Any JSON-serializable value.
 * @returns False when the value was not stored, for callers that promised to keep it.
 */
export function writeJson(key: string, value: unknown): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    // Storage is optional: the app works the same without it.
    return false;
  }
}

/**
 * Remove a key from localStorage, doing nothing when storage throws.
 *
 * @param key Storage key.
 */
export function removeKey(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Storage is optional: a value left behind is only a stale convenience.
  }
}
