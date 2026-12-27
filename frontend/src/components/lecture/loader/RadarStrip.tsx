/**
 * The radar lane's body: the lecture as a line from start to end, with a short grey tick at each
 * suspicious moment the scan found and a tall gold tick at each confirmed exam hint. A scanning
 * beam crosses it while the radar runs.
 */
import { RADAR_SCOPE } from "../../../config/constants";
import { TRAIL_WIDTHS } from "../../../lib/radarTrail";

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
 * One strip-wide copy of the scanning beam: the arm at its far end and the trail behind it.
 *
 * @returns The beam.
 */
function ScanBeam() {
  return (
    <span className="kh-strip-beam">
      <svg
        className="kh-strip-trail"
        aria-hidden
        viewBox={`0 0 1 ${RADAR_SCOPE.STRIP_HEIGHT}`}
        preserveAspectRatio="none"
      >
        {TRAIL_WIDTHS.map((width) => (
          <rect
            key={width}
            className="kh-radar-trail"
            x={1 - width}
            y="0"
            width={width}
            height={RADAR_SCOPE.STRIP_HEIGHT}
          />
        ))}
      </svg>
    </span>
  );
}

/**
 * Lecture strip with candidate and hit ticks, and a scanning beam while the radar runs.
 *
 * @param props Whether the radar runs, the candidate and hit marks, and the strip's spoken label.
 * @returns The strip.
 */
export function RadarStrip({
  active,
  candidateMarks,
  hitMarks,
  label,
}: {
  active: boolean;
  candidateMarks: number[];
  hitMarks: number[];
  label: string;
}) {
  return (
    <div className="kh-strip" dir="ltr">
      <svg
        className="kh-strip-svg"
        viewBox={`0 0 ${RADAR_SCOPE.VIEW} ${RADAR_SCOPE.STRIP_HEIGHT}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={label}
      >
        <line className="kh-strip-base" x1="0" y1={MID} x2={RADAR_SCOPE.VIEW} y2={MID} />
        {candidateMarks.map((mark, index) =>
          tick(mark, RADAR_SCOPE.CANDIDATE_TICK, "kh-strip-candidate", `c${index}`),
        )}
        {hitMarks.map((mark, index) =>
          tick(mark, RADAR_SCOPE.HIT_TICK, "kh-strip-hit", `h${index}`),
        )}
      </svg>
      {active && (
        <span className="kh-strip-scan" aria-hidden>
          <ScanBeam />
          <ScanBeam />
        </span>
      )}
    </div>
  );
}
