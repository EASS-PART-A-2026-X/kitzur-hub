/**
 * JSON helpers over localStorage that never throw.
 *
 * Developer note: storage can throw in private mode or when blocked, so every access is
 * wrapped. What is stored here is a convenience, not a rule the server needs, so losing
 * it is always acceptable.
 */

/**
 * Read a JSON value from localStorage.
 *
 * @param key Storage key.
 * @param fallback Returned when nothing is stored, the value is malformed, or storage throws.
 * @returns The parsed value, or the fallback.
 */
export function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

/**
 * Write a value to localStorage as JSON, doing nothing when storage throws.
 *
 * @param key Storage key.
 * @param value Any JSON-serializable value.
 */
export function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage is optional: the app works the same without it.
  }
}
