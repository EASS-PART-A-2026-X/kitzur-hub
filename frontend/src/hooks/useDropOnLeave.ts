/**
 * Dropping cached queries of a deleted record once the page that deleted it is gone.
 */
import { type QueryKey, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";

/**
 * Drop cached queries when the calling component leaves the screen.
 *
 * Developer note: dropped earlier, the page still on screen would ask the server for the deleted
 * record's data again, and could cache the answer.
 *
 * @returns A function that names the query key prefixes to drop.
 */
export function useDropOnLeave(): (keys: readonly QueryKey[]) => void {
  const client = useQueryClient();
  const pending = useRef<readonly QueryKey[]>([]);
  useEffect(
    () => () => {
      for (const queryKey of pending.current) client.removeQueries({ queryKey });
    },
    [client],
  );
  return useCallback((keys) => {
    pending.current = keys;
  }, []);
}
