/**
 * Shared TanStack Query state helpers.
 */

/** Minimal query fields needed to detect an initial in-flight request. */
interface FirstTryQuery {
  isPending: boolean;
  failureCount: number;
  errorUpdateCount: number;
}

/**
 * Whether a query is still on its first request. One that failed and is retrying, or is loading
 * again after an error, does not count, so a broken service never holds a dashboard card back.
 *
 * @param query The query's state.
 * @returns True until the first answer or failure.
 */
export function isFirstTry(query: FirstTryQuery): boolean {
  return query.isPending && query.failureCount === 0 && query.errorUpdateCount === 0;
}
