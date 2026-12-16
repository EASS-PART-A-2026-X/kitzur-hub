/**
 * Live system status: polls the health endpoints and folds every poll into the recovery timeline.
 */
import { useQuery } from "@tanstack/react-query";
import { useEffect, useReducer } from "react";
import { api, request } from "../api/client";
import { queryKeys } from "../api/keys";
import type { JobsHealth, ServiceHealth } from "../api/types";
import { HTTP_METHOD } from "../config/constants";
import { STATUS_POLL_MS } from "../config/status";
import { EMPTY_TIMELINE, type Observation, observe, serviceStates } from "../lib/incidents";

/**
 * Run one health call and turn any failure into `null`: on this page a failure is data.
 *
 * @param call The request.
 * @returns The body, or `null` when the call failed.
 */
async function orNull<T>(call: () => Promise<T>): Promise<T | null> {
  try {
    return await call();
  } catch {
    return null;
  }
}

/**
 * Probe the backend, then (only if it answered) the AI service and the queue through it.
 *
 * Developer note: one query per poll keeps the three answers of an observation together, so
 * a restart and its recovered-jobs count land in the same timeline step.
 *
 * @returns One observation; never throws.
 */
async function poll(): Promise<Observation> {
  const backend = await orNull(
    (): Promise<ServiceHealth> => request(HTTP_METHOD.GET, () => api.GET("/health")),
  );
  if (!backend) {
    return { at: new Date(), backend: null, ai: null, jobs: null };
  }
  const [ai, jobs] = await Promise.all([
    orNull(() => request(HTTP_METHOD.GET, () => api.GET("/health/ai"))),
    orNull((): Promise<JobsHealth> => request(HTTP_METHOD.GET, () => api.GET("/health/jobs"))),
  ]);
  return { at: new Date(), backend, ai: ai !== null, jobs };
}

/**
 * Poll the system's health and keep its recovery timeline.
 *
 * @returns The latest observation (`null` before the first poll), the state of each part,
 *   and the timeline.
 */
export function useSystemStatus() {
  const query = useQuery({
    queryKey: queryKeys.health,
    queryFn: poll,
    refetchInterval: STATUS_POLL_MS,
    refetchIntervalInBackground: true,
    retry: false,
  });
  const [timeline, record] = useReducer(observe, EMPTY_TIMELINE);
  const latest = query.data ?? null;

  useEffect(() => {
    if (latest) {
      record(latest);
    }
  }, [latest]);

  return { latest, states: latest ? serviceStates(latest) : null, timeline };
}
