/**
 * The AI service's runtime mode: read it and switch between live models and the offline demo.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, request } from "../api/client";
import { queryKeys } from "../api/keys";
import type { AIMode, AIModeStatus } from "../api/types";
import { AI_MODE_RECHECK_MS } from "../config/aiMode";
import { HTTP_METHOD } from "../config/constants";

/**
 * Load the current AI mode and whether live mode can be switched on.
 *
 * Developer note: a failed read is repeated until it succeeds, so the sidebar recovers from an
 * outage by itself. Each repeat puts a query without data back to "pending", so the failure is
 * read from its error count, or the row would flicker between "loading" and "unavailable".
 *
 * @returns The mode status once known, and whether reading it has failed so far.
 */
export function useAIMode() {
  const query = useQuery({
    queryKey: queryKeys.aiMode,
    queryFn: (): Promise<AIModeStatus> => request(HTTP_METHOD.GET, () => api.GET("/ai/mode")),
    refetchInterval: ({ state }) => (state.error ? AI_MODE_RECHECK_MS : false),
  });
  return { data: query.data, isError: !query.data && query.errorUpdateCount > 0 };
}

/**
 * Switch every new AI run to a mode.
 *
 * @returns The mutation; call `mutate(mode)`.
 */
export function useSetAIMode() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (mode: AIMode): Promise<AIModeStatus> =>
      request(HTTP_METHOD.PUT, () => api.PUT("/ai/mode", { body: { mode } })),
    onSuccess: (status) => client.setQueryData(queryKeys.aiMode, status),
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.aiMode }),
  });
}
