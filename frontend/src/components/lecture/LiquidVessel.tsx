/**
 * One sculptural liquid-wave progress vessel for a lecture summary chunk or active stage.
 * Uses native SVG geometry transforms (no inline style props) so the wave rises smoothly
 * with real streamed characters and settles full when the backend records completion.
 */
import { IconCheck } from "@tabler/icons-react";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ICON_SIZE, LIQUID_LOADER, LOADER_STATUS, type LoaderStatus } from "../../config/constants";

/** Two-period seamless wave path (width 200, period 100) for infinite horizontal drift. */
const FRONT_WAVE_PATH = "M 0 8 Q 25 1 50 8 T 100 8 T 150 8 T 200 8 L 200 140 L 0 140 Z";
/** Secondary wave path with softer crests for translucent depth behind the front wave. */
const BACK_WAVE_PATH = "M 0 10 Q 25 16 50 10 T 100 10 T 150 10 T 200 10 L 200 140 L 0 140 Z";
/** Time constant of the level glide: long enough to bridge SSE chunk gaps, short enough to track progress. */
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
 * Developer note: the backend sends chars in bursts, so a CSS ease-out transition decelerates to a
 * stop between chunks and lurches on the next one. Re-aiming a continuous rAF glide at each new
 * target keeps the level moving smoothly through those gaps.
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
  /** Short label printed inside the vessel (for example "חלק 2"). */
  label: string;
  /** Visual state of this vessel. */
  status: LoaderStatus;
  /** Measured characters streamed so far for this vessel. */
  chars: number;
  /** Fill ratio in [0, 1], driven by real streamed characters or completion. */
  fillRatio: number;
}

/**
 * Render a rounded vessel whose animated Night Studio gold liquid rises as characters stream in.
 *
 * @param props Label, status, measured char count and fill ratio.
 * @returns The liquid-wave vessel.
 */
export function LiquidVessel({ label, status, chars, fillRatio }: LiquidVesselProps) {
  const { t } = useTranslation();
  const clipId = useId();
  const done = status === LOADER_STATUS.DONE;
  const active = status === LOADER_STATUS.ACTIVE;
  const shownFill = useSmoothedFill(done ? 1 : active ? fillRatio : 0);
  const yOffset = LEVEL_SPAN * (1 - shownFill) - LIQUID_LOADER.WAVE_Y_EXTRA;

  return (
    <div
      className="kh-vessel"
      role="img"
      data-status={status}
      aria-label={`${label} - ${done ? t("lectureAnalysis.loader.chunkDone") : active ? t("lectureAnalysis.loader.charsCount", { count: chars }) : t("lectureAnalysis.loader.chunkWaiting")}`}
    >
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
            <g transform={`translate(0 -${LIQUID_LOADER.WAVE_BACK_OFFSET})`}>
              <path className="kh-liquid-wave-back" d={BACK_WAVE_PATH} />
            </g>
            <path className="kh-liquid-wave-front" d={FRONT_WAVE_PATH} />
          </g>
        </g>
      </svg>

      <div className="kh-vessel-readout">
        {done ? (
          <>
            <span className="kh-vessel-check" aria-hidden>
              <IconCheck size={ICON_SIZE.TEXT} />
            </span>
            <span className="kh-vessel-label">{label}</span>
          </>
        ) : active ? (
          <>
            <span className="kh-vessel-chars kh-figures">{chars.toLocaleString()}</span>
            <span className="kh-vessel-sub">{t("lectureAnalysis.loader.charsShort")}</span>
            <span className="kh-vessel-label">{label}</span>
          </>
        ) : (
          <>
            <span className="kh-vessel-label">{label}</span>
            <span className="kh-vessel-sub">{t("lectureAnalysis.loader.chunkWaiting")}</span>
          </>
        )}
      </div>
    </div>
  );
}
