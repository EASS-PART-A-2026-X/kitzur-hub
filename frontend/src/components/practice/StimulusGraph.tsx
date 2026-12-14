/**
 * A graph stimulus drawn as SVG: nodes as circles, edges as straight lines with arrowheads when
 * directed, and each weight (including a variable such as X) beside its edge's middle.
 */
import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { GraphStimulus } from "../../api/types";
import { GRAPH_ARROW, GRAPH_LAYOUT } from "../../config/constants";
import { edgeLine, placeNodes } from "../../lib/graphLayout";
import { byPosition } from "../../lib/keys";

/**
 * Draw the graph left to right in a square box; colours come from Night Studio tokens in CSS.
 *
 * @param props The graph stimulus.
 * @returns The drawing.
 */
export function StimulusGraph({ stimulus }: { stimulus: GraphStimulus }) {
  const { t } = useTranslation();
  const arrow = useId();
  const places = placeNodes(stimulus.nodes);
  const box = `0 0 ${GRAPH_LAYOUT.VIEW} ${GRAPH_LAYOUT.VIEW}`;
  return (
    <div dir="ltr">
      <svg
        className="kh-graph"
        viewBox={box}
        role="img"
        aria-label={t("practice.graphLabel", {
          title: stimulus.title,
          nodes: stimulus.nodes.length,
          edges: stimulus.edges?.length ?? 0,
        })}
      >
        {stimulus.directed && (
          <defs>
            <marker
              id={arrow}
              className="kh-graph-arrow"
              viewBox={GRAPH_ARROW.VIEW_BOX}
              refX={GRAPH_ARROW.TIP_X}
              refY={GRAPH_ARROW.TIP_Y}
              markerWidth={GRAPH_ARROW.SIZE}
              markerHeight={GRAPH_ARROW.SIZE}
              orient="auto-start-reverse"
            >
              <path d={GRAPH_ARROW.PATH} />
            </marker>
          </defs>
        )}
        {byPosition(stimulus.edges ?? []).map(({ key, value: edge }) => {
          const from = places.get(edge.source);
          const to = places.get(edge.target);
          if (!from || !to) return null;
          const line = edgeLine(from, to);
          return (
            <g key={key} data-edge={`${edge.source}-${edge.target}`}>
              <line
                className="kh-graph-edge"
                x1={line.from.x}
                y1={line.from.y}
                x2={line.to.x}
                y2={line.to.y}
                markerEnd={stimulus.directed ? `url(#${arrow})` : undefined}
              />
              {edge.weight && (
                <text className="kh-graph-weight" x={line.label.x} y={line.label.y}>
                  {edge.weight}
                </text>
              )}
            </g>
          );
        })}
        {stimulus.nodes.map((node) => {
          const at = places.get(node.id);
          if (!at) return null;
          return (
            <g key={node.id} className="kh-graph-node">
              <circle cx={at.x} cy={at.y} r={GRAPH_LAYOUT.NODE_RADIUS} />
              <text x={at.x} y={at.y}>
                {node.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
