/**
 * Notices a first load that takes too long, and sends the stuck requests again.
 */
import { type Query, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { SLOW_LOADING_MS } from "../config/shell";

/** The queries on screen that still have nothing to show. */
const STUCK = {
  type: "active",
  predicate: ({ state }: Query) => state.data === undefined,
} as const;

/**
 * Time the load of the view that calls this, from its first render.
 *
 * Developer note: `refetch` joins a request that is still open instead of sending a new one, so a
 * hung request must be cancelled before asking again.
 *
 * @returns Whether the load is slow by now, and a retry that also starts the wait over.
 */
export function useSlowLoading() {
  const client = useQueryClient();
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (slow) return;
    const timer = window.setTimeout(() => setSlow(true), SLOW_LOADING_MS);
    return () => window.clearTimeout(timer);
  }, [slow]);

  /** Drop the open requests of the page's unloaded queries and send them again. */
  const retry = () => {
    setSlow(false);
    void client.cancelQueries(STUCK).then(() => client.refetchQueries(STUCK));
  };
  return { slow, retry };
}
