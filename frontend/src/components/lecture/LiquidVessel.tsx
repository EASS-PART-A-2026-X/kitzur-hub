/**
 * One liquid-wave vessel for a lecture summary chunk. A chunk being written holds its level while
 * the surface rolls; the liquid rises to the top when the backend records the chunk as done.
 * Uses native SVG geometry transforms (no inline style props).
 *
 * Developer note: the roll sits on its own group because a CSS transform on `.kh-liquid-level`
 * would replace that group's measured `transform` attribute.
 */
import { IconCheck } from "@tabler/icons-react";
import { useEffect, useId, useRef, useState } from "react";
import { ICON_SIZE, LIQUID_LOADER, LOADER_STATUS, type LoaderStatus } from "../../config/constants";

/** Two-period seamless wave path (width 200, period 100) for infinite horizontal drift. */
const FRONT_WAVE_PATH = "M 0 8 Q 25 1 50 8 T 100 8 T 150 8 T 200 8 L 200 140 L 0 140 Z";
/** Secondary wave path with softer crests for translucent depth behind the front wave. */
const BACK_WAVE_PATH = "M 0 10 Q 25 16 50 10 T 100 10 T 150 10 T 200 10 L 200 140 L 0 140 Z";
/** Time constant of the level glide from the running level to full. */
const LEVEL_SMOOTHING_MS = 260;
/** Fill gap below which the level snaps to its target, so the rAF loop stops instead of crawling forever. */
const LEVEL_SNAP_EPSILON = 0.0005;
/** Media query for users who asked the system to minimize motion. */
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
/** Wave travel span: from fully hidden below the vessel to fully covering it, with crest margin on both ends. */
const LEVEL_SPAN = LIQUID_LOADER.VIEW + 2 * LIQUID_LOADER.WAVE_Y_EXTRA;

/**
 * Report whether the level should jump to its target instead of animating.
 *
 * @returns True when rAF is unavailable or the user prefers reduced motion.
 */
function shouldSnapLevel(): boolean {
  if (typeof requestAnimationFrame === "undefined") return true;
  return typeof window.matchMedia === "function" && window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

/**
 * Glide a displayed fill ratio toward its target with frame-rate independent exponential smoothing.
 *
 * Developer note: an SVG `transform` attribute cannot be animated by a CSS transition, so the
 * level glides in an rAF loop that stops once it reaches its target.
 *
 * @param target Fill ratio in [0, 1] the level should settle at.
 * @returns The fill ratio to render this frame.
 */
function useSmoothedFill(target: number): number {
  const [shown, setShown] = useState(target);
  const shownRef = useRef(target);

  useEffect(() => {
    /** Store and publish the rendered fill ratio. */
    const show = (value: number) => {
      shownRef.current = value;
      setShown(value);
    };
    if (shouldSnapLevel() || Math.abs(target - shownRef.current) < LEVEL_SNAP_EPSILON) {
      show(target);
      return;
    }
    let frame = 0;
    let last = performance.now();
    /** Advance the level one animation frame toward the target. */
    const step = (now: number) => {
      const keep = Math.exp(-(now - last) / LEVEL_SMOOTHING_MS);
      last = now;
      const next = target + (shownRef.current - target) * keep;
      if (Math.abs(target - next) < LEVEL_SNAP_EPSILON) {
        show(target);
        return;
      }
      show(next);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target]);

  return shown;
}

interface LiquidVesselProps {
  /** Short label printed inside the vessel: where the chunk starts, such as "15:20". */
  label: string;
  /** Spoken label with the vessel's state. */
  ariaLabel: string;
  /** Visual state of this vessel. */
  status: LoaderStatus;
}

/**
 * Render a rounded vessel whose gold liquid holds a level while its chunk is written.
 *
 * @param props Label, spoken label and status.
 * @returns The liquid-wave vessel.
 */
export function LiquidVessel({ label, ariaLabel, status }: LiquidVesselProps) {
  const clipId = useId();
  const done = status === LOADER_STATUS.DONE;
  const active = status === LOADER_STATUS.ACTIVE;
  const shownFill = useSmoothedFill(done ? 1 : active ? LIQUID_LOADER.ACTIVE_FILL : 0);
  const yOffset = LEVEL_SPAN * (1 - shownFill) - LIQUID_LOADER.WAVE_Y_EXTRA;

  return (
    <div className="kh-vessel" role="img" data-status={status} aria-label={ariaLabel}>
      <svg
        className="kh-vessel-svg"
        viewBox={`0 0 ${LIQUID_LOADER.VIEW} ${LIQUID_LOADER.VIEW}`}
        aria-hidden
      >
        <defs>
          <clipPath id={clipId}>
            <rect
              x="0"
              y="0"
              width={LIQUID_LOADER.VIEW}
              height={LIQUID_LOADER.VIEW}
              rx={LIQUID_LOADER.CORNER_RADIUS}
              ry={LIQUID_LOADER.CORNER_RADIUS}
            />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          <g className="kh-liquid-level" transform={`translate(0 ${yOffset})`}>
            <g className="kh-liquid-roll">
              <g transform={`translate(0 -${LIQUID_LOADER.WAVE_BACK_OFFSET})`}>
                <path className="kh-liquid-wave-back" d={BACK_WAVE_PATH} />
              </g>
              <path className="kh-liquid-wave-front" d={FRONT_WAVE_PATH} />
            </g>
          </g>
        </g>
      </svg>
      {done && (
        <span className="kh-vessel-check" aria-hidden>
          <IconCheck size={ICON_SIZE.MENU} />
        </span>
      )}
      <span className="kh-vessel-label kh-figures" dir="ltr">
        {label}
      </span>
    </div>
  );
}
