/**
 * Start a background job where a 409 means "one is already running": the conflict is shown
 * inline until that job ends, every other error as a toast.
 */
import type { UseMutationResult } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { isConflict } from "../api/errors";
import { useNotify } from "./useNotify";

/** Whether the job is already running, and how to start one. */
interface BusyStart<TVars> {
  /** The last start was refused because a job of this kind was running. */
  busy: boolean;
  run: (vars: TVars) => void;
}

/**
 * Wrap a job's start mutation.
 *
 * Developer note: once the running job finishes, or once a post-conflict `/jobs` refetch
 * finishes and finds nothing running (the other job ended before the refetch arrived), the
 * conflict notice is stale and the mutation is reset.
 *
 * @param start The start mutation.
 * @param running A job of this kind is being followed now.
 * @param conflictSettled Counter incremented when `/jobs` settles after a 409 conflict.
 * @returns The busy flag and the start function.
 */
export function useBusyStart<T, TVars>(
  start: UseMutationResult<T, Error, TVars>,
  running: boolean,
  conflictSettled: number,
): BusyStart<TVars> {
  const notify = useNotify();
  const wasRunning = useRef(running);
  const lastSettled = useRef(conflictSettled);
  const { reset } = start;

  useEffect(() => {
    const finishedRunning = wasRunning.current && !running;
    const settledIdle = conflictSettled !== lastSettled.current && !running;
    if (finishedRunning || settledIdle) reset();
    wasRunning.current = running;
    lastSettled.current = conflictSettled;
  }, [running, conflictSettled, reset]);

  return {
    busy: isConflict(start.error),
    run: (vars) =>
      start.mutate(vars, {
        onError: (error) => {
          if (!isConflict(error)) notify.error(error);
        },
      }),
  };
}
