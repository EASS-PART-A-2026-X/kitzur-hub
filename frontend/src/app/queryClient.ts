/**
 * TanStack Query defaults shared by the app and the tests.
 */
import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "../api/errors";
import { API_ERROR_KIND, QUERY_RETRY_COUNT, QUERY_STALE_MS } from "../config/constants";

/** Send requests even when the browser says it is offline: the server may run on this machine. */
const NETWORK_MODE = "always";

/**
 * Decide whether a failed read is worth retrying.
 *
 * Only transient failures are retried. A 404 or 422 will fail the same way again.
 *
 * @param failureCount Attempts so far.
 * @param error What the last attempt threw.
 * @returns True to retry.
 */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  const transient =
    !(error instanceof ApiError) ||
    error.kind === API_ERROR_KIND.UNREACHABLE ||
    error.kind === API_ERROR_KIND.SERVER;
  return transient && failureCount < QUERY_RETRY_COUNT;
}

/**
 * Create a query client with the app's policies.
 *
 * Developer note: `refetchOnReconnect` is on by default only in the "online" network mode, so it
 * is named here to keep a reconnect refreshing the screen.
 *
 * @returns A new QueryClient. Mutations never retry: a write that may have been
 *   applied must not be sent twice.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: shouldRetry,
        staleTime: QUERY_STALE_MS,
        networkMode: NETWORK_MODE,
        refetchOnReconnect: true,
      },
      mutations: { retry: false, networkMode: NETWORK_MODE },
    },
  });
}
