/**
 * Reloads what is on screen, so the student can see whether an interrupted save went through.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { ApiError } from "../api/errors";
import { API_ERROR_KIND } from "../config/constants";

/** Reload the data on screen; resolves to false when the server is still out of reach. */
export type SavedCheck = () => Promise<boolean>;

/**
 * Hook returning a check that replaces a page refresh, which would drop an open form.
 *
 * @returns The check.
 */
export function useSavedCheck(): SavedCheck {
  const client = useQueryClient();
  return useCallback(async () => {
    try {
      await client.refetchQueries({ type: "active" }, { throwOnError: true });
      return true;
    } catch (error) {
      // Any other failure still means the server answered, so the rest of the screen is fresh.
      return !(error instanceof ApiError && error.kind === API_ERROR_KIND.UNREACHABLE);
    }
  }, [client]);
}
