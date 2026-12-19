/**
 * The animated KitzurHub loader: transcript lines scroll under the lens and the middle one is
 * highlighted, in a seamless loop.
 */
import { useId } from "react";

/** Preset sizes for the animated KitzurHub loader. */
export const BRAND_LOADER_SIZE = { SM: "sm", MD: "md", LG: "lg" } as const;

/** One preset size. */
type BrandLoaderSize = (typeof BRAND_LOADER_SIZE)[keyof typeof BRAND_LOADER_SIZE];

const SIZE_CLASS: Record<BrandLoaderSize, string> = {
  sm: "kh-loader-sm",
  md: "kh-loader-md",
  lg: "kh-loader-lg",
};

/**
 * One three-line unit of transcript, at a vertical offset.
 *
 * @param props The unit's top, middle and bottom line positions.
 * @returns The three line rects.
 */
function TranscriptUnit({ top, middle, bottom }: { top: string; middle: string; bottom: string }) {
  return (
    <>
      <rect x="51" y={top} width="30" height="5" rx="2.5" />
      <rect x="49" y={middle} width="38" height="5" rx="2.5" />
      <rect x="51" y={bottom} width="22" height="5" rx="2.5" />
    </>
  );
}

/**
 * Animated KitzurHub loader in pure SVG and CSS. Motion stops under reduced motion, leaving the
 * middle unit centered with the highlight pill on.
 *
 * @param props The preset size and, when the loader is the only status cue, its spoken label.
 * @returns The loader SVG.
 */
export function BrandLoader({
  size = BRAND_LOADER_SIZE.MD,
  label,
}: {
  size?: BrandLoaderSize;
  label?: string;
}) {
  // A unique id per instance, so several loaders on one screen never share a clip path.
  const clipId = useId();
  const labelled = label !== undefined;
  return (
    <svg
      className={`kh-loader ${SIZE_CLASS[size]}`}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role={labelled ? "status" : undefined}
      aria-label={label}
      aria-hidden={labelled ? undefined : true}
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="68" cy="52" r="28.5" />
        </clipPath>
      </defs>
      <g className="kh-glass-nod">
        <line
          x1="41"
          y1="79"
          x2="18"
          y2="102"
          stroke="var(--kh-ink)"
          strokeWidth="13"
          strokeLinecap="round"
        />
        <line
          x1="47"
          y1="73"
          x2="36"
          y2="84"
          stroke="var(--kh-ink)"
          strokeWidth="8.5"
          strokeLinecap="round"
        />
        <circle cx="68" cy="52" r="34" fill="var(--kh-lens-bg)" />
        <g clipPath={`url(#${clipId})`}>
          {/* Four units 33 apart: scrolling exactly one unit up lands on a pixel-identical frame. */}
          <g className="kh-scroll-track" fill="var(--kh-ink)">
            <TranscriptUnit top="5.5" middle="16.5" bottom="27.5" />
            <TranscriptUnit top="38.5" middle="49.5" bottom="60.5" />
            <TranscriptUnit top="71.5" middle="82.5" bottom="93.5" />
            <TranscriptUnit top="104.5" middle="115.5" bottom="126.5" />
          </g>
          <rect
            className="kh-pill-overlay"
            x="45"
            y="46.5"
            width="46"
            height="11"
            rx="5.5"
            fill="var(--kh-lens-bg)"
            stroke="var(--kh-accent)"
            strokeWidth="4.8"
          />
        </g>
        <circle cx="68" cy="52" r="34" stroke="var(--kh-ink)" strokeWidth="8" />
      </g>
    </svg>
  );
}
