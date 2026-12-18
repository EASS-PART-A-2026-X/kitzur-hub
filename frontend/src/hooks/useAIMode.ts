/**
 * The AI service's runtime mode: read it and switch between live models and the offline demo.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, request } from "../api/client";
import { queryKeys } from "../api/keys";
import type { AIMode, AIModeStatus } from "../api/types";
import { HTTP_METHOD } from "../config/constants";

/**
 * Load the current AI mode and whether live mode can be switched on.
 *
 * @returns The query for the mode status.
 */
export function useAIMode() {
  return useQuery({
    queryKey: queryKeys.aiMode,
    queryFn: (): Promise<AIModeStatus> => request(HTTP_METHOD.GET, () => api.GET("/ai/mode")),
  });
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
