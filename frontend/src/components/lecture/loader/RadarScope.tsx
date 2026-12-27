/**
 * The radar lane's icon: a round scope whose arm and fading trail sweep while the radar runs.
 * Moments being checked show as dim blips that light up as the arm passes; each confirmed exam
 * hint locks in as a gold blip with a ping. A blip's angle is its place in the lecture.
 */
import { LOADER_STATUS, type LoaderStatus, RADAR_SCOPE } from "../../../config/constants";
import { TRAIL_WIDTHS } from "../../../lib/radarTrail";

const CENTER = RADAR_SCOPE.VIEW / 2;
const RING_START = CENTER - RADAR_SCOPE.RING;
const RING_END = CENTER + RADAR_SCOPE.RING;
const FULL_TURN = 2 * Math.PI;
const VIEW_BOX = `0 0 ${RADAR_SCOPE.VIEW} ${RADAR_SCOPE.VIEW}`;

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
 * Draw a pie slice that ends at the arm (the top) and opens backwards (counter-clockwise).
 *
 * @param turn How wide the slice is, as a fraction of a full turn.
 * @returns An SVG path.
 */
function slice(turn: number): string {
  const { RING } = RADAR_SCOPE;
  const start = pointAt(RING, -turn);
  return `M${CENTER} ${CENTER} L${start.x} ${start.y} A${RING} ${RING} 0 0 1 ${CENTER} ${RING_START} Z`;
}

/** Ever wider slices, all ending at the arm: where more of them overlap, the trail is brighter. */
const TRAIL = TRAIL_WIDTHS.map(slice);

/** A blip's stable id (marks only ever append) and the move from the scope's corner to its place. */
interface Blip {
  id: number;
  transform: string;
}

/**
 * Place a blip for a moment at `mark` of the lecture, clockwise from the top of the scope.
 *
 * Developer note: blips are drawn at 0,0 and moved by their group, so a ring scales around its
 * own centre without a CSS transform origin, which browsers resolve differently inside SVG.
 *
 * @param mark Where the moment sits, from 0 (start) to 1 (end).
 * @param index The moment's position in the list; picks its ring.
 * @returns The placed blip.
 */
function blipAt(mark: number, index: number): Blip {
  const radius = RADAR_SCOPE.BLIP_RADII[index % RADAR_SCOPE.BLIP_RADII.length];
  const { x, y } = pointAt(radius, mark);
  return { id: index, transform: `translate(${x} ${y})` };
}

/**
 * Draw one dot per moment being checked.
 *
 * @param blips The placed blips.
 * @param className The dots' style.
 * @returns The dots.
 */
function candidateDots(blips: Blip[], className: string) {
  return blips.map((blip) => (
    <circle
      key={blip.id}
      className={className}
      transform={blip.transform}
      r={RADAR_SCOPE.CANDIDATE_SIZE}
    />
  ));
}

/**
 * Radar scope: the sweep under crisp rings, a cross, a hub and the blips.
 *
 * Developer note: the sweep and the echo are square HTML layers that turn around their own middle,
 * the default origin of an HTML box, so the arm cannot drift off the hub in any browser. The echo
 * is a second, bright copy of the candidate dots seen through a turning window: its inner layer
 * turns back, so the dots stay still and only the light moves.
 *
 * @param props The lane status, and the marks of the moments being checked and of the hints.
 * @returns The scope.
 */
export function RadarScope({
  status,
  candidateMarks,
  hitMarks,
}: {
  status: LoaderStatus;
  candidateMarks: number[];
  hitMarks: number[];
}) {
  const active = status === LOADER_STATUS.ACTIVE;
  const candidates = candidateMarks.map(blipAt);
  return (
    <div className="kh-scope" data-status={status} aria-hidden>
      {active && (
        <div className="kh-scope-sweep">
          <svg className="kh-scope-svg" aria-hidden viewBox={VIEW_BOX}>
            {TRAIL.map((path) => (
              <path key={path} className="kh-radar-trail" d={path} />
            ))}
          </svg>
          <span className="kh-scope-arm" />
        </div>
      )}
      <svg className="kh-scope-svg" aria-hidden viewBox={VIEW_BOX}>
        <circle className="kh-scope-ring" cx={CENTER} cy={CENTER} r={RADAR_SCOPE.RING} />
        {RADAR_SCOPE.BLIP_RADII.map((radius) => (
          <circle key={radius} className="kh-scope-ring-inner" cx={CENTER} cy={CENTER} r={radius} />
        ))}
        <line className="kh-scope-cross" x1={CENTER} y1={RING_START} x2={CENTER} y2={RING_END} />
        <line className="kh-scope-cross" x1={RING_START} y1={CENTER} x2={RING_END} y2={CENTER} />
        <circle className="kh-scope-hub" cx={CENTER} cy={CENTER} r={RADAR_SCOPE.HUB_SIZE} />
        {candidateDots(candidates, "kh-scope-candidate")}
        {hitMarks.map(blipAt).map((blip) => (
          <g key={blip.id} transform={blip.transform}>
            <circle className="kh-scope-ping" r={RADAR_SCOPE.PING_SIZE} />
            <circle className="kh-scope-blip" r={RADAR_SCOPE.BLIP_SIZE} />
          </g>
        ))}
      </svg>
      {active && (
        <div className="kh-scope-echo">
          <svg className="kh-scope-echo-dots" aria-hidden viewBox={VIEW_BOX}>
            {candidateDots(candidates, "kh-scope-echo-dot")}
          </svg>
        </div>
      )}
    </div>
  );
}
