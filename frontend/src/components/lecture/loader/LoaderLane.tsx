/**
 * One lane of the lecture analysis loader: an icon, the step's name and state, and its body.
 */
import type { ReactNode } from "react";
import type { LoaderStatus } from "../../../config/constants";

interface LoaderLaneProps {
  status: LoaderStatus;
  icon: ReactNode;
  name: string;
  state: string;
  /** What the step has made so far: ticks, vessels or cards. */
  children?: ReactNode;
}

/**
 * Lane row.
 *
 * @param props Status, icon, name, state line and body.
 * @returns The lane.
 */
export function LoaderLane({ status, icon, name, state, children }: LoaderLaneProps) {
  return (
    <li className="kh-lane" data-status={status}>
      <div className="kh-lane-icon">{icon}</div>
      <div className="kh-lane-text">
        <span className="kh-lane-name">{name}</span>
        <span className="kh-lane-state">{state}</span>
      </div>
      <div className="kh-lane-body">{children}</div>
    </li>
  );
}
