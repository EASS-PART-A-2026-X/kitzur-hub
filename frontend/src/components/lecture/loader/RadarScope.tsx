/**
 * The radar lane's icon: a round scope whose beam and arm sweep while the radar runs, even before
 * any hint is confirmed. Each confirmed
 * exam hint lights a blip at the angle of its place in the lecture.
 */
import { LOADER_STATUS, type LoaderStatus, RADAR_SCOPE } from "../../../config/constants";

const CENTER = RADAR_SCOPE.VIEW / 2;
const FULL_TURN = 2 * Math.PI;
const DEGREES_PER_TURN = 360;

/**
 * Return the point on a circle around the scope's centre.
 *
 * @param radius Distance from the centre.
 * @param turn Angle as a fraction of a full turn, clockwise from the top.
 * @returns SVG coordinates.
 */
function pointAt(radius: number, turn: number): { x: number; y: number } {
  const angle = turn * FULL_TURN;
  return { x: CENTER + radius * Math.sin(angle), y: CENTER - radius * Math.cos(angle) };
}

/**
 * Draw a pie wedge that ends at the top of the scope and opens backwards (counter-clockwise).
 *
 * @param degrees How wide the wedge is.
 * @returns An SVG path.
 */
function wedge(degrees: number): string {
  const start = pointAt(RADAR_SCOPE.RING, -degrees / DEGREES_PER_TURN);
  const end = pointAt(RADAR_SCOPE.RING, 0);
  return `M${CENTER} ${CENTER} L${start.x} ${start.y} A${RADAR_SCOPE.RING} ${RADAR_SCOPE.RING} 0 0 1 ${end.x} ${end.y} Z`;
}

const BEAM_LEAD = wedge(RADAR_SCOPE.BEAM_LEAD);
const BEAM_TRAIL = wedge(RADAR_SCOPE.BEAM_TRAIL);

/**
 * Place a blip for a hint at `mark` of the lecture.
 *
 * @param mark Where the hint sits, from 0 (start) to 1 (end).
 * @param index The hint's position in the list; picks its ring.
 * @returns The blip's stable id (hints only ever append) and SVG coordinates.
 */
function blipAt(mark: number, index: number): { id: number; x: number; y: number } {
  const radius = RADAR_SCOPE.BLIP_RADII[index % RADAR_SCOPE.BLIP_RADII.length];
  return { id: index, ...pointAt(radius, mark) };
}

/**
 * Radar scope with a sweeping beam and arm, rings, a cross and one blip per confirmed hint.
 *
 * @param props The lane status and the hints' marks.
 * @returns The scope.
 */
export function RadarScope({ status, hitMarks }: { status: LoaderStatus; hitMarks: number[] }) {
  return (
    <div className="kh-scope" data-status={status} aria-hidden>
      <svg
        className="kh-scope-svg"
        aria-hidden
        viewBox={`0 0 ${RADAR_SCOPE.VIEW} ${RADAR_SCOPE.VIEW}`}
      >
        {status === LOADER_STATUS.ACTIVE && (
          <g className="kh-scope-beam">
            <path className="kh-scope-beam-trail" d={BEAM_TRAIL} />
            <path className="kh-scope-beam-lead" d={BEAM_LEAD} />
            <line
              className="kh-scope-arm"
              x1={CENTER}
              y1={CENTER}
              x2={CENTER}
              y2={CENTER - RADAR_SCOPE.RING}
            />
          </g>
        )}
        <circle className="kh-scope-ring" cx={CENTER} cy={CENTER} r={RADAR_SCOPE.RING} />
        {RADAR_SCOPE.BLIP_RADII.map((radius) => (
          <circle key={radius} className="kh-scope-ring-inner" cx={CENTER} cy={CENTER} r={radius} />
        ))}
        <line className="kh-scope-cross" x1={CENTER} y1="0" x2={CENTER} y2={RADAR_SCOPE.VIEW} />
        <line className="kh-scope-cross" x1="0" y1={CENTER} x2={RADAR_SCOPE.VIEW} y2={CENTER} />
        {hitMarks.map(blipAt).map((blip) => (
          <circle
            key={blip.id}
            className="kh-scope-blip"
            cx={blip.x}
            cy={blip.y}
            r={RADAR_SCOPE.BLIP_SIZE}
          />
        ))}
      </svg>
    </div>
  );
}
