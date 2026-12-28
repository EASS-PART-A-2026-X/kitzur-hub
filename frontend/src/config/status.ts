/**
 * Constants of the system status page (kept apart from constants.ts, which is at its size limit).
 */

/** How one part of the system looks from the browser (each has a label in he.ts). */
export const SERVICE_STATE = {
  UP: "up",
  DEGRADED: "degraded",
  DOWN: "down",
  UNKNOWN: "unknown",
} as const;

/** One service state. */
export type ServiceState = (typeof SERVICE_STATE)[keyof typeof SERVICE_STATE];

/** What happened, as one step of a recovery timeline (each has a label in he.ts). */
export const INCIDENT_STEP = {
  BACKEND_DOWN: "backend_down",
  BACKEND_RESTARTED: "backend_restarted",
  BACKEND_BACK: "backend_back",
  JOBS_RECOVERED: "jobs_recovered",
  AI_DOWN: "ai_down",
  AI_BACK: "ai_back",
  WORKERS_DOWN: "workers_down",
  WORKERS_BACK: "workers_back",
  QUEUE_FULL: "queue_full",
  QUEUE_DRAINED: "queue_drained",
  ALL_HEALTHY: "all_healthy",
} as const;

/** One timeline step kind. */
export type IncidentStepKind = (typeof INCIDENT_STEP)[keyof typeof INCIDENT_STEP];

/** Poll every 2 s: a drill's outage lasts a few seconds, and three small GETs are cheap. */
export const STATUS_POLL_SECONDS = 2;

const MS_PER_SECOND = 1000;

/** The same interval in milliseconds, for the poll timer. */
export const STATUS_POLL_MS = STATUS_POLL_SECONDS * MS_PER_SECOND;

/** Closed incidents kept on screen: a full drill run makes about 7, so all of them stay. */
export const INCIDENTS_KEPT = 10;

/** How a timeline step reads at a glance: trouble, healing, or healthy again. */
const STEP_TONE = { BAD: "bad", HEAL: "heal", GOOD: "good" } as const;

/** One step tone. */
type StepTone = (typeof STEP_TONE)[keyof typeof STEP_TONE];

/** The tone of each timeline step kind. */
export const INCIDENT_STEP_TONE: Record<IncidentStepKind, StepTone> = {
  [INCIDENT_STEP.BACKEND_DOWN]: STEP_TONE.BAD,
  [INCIDENT_STEP.AI_DOWN]: STEP_TONE.BAD,
  [INCIDENT_STEP.WORKERS_DOWN]: STEP_TONE.BAD,
  [INCIDENT_STEP.QUEUE_FULL]: STEP_TONE.BAD,
  [INCIDENT_STEP.BACKEND_RESTARTED]: STEP_TONE.HEAL,
  [INCIDENT_STEP.BACKEND_BACK]: STEP_TONE.HEAL,
  [INCIDENT_STEP.JOBS_RECOVERED]: STEP_TONE.HEAL,
  [INCIDENT_STEP.AI_BACK]: STEP_TONE.HEAL,
  [INCIDENT_STEP.WORKERS_BACK]: STEP_TONE.HEAL,
  [INCIDENT_STEP.QUEUE_DRAINED]: STEP_TONE.HEAL,
  [INCIDENT_STEP.ALL_HEALTHY]: STEP_TONE.GOOD,
};
