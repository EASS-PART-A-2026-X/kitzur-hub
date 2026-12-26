/**
 * One stimulus under its title, drawn by the component for its kind.
 */
import { STIMULUS_KIND } from "../../api/generated";
import type { Stimulus } from "../../api/types";
import { dirOf } from "../../lib/text";
import { FormulaText } from "../FormulaText";
import { StimulusGraph } from "./StimulusGraph";
import { StimulusMath } from "./StimulusMath";
import { StimulusString } from "./StimulusString";
import { StimulusTable } from "./StimulusTable";

/**
 * Pick the drawing for a stimulus kind.
 *
 * @param props The stimulus.
 * @returns Its body, or nothing for a kind this build does not know.
 */
function StimulusBody({ stimulus }: { stimulus: Stimulus }) {
  switch (stimulus.kind) {
    case STIMULUS_KIND.TEXT:
      return (
        <p className="kh-pre-wrap" dir={dirOf(stimulus.body)}>
          <FormulaText>{stimulus.body}</FormulaText>
        </p>
      );
    case STIMULUS_KIND.TABLE:
      return <StimulusTable stimulus={stimulus} />;
    case STIMULUS_KIND.GRAPH:
      return <StimulusGraph stimulus={stimulus} />;
    case STIMULUS_KIND.STRING:
      return <StimulusString stimulus={stimulus} />;
    case STIMULUS_KIND.MATH:
      return <StimulusMath stimulus={stimulus} />;
    default:
      return null;
  }
}

/**
 * A titled figure holding one stimulus.
 *
 * @param props The stimulus.
 * @returns The figure.
 */
export function StimulusView({ stimulus }: { stimulus: Stimulus }) {
  return (
    <figure className="kh-stimulus" data-kind={stimulus.kind}>
      <figcaption dir={dirOf(stimulus.title)}>
        <FormulaText>{stimulus.title}</FormulaText>
      </figcaption>
      <StimulusBody stimulus={stimulus} />
    </figure>
  );
}
