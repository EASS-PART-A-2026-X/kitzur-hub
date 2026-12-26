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
      <rect x="40" y={top} width="30" height="5" rx="2.5" />
      <rect x="38" y={middle} width="38" height="5" rx="2.5" />
      <rect x="40" y={bottom} width="22" height="5" rx="2.5" />
    </>
  );
}

/**
 * Animated KitzurHub loader in pure SVG and CSS. Motion stops under reduced motion, leaving the
 * middle unit centered with the highlight pill on.
 *
 * @param props The preset size.
 * @returns The loader SVG.
 */
export function BrandLoader({ size = BRAND_LOADER_SIZE.MD }: { size?: BrandLoaderSize }) {
  // A unique id per instance, so several loaders on one screen never share a clip path.
  const clipId = useId();
  return (
    <svg
      className={`kh-loader ${SIZE_CLASS[size]}`}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="58" cy="42" r="29" />
        </clipPath>
      </defs>
      <g className="kh-glass-nod">
        <line
          x1="29"
          y1="71"
          x2="11"
          y2="89"
          stroke="var(--kh-ink)"
          strokeWidth="13.5"
          strokeLinecap="round"
        />
        <line
          x1="36"
          y1="64"
          x2="27"
          y2="73"
          stroke="var(--kh-ink)"
          strokeWidth="8.5"
          strokeLinecap="round"
        />
        <circle cx="58" cy="42" r="34" fill="var(--kh-lens-bg)" />
        <g clipPath={`url(#${clipId})`}>
          {/* Four units 33 apart: scrolling exactly one unit up lands on a pixel-identical frame. */}
          <g className="kh-scroll-track" fill="var(--kh-ink)">
            <TranscriptUnit top="-4.5" middle="6.5" bottom="17.5" />
            <TranscriptUnit top="28.5" middle="39.5" bottom="50.5" />
            <TranscriptUnit top="61.5" middle="72.5" bottom="83.5" />
            <TranscriptUnit top="94.5" middle="105.5" bottom="116.5" />
          </g>
          <rect
            className="kh-pill-overlay"
            x="34"
            y="36.5"
            width="48"
            height="11"
            rx="5.5"
            fill="var(--kh-lens-bg)"
            stroke="var(--kh-accent)"
            strokeWidth="5"
          />
        </g>
        <circle cx="58" cy="42" r="34" stroke="var(--kh-ink)" strokeWidth="8.5" />
      </g>
    </svg>
  );
}
