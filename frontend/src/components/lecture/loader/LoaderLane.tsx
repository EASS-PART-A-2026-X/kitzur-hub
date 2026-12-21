/**
 * One lane of the lecture analysis loader: an icon, the step's name and state, and its body.
 */
import type { ReactNode } from "react";
import type { LoaderStatus } from "../../../config/constants";
import { LANE_STATE, LANE_STATE_OF, LANE_TRACE_LENGTH } from "../../../config/loader";

interface LoaderLaneProps {
  status: LoaderStatus;
  icon: ReactNode;
  name: string;
  state: string;
  /** What the step has made so far: ticks, vessels or cards. */
  children?: ReactNode;
}

/**
 * Lane row. A running lane keeps moving (a gold dash travels around the row) until its result
 * arrives, then settles to a still row with its result line.
 *
 * @param props Status, icon, name, state line and body.
 * @returns The lane.
 */
export function LoaderLane({ status, icon, name, state, children }: LoaderLaneProps) {
  const laneState = LANE_STATE_OF[status];
  const running = laneState === LANE_STATE.RUNNING;
  return (
    <li
      className={running ? "kh-lane kh-lane-running" : "kh-lane"}
      data-status={status}
      data-state={laneState}
    >
      {running && (
        <svg className="kh-lane-trace" aria-hidden>
          <rect className="kh-lane-trace-path" pathLength={LANE_TRACE_LENGTH} />
        </svg>
      )}
      <div className="kh-lane-icon">{icon}</div>
      <div className="kh-lane-text">
        <span className="kh-lane-name">{name}</span>
        <span className="kh-lane-state">{state}</span>
      </div>
      <div className="kh-lane-body">{children}</div>
    </li>
  );
}
