/**
 * The server's clock, read from the HTTP `Date` header, so a device whose own clock is wrong
 * still shows the right exam time.
 */

const DATE_HEADER = "date";
/** The header has whole seconds and takes time to arrive, so a smaller gap is not a wrong clock. */
const MIN_SKEW_MS = 5000;

/** How far the server's clock is ahead of this device's, in milliseconds. */
let skewMs = 0;

/**
 * Wait for an API call and note the server time its response carries.
 *
 * @param call A pending API call.
 * @returns The call's result, unchanged.
 */
export async function noteServerTime<T extends { response: Response }>(
  call: Promise<T>,
): Promise<T> {
  const result = await call;
  const sentAt = Date.parse(result.response.headers.get(DATE_HEADER) ?? "");
  if (!Number.isNaN(sentAt)) {
    const skew = sentAt - Date.now();
    skewMs = Math.abs(skew) < MIN_SKEW_MS ? 0 : skew;
  }
  return result;
}

/**
 * The current time by the server's clock.
 *
 * @returns Milliseconds since the epoch; the device's own time until a response carried a date.
 */
export function serverNow(): number {
  return Date.now() + skewMs;
}
