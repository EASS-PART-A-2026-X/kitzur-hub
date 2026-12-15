/**
 * Start a background job where a 409 means "one is already running": the conflict is shown
 * inline until that job ends, every other error as a toast.
 */
import type { UseMutationResult } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { ApiError } from "../api/errors";
import { API_ERROR_KIND } from "../config/constants";
import { useNotify } from "./useNotify";

/** Whether the job is already running, and how to start one. */
export interface BusyStart {
  /** The last start was refused because a job of this kind was running. */
  busy: boolean;
  run: () => void;
}

/**
 * Whether an error is a 409 conflict.
 *
 * @param error Any error.
 * @returns True for a conflict.
 */
function isConflict(error: unknown): boolean {
  return error instanceof ApiError && error.kind === API_ERROR_KIND.CONFLICT;
}

/**
 * Wrap a start mutation that takes no variables.
 *
 * Developer note: once the running job finishes, the conflict notice is stale, so the
 * mutation is reset when `running` goes from true to false.
 *
 * @param start The start mutation.
 * @param running A job of this kind is being followed now.
 * @returns The busy flag and the start function.
 */
export function useBusyStart<T>(
  start: UseMutationResult<T, Error, void>,
  running: boolean,
): BusyStart {
  const notify = useNotify();
  const wasRunning = useRef(running);
  const { reset } = start;

  useEffect(() => {
    if (wasRunning.current && !running) reset();
    wasRunning.current = running;
  }, [running, reset]);

  return {
    busy: isConflict(start.error),
    run: () =>
      start.mutate(undefined, {
        onError: (error) => {
          if (!isConflict(error)) notify.error(error);
        },
      }),
  };
}
