/**
 * The static KitzurHub mark: a magnifying glass over three transcript lines.
 */

/**
 * Decorative KitzurHub mark, colored from the theme tokens.
 *
 * @returns The mark SVG.
 */
export function BrandMark() {
  return (
    <svg
      className="kh-brand-mark"
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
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
      <circle
        cx="68"
        cy="52"
        r="34"
        fill="var(--kh-lens-bg)"
        stroke="var(--kh-ink)"
        strokeWidth="8"
      />
      <rect x="49" y="37" width="32" height="5.5" rx="2.75" fill="var(--kh-ink)" />
      <rect
        x="44"
        y="47.5"
        width="48"
        height="10"
        rx="5"
        fill="none"
        stroke="var(--kh-accent)"
        strokeWidth="4.8"
      />
      <rect x="49" y="63" width="22" height="5.5" rx="2.75" fill="var(--kh-ink)" />
    </svg>
  );
}
