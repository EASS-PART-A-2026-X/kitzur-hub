/**
 * The recovery timeline: each rule that turns health observations into incident steps.
 */
import { describe, expect, it } from "vitest";
import { HEALTH_STATUS } from "../src/api/generated";
import type { JobsHealth, ServiceHealth } from "../src/api/types";
import { INCIDENT_STEP, INCIDENTS_KEPT, SERVICE_STATE } from "../src/config/status";
import {
  EMPTY_TIMELINE,
  type Observation,
  observe,
  overallState,
  type StatusTimeline,
  serviceStates,
} from "../src/lib/incidents";

const T0 = Date.parse("2026-12-16T10:00:00Z");
const SECOND = 1000;
const BOOT_A = "boot-a";
const BOOT_B = "boot-b";
const QUEUE_MAX = 2;

/** A healthy backend boot. */
function backend(bootId: string): ServiceHealth {
  return { status: HEALTH_STATUS.OK, boot_id: bootId, started_at: "2026-12-16T09:00:00Z" };
}

/** Queue health with the given depth, startup recovery count and live worker count. */
function jobs(queued = 0, recovered = 0, workersAlive = 1): JobsHealth {
  return {
    workers_alive: workersAlive,
    queued,
    running: 0,
    oldest_queued_seconds: null,
    recovered_on_startup: recovered,
    queue_max: QUEUE_MAX,
  };
}

/** One poll, `seconds` after T0. */
function at(seconds: number, parts: Partial<Omit<Observation, "at">> = {}): Observation {
  return {
    at: new Date(T0 + seconds * SECOND),
    backend: backend(BOOT_A),
    ai: true,
    jobs: jobs(),
    ...parts,
  };
}

/** Fold observations into a timeline. */
function run(...observations: Observation[]): StatusTimeline {
  return observations.reduce(observe, EMPTY_TIMELINE);
}

/** Step kinds of the newest closed incident. */
function lastClosedKinds(timeline: StatusTimeline) {
  return timeline.closed[0]?.steps.map((step) => step.kind);
}

describe("observe", () => {
  it("stays empty while everything is healthy", () => {
    const timeline = run(at(0), at(3));
    expect(timeline.open).toBeNull();
    expect(timeline.closed).toEqual([]);
  });

  it("tracks a backend crash from unreachable to restarted, recovered and healthy", () => {
    const down = run(at(0), at(3, { backend: null, ai: null, jobs: null }));
    expect(down.open?.steps.map((step) => step.kind)).toEqual([INCIDENT_STEP.BACKEND_DOWN]);

    const healed = observe(down, at(6, { backend: backend(BOOT_B), jobs: jobs(0, 1) }));
    expect(healed.open).toBeNull();
    expect(lastClosedKinds(healed)).toEqual([
      INCIDENT_STEP.BACKEND_DOWN,
      INCIDENT_STEP.BACKEND_RESTARTED,
      INCIDENT_STEP.JOBS_RECOVERED,
      INCIDENT_STEP.ALL_HEALTHY,
    ]);
    expect(healed.closed[0]?.steps[2]?.count).toBe(1);
    expect(healed.closed[0]?.closedAt).toEqual(new Date(T0 + 6 * SECOND));
  });

  it("calls a return with the same boot a reconnect, not a restart", () => {
    const timeline = run(at(0), at(3, { backend: null, ai: null, jobs: null }), at(6));
    expect(lastClosedKinds(timeline)).toEqual([
      INCIDENT_STEP.BACKEND_DOWN,
      INCIDENT_STEP.BACKEND_BACK,
      INCIDENT_STEP.ALL_HEALTHY,
    ]);
  });

  it("sees a restart shorter than one poll through the changed boot id", () => {
    const timeline = run(at(0), at(3, { backend: backend(BOOT_B), jobs: jobs(0, 1) }));
    expect(lastClosedKinds(timeline)).toEqual([
      INCIDENT_STEP.BACKEND_RESTARTED,
      INCIDENT_STEP.JOBS_RECOVERED,
      INCIDENT_STEP.ALL_HEALTHY,
    ]);
  });

  it("leaves out the recovered step when startup recovered nothing", () => {
    const timeline = run(at(0), at(3, { backend: backend(BOOT_B) }));
    expect(lastClosedKinds(timeline)).toEqual([
      INCIDENT_STEP.BACKEND_RESTARTED,
      INCIDENT_STEP.ALL_HEALTHY,
    ]);
  });

  it("opens at unreachable without inventing a crash when the page starts with the backend down", () => {
    const timeline = run(at(0, { backend: null, ai: null, jobs: null }));
    expect(timeline.open?.steps.map((step) => step.kind)).toEqual([INCIDENT_STEP.BACKEND_DOWN]);
    expect(timeline.lastBootId).toBeNull();
    const back = observe(timeline, at(3));
    expect(lastClosedKinds(back)).toEqual([
      INCIDENT_STEP.BACKEND_DOWN,
      INCIDENT_STEP.BACKEND_BACK,
      INCIDENT_STEP.ALL_HEALTHY,
    ]);
  });

  it("opens no AI step while the backend itself is down", () => {
    const timeline = run(at(0), at(3, { backend: null, ai: false, jobs: null }));
    expect(timeline.open?.steps.map((step) => step.kind)).toEqual([INCIDENT_STEP.BACKEND_DOWN]);
  });

  it("tracks the AI service going down and coming back", () => {
    const timeline = run(at(0), at(3, { ai: false }), at(6));
    expect(lastClosedKinds(timeline)).toEqual([
      INCIDENT_STEP.AI_DOWN,
      INCIDENT_STEP.AI_BACK,
      INCIDENT_STEP.ALL_HEALTHY,
    ]);
  });

  it("remembers an AI outage across a backend outage", () => {
    const timeline = run(
      at(0),
      at(3, { ai: false }),
      at(6, { backend: null, ai: null, jobs: null }),
      at(9),
    );
    expect(lastClosedKinds(timeline)).toEqual([
      INCIDENT_STEP.AI_DOWN,
      INCIDENT_STEP.BACKEND_DOWN,
      INCIDENT_STEP.BACKEND_BACK,
      INCIDENT_STEP.AI_BACK,
      INCIDENT_STEP.ALL_HEALTHY,
    ]);
  });

  it("tracks a full queue until it drains", () => {
    const timeline = run(at(0), at(3, { jobs: jobs(QUEUE_MAX) }), at(6));
    expect(lastClosedKinds(timeline)).toEqual([
      INCIDENT_STEP.QUEUE_FULL,
      INCIDENT_STEP.QUEUE_DRAINED,
      INCIDENT_STEP.ALL_HEALTHY,
    ]);
  });

  it("tracks zero live workers as a down incident until workers return", () => {
    const timeline = run(at(0), at(3, { jobs: jobs(0, 0, 0) }), at(6));
    expect(lastClosedKinds(timeline)).toEqual([
      INCIDENT_STEP.WORKERS_DOWN,
      INCIDENT_STEP.WORKERS_BACK,
      INCIDENT_STEP.ALL_HEALTHY,
    ]);
  });

  it("adds no duplicate step for repeated identical polls", () => {
    const down = { backend: null, ai: null, jobs: null };
    const timeline = run(at(0), at(3, down), at(6, down), at(9, down));
    expect(timeline.open?.steps).toHaveLength(1);
  });

  it("keeps only the newest incidents, newest first", () => {
    const polls: Observation[] = [at(0)];
    for (let index = 1; index <= INCIDENTS_KEPT + 1; index += 1) {
      polls.push(at(index * 10, { ai: false }), at(index * 10 + 5));
    }
    const timeline = run(...polls);
    expect(timeline.closed).toHaveLength(INCIDENTS_KEPT);
    const [newest, older] = timeline.closed;
    expect(newest && older && newest.id > older.id).toBe(true);
  });
});

describe("serviceStates", () => {
  it("marks AI and queue unknown while the backend is down", () => {
    expect(serviceStates(at(0, { backend: null, ai: false, jobs: null }))).toEqual({
      backend: SERVICE_STATE.DOWN,
      ai: SERVICE_STATE.UNKNOWN,
      jobs: SERVICE_STATE.UNKNOWN,
    });
  });

  it("marks a queue at its limit as degraded", () => {
    expect(serviceStates(at(0, { jobs: jobs(QUEUE_MAX) })).jobs).toBe(SERVICE_STATE.DEGRADED);
  });

  it("marks a queue with zero live workers as down", () => {
    expect(serviceStates(at(0, { jobs: jobs(0, 0, 0) })).jobs).toBe(SERVICE_STATE.DOWN);
  });
});

describe("overallState", () => {
  const { UP, DEGRADED, DOWN, UNKNOWN } = SERVICE_STATE;

  it("is up only when every part is up", () => {
    expect(overallState({ backend: UP, ai: UP, jobs: UP })).toBe(UP);
  });

  it("is down when any part is down, even with others busy or unknown", () => {
    expect(overallState({ backend: UP, ai: DOWN, jobs: DEGRADED })).toBe(DOWN);
    expect(overallState({ backend: DOWN, ai: UNKNOWN, jobs: UNKNOWN })).toBe(DOWN);
  });

  it("is degraded when the queue is full and nothing is down", () => {
    expect(overallState({ backend: UP, ai: UP, jobs: DEGRADED })).toBe(DEGRADED);
  });

  it("is unknown before the first poll answers", () => {
    expect(overallState(null)).toBe(UNKNOWN);
    expect(overallState({ backend: UP, ai: UNKNOWN, jobs: UP })).toBe(UNKNOWN);
  });
});
