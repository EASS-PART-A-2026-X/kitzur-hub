/**
 * Turns health polls into a recovery timeline: one incident per outage, one step per change.
 * Pure: the status page feeds it observations; it never fetches or animates on its own.
 */
import type { JobsHealth, ServiceHealth } from "../api/types";
import {
  INCIDENT_STEP,
  INCIDENTS_KEPT,
  type IncidentStepKind,
  SERVICE_STATE,
  type ServiceState,
} from "../config/status";

/** One poll of the three health endpoints; `null` means the probe failed or could not run. */
export interface Observation {
  at: Date;
  backend: ServiceHealth | null;
  ai: boolean | null;
  jobs: JobsHealth | null;
}

/** What the page shows for each part of the system. */
interface ServiceStates {
  backend: ServiceState;
  ai: ServiceState;
  jobs: ServiceState;
}

/** One thing that happened during an incident. `count` is set for recovered jobs. */
interface IncidentStep {
  kind: IncidentStepKind;
  at: Date;
  count?: number;
}

/** One outage, from its first step until everything is healthy again. */
export interface Incident {
  id: number;
  steps: IncidentStep[];
  closedAt: Date | null;
}

/** Everything the timeline remembers between polls. */
export interface StatusTimeline {
  lastBootId: string | null;
  /** Last state seen for each part, skipping polls where it was unknown. */
  known: Partial<ServiceStates>;
  open: Incident | null;
  closed: Incident[];
  nextId: number;
}

/** The timeline before the first poll. */
export const EMPTY_TIMELINE: StatusTimeline = {
  lastBootId: null,
  known: {},
  open: null,
  closed: [],
  nextId: 1,
};

/**
 * Classify one poll into a state per part of the system.
 *
 * @param obs The poll.
 * @returns Backend, AI and queue states; AI and queue are unknown while the backend is down,
 *   because both are probed through it.
 */
export function serviceStates(obs: Observation): ServiceStates {
  if (!obs.backend) {
    return {
      backend: SERVICE_STATE.DOWN,
      ai: SERVICE_STATE.UNKNOWN,
      jobs: SERVICE_STATE.UNKNOWN,
    };
  }
  return {
    backend: SERVICE_STATE.UP,
    ai: aiState(obs.ai),
    jobs: jobsState(obs.jobs),
  };
}

/** Worst first: the page headline names the most serious state of any part. */
const SEVERITY: readonly ServiceState[] = [
  SERVICE_STATE.DOWN,
  SERVICE_STATE.DEGRADED,
  SERVICE_STATE.UNKNOWN,
];

/**
 * Sum up the whole system in one state for the page headline.
 *
 * @param states Each part's state, or `null` before the first poll answers.
 * @returns The worst state of any part, or unknown before the first poll.
 */
export function overallState(states: ServiceStates | null): ServiceState {
  if (!states) {
    return SERVICE_STATE.UNKNOWN;
  }
  const all = Object.values(states);
  return SEVERITY.find((state) => all.includes(state)) ?? SERVICE_STATE.UP;
}

/**
 * Map the AI probe result to a state.
 *
 * @param ai Probe result.
 * @returns The AI state.
 */
function aiState(ai: boolean | null): ServiceState {
  if (ai === null) {
    return SERVICE_STATE.UNKNOWN;
  }
  return ai ? SERVICE_STATE.UP : SERVICE_STATE.DOWN;
}

/**
 * Map queue health to a state: zero live workers cannot run any job (down), and a full queue
 * refuses new jobs (degraded).
 *
 * @param jobs Queue health.
 * @returns The queue state.
 */
function jobsState(jobs: JobsHealth | null): ServiceState {
  if (!jobs) {
    return SERVICE_STATE.UNKNOWN;
  }
  if (jobs.workers_alive <= 0) {
    return SERVICE_STATE.DOWN;
  }
  return jobs.queued >= jobs.queue_max ? SERVICE_STATE.DEGRADED : SERVICE_STATE.UP;
}

/**
 * List the backend steps this poll adds.
 *
 * Developer note: the boot id, not the outage, proves a restart. Docker brings the backend
 * back in about a second, often between two polls, so "it was down" is not always seen,
 * while a new boot id always is.
 *
 * @param timeline State before this poll.
 * @param obs The poll.
 * @param now Backend state of this poll.
 * @returns Steps to add.
 */
function backendSteps(
  timeline: StatusTimeline,
  obs: Observation,
  now: ServiceState,
): IncidentStepKind[] {
  const wasDown = timeline.known.backend === SERVICE_STATE.DOWN;
  if (!obs.backend) {
    return wasDown ? [] : [INCIDENT_STEP.BACKEND_DOWN];
  }
  const restarted = timeline.lastBootId !== null && obs.backend.boot_id !== timeline.lastBootId;
  if (restarted) {
    const recovered = (obs.jobs?.recovered_on_startup ?? 0) > 0;
    return recovered
      ? [INCIDENT_STEP.BACKEND_RESTARTED, INCIDENT_STEP.JOBS_RECOVERED]
      : [INCIDENT_STEP.BACKEND_RESTARTED];
  }
  return wasDown && now === SERVICE_STATE.UP ? [INCIDENT_STEP.BACKEND_BACK] : [];
}

/**
 * List the step a part adds when it changes between two known states.
 *
 * @param before Last known state.
 * @param now State of this poll.
 * @param bad The state that starts trouble for this part.
 * @param steps Step kinds for going bad and for coming back.
 * @returns Steps to add.
 */
function transitionSteps(
  before: ServiceState | undefined,
  now: ServiceState,
  bad: ServiceState,
  steps: { worse: IncidentStepKind; better: IncidentStepKind },
): IncidentStepKind[] {
  if (now === bad && before !== bad) {
    return [steps.worse];
  }
  if (now === SERVICE_STATE.UP && before === bad) {
    return [steps.better];
  }
  return [];
}

/**
 * Fold one poll into the timeline.
 *
 * @param timeline State before this poll.
 * @param obs The poll.
 * @returns The new timeline; the input is not changed.
 */
export function observe(timeline: StatusTimeline, obs: Observation): StatusTimeline {
  const now = serviceStates(obs);
  const kinds = [
    ...backendSteps(timeline, obs, now.backend),
    ...transitionSteps(timeline.known.ai, now.ai, SERVICE_STATE.DOWN, {
      worse: INCIDENT_STEP.AI_DOWN,
      better: INCIDENT_STEP.AI_BACK,
    }),
    ...transitionSteps(timeline.known.jobs, now.jobs, SERVICE_STATE.DOWN, {
      worse: INCIDENT_STEP.WORKERS_DOWN,
      better: INCIDENT_STEP.WORKERS_BACK,
    }),
    ...transitionSteps(timeline.known.jobs, now.jobs, SERVICE_STATE.DEGRADED, {
      worse: INCIDENT_STEP.QUEUE_FULL,
      better: INCIDENT_STEP.QUEUE_DRAINED,
    }),
  ];
  const steps = kinds.map(
    (kind): IncidentStep =>
      kind === INCIDENT_STEP.JOBS_RECOVERED
        ? { kind, at: obs.at, count: obs.jobs?.recovered_on_startup ?? 0 }
        : { kind, at: obs.at },
  );

  let open = timeline.open;
  let nextId = timeline.nextId;
  if (steps.length > 0) {
    open = open
      ? { ...open, steps: [...open.steps, ...steps] }
      : { id: nextId, steps, closedAt: null };
    nextId = open.id === nextId ? nextId + 1 : nextId;
  }

  let closed = timeline.closed;
  const healthy = Object.values(now).every((state) => state === SERVICE_STATE.UP);
  if (open && healthy) {
    const done: Incident = {
      ...open,
      steps: [...open.steps, { kind: INCIDENT_STEP.ALL_HEALTHY, at: obs.at }],
      closedAt: obs.at,
    };
    closed = [done, ...closed].slice(0, INCIDENTS_KEPT);
    open = null;
  }

  return {
    lastBootId: obs.backend?.boot_id ?? timeline.lastBootId,
    known: {
      backend: now.backend,
      ai: now.ai === SERVICE_STATE.UNKNOWN ? timeline.known.ai : now.ai,
      jobs: now.jobs === SERVICE_STATE.UNKNOWN ? timeline.known.jobs : now.jobs,
    },
    open,
    closed,
    nextId,
  };
}
