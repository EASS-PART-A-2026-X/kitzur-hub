/**
 * The radar lane's body: the lecture as a line from start to end, with a short grey tick at each
 * suspicious moment the scan found and a tall gold tick at each confirmed exam hint.
 */
import { RADAR_SCOPE } from "../../../config/constants";

const MID = RADAR_SCOPE.STRIP_HEIGHT / 2;

/**
 * Draw one tick centred on the strip's line.
 *
 * @param mark Where the moment sits, from 0 to 1.
 * @param height Tick height in viewBox units.
 * @param className The tick's style.
 * @returns The tick.
 */
function tick(mark: number, height: number, className: string, key: string) {
  return (
    <rect
      key={key}
      className={className}
      x={mark * RADAR_SCOPE.VIEW - RADAR_SCOPE.TICK_WIDTH / 2}
      y={MID - height / 2}
      width={RADAR_SCOPE.TICK_WIDTH}
      height={height}
    />
  );
}

/**
 * Lecture strip with candidate and hit ticks.
 *
 * @param props Candidate and hit marks, and the strip's spoken label.
 * @returns The strip.
 */
export function RadarStrip({
  candidateMarks,
  hitMarks,
  label,
}: {
  candidateMarks: number[];
  hitMarks: number[];
  label: string;
}) {
  return (
    <svg
      className="kh-strip"
      viewBox={`0 0 ${RADAR_SCOPE.VIEW} ${RADAR_SCOPE.STRIP_HEIGHT}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
    >
      <line className="kh-strip-base" x1="0" y1={MID} x2={RADAR_SCOPE.VIEW} y2={MID} />
      {candidateMarks.map((mark, index) =>
        tick(mark, RADAR_SCOPE.CANDIDATE_TICK, "kh-strip-candidate", `c${index}`),
      )}
      {hitMarks.map((mark, index) => tick(mark, RADAR_SCOPE.HIT_TICK, "kh-strip-hit", `h${index}`))}
    </svg>
  );
}
