/**
 * Text whose formulas read left to right, also inside a Hebrew sentence.
 */
import { splitFormulas } from "../lib/formula";
import { hasHebrew } from "../lib/text";

/**
 * Render text with every formula in its own left-to-right box. Text without Hebrew is already
 * shown left to right as a whole, so it is left as it is.
 *
 * @param props The text.
 * @returns The text, to put inside an element that sets its direction.
 */
export function FormulaText({ children }: { children: string }) {
  if (!hasHebrew(children)) return children;
  return splitFormulas(children).map((piece) =>
    piece.formula ? (
      <bdi key={piece.start} dir="ltr" className="kh-formula">
        {piece.text}
      </bdi>
    ) : (
      piece.text
    ),
  );
}
