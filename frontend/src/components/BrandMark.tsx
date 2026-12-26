/**
 * The static KitzurHub mark: a magnifying glass highlighting the middle of three transcript lines.
 */

interface BrandMarkProps {
  /** Optional extra CSS class (e.g. sidebar or phone header sizing). */
  className?: string;
}

/**
 * Decorative KitzurHub mark, colored from the theme tokens.
 *
 * @param props Optional extra CSS class.
 * @returns The mark SVG.
 */
export function BrandMark({ className }: BrandMarkProps) {
  const classes = className ? `kh-brand-mark ${className}` : "kh-brand-mark";
  return (
    <svg
      className={classes}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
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
      <circle
        cx="58"
        cy="42"
        r="34"
        fill="var(--kh-lens-bg)"
        stroke="var(--kh-ink)"
        strokeWidth="8.5"
      />
      <rect x="39" y="27" width="32" height="5.8" rx="2.9" fill="var(--kh-ink)" />
      <rect
        x="34"
        y="37"
        width="48"
        height="10"
        rx="5"
        fill="none"
        stroke="var(--kh-accent)"
        strokeWidth="5"
      />
      <rect x="39" y="53" width="22" height="5.8" rx="2.9" fill="var(--kh-ink)" />
    </svg>
  );
}
