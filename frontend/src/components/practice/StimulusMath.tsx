/**
 * A formula stimulus, typeset by KaTeX from the stored LaTeX (fonts are bundled, no CDN).
 */
import katex from "katex";
import { useEffect, useRef } from "react";
import type { MathStimulus } from "../../api/types";
import { KATEX } from "../../config/constants";

/**
 * Render LaTeX left to right inside the RTL page. A formula KaTeX cannot parse shows its
 * source in the theme's error colour instead of throwing.
 *
 * @param props The math stimulus.
 * @returns The typeset formula.
 */
export function StimulusMath({ stimulus }: { stimulus: MathStimulus }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const errorColor = getComputedStyle(ref.current)
      .getPropertyValue(KATEX.ERROR_COLOR_TOKEN)
      .trim();
    katex.render(stimulus.latex, ref.current, {
      displayMode: stimulus.display ?? true,
      throwOnError: false,
      strict: KATEX.STRICT,
      ...(errorColor ? { errorColor } : {}),
    });
  }, [stimulus.latex, stimulus.display]);
  return <div ref={ref} dir="ltr" className="kh-math" data-latex={stimulus.latex} />;
}
