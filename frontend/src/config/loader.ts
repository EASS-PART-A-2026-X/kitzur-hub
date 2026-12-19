/**
 * Constants of the lecture analysis loader's lanes (kept apart from constants.ts, which is at its
 * size limit).
 */
import { LOADER_STATUS, type LoaderStatus } from "./constants";

/** How a lane moves: waiting to start, running with continuous motion, or settled and still. */
export const LANE_STATE = {
  WAITING: "waiting",
  RUNNING: "running",
  SETTLED: "settled",
} as const;

/** One lane motion state. */
type LaneState = (typeof LANE_STATE)[keyof typeof LANE_STATE];

/** The motion state of each lane status. */
export const LANE_STATE_OF: Record<LoaderStatus, LaneState> = {
  [LOADER_STATUS.PENDING]: LANE_STATE.WAITING,
  [LOADER_STATUS.ACTIVE]: LANE_STATE.RUNNING,
  [LOADER_STATUS.DONE]: LANE_STATE.SETTLED,
};

/**
 * Normalized perimeter of a running lane's traced border: the dash length and its travel in CSS
 * are fractions of one lap, so they hold for any row size.
 */
export const LANE_TRACE_LENGTH = 1;
