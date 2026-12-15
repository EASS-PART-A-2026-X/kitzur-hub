/**
 * Geometry for drawing a graph stimulus: where each node sits and where each edge starts, ends
 * and carries its weight. Pure functions, so the drawing is testable without a browser.
 */
import type { GraphNode } from "../api/types";
import { GRAPH_LAYOUT } from "../config/constants";

/** Halves a sum into a midpoint. */
const MIDPOINT_DIVISOR = 2;
/** How far given coordinates are pulled in from each side, so a node at 0 or 100 is whole. */
const INSET = GRAPH_LAYOUT.NODE_RADIUS + GRAPH_LAYOUT.NODE_MARGIN;

/** A point in the 100 x 100 drawing box. */
export interface Point {
  x: number;
  y: number;
}

/** An edge's drawn line, trimmed to the node circles, and its weight label's place. */
export interface EdgeLine {
  from: Point;
  to: Point;
  label: Point;
}

/**
 * Map a stored coordinate (0 to 100) into the box, inside the inset on both sides.
 *
 * @param value A coordinate from the contract.
 * @returns The drawn coordinate.
 */
function inset(value: number): number {
  const span = GRAPH_LAYOUT.VIEW - 2 * INSET;
  return INSET + (value / GRAPH_LAYOUT.COORDINATE_MAX) * span;
}

/**
 * Place every node: its own coordinates (inset so no circle is clipped) when it has both,
 * otherwise evenly on a circle.
 *
 * @param nodes The graph's nodes, in order.
 * @returns Position by node id.
 */
export function placeNodes(nodes: GraphNode[]): Map<string, Point> {
  const step = (2 * Math.PI) / Math.max(nodes.length, 1);
  return new Map(
    nodes.map((node, index) => {
      if (node.x != null && node.y != null) {
        return [node.id, { x: inset(node.x), y: inset(node.y) }];
      }
      const angle = GRAPH_LAYOUT.START_ANGLE + index * step;
      return [
        node.id,
        {
          x: GRAPH_LAYOUT.CENTER + GRAPH_LAYOUT.CIRCLE_RADIUS * Math.cos(angle),
          y: GRAPH_LAYOUT.CENTER + GRAPH_LAYOUT.CIRCLE_RADIUS * Math.sin(angle),
        },
      ];
    }),
  );
}

/**
 * Trim a line to the node circles so an arrowhead ends at the border, and place the weight
 * label beside the middle of the line.
 *
 * @param a Source position.
 * @param b Target position.
 * @returns The trimmed line and the label position.
 */
export function edgeLine(a: Point, b: Point): EdgeLine {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  const ux = dx / length;
  const uy = dy / length;
  const r = GRAPH_LAYOUT.NODE_RADIUS;
  return {
    from: { x: a.x + ux * r, y: a.y + uy * r },
    to: { x: b.x - ux * r, y: b.y - uy * r },
    // The normal (-uy, ux) moves the label off the line by a fixed distance.
    label: {
      x: (a.x + b.x) / MIDPOINT_DIVISOR - uy * GRAPH_LAYOUT.LABEL_OFFSET,
      y: (a.y + b.y) / MIDPOINT_DIVISOR + ux * GRAPH_LAYOUT.LABEL_OFFSET,
    },
  };
}
