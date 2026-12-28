/**
 * Geometry for drawing a graph stimulus: where each node sits and where each edge starts, ends
 * and carries its weight. Pure functions, so the drawing is testable without a browser.
 */
import type { GraphNode, GraphStimulus } from "../api/types";
import { GRAPH_LAYOUT } from "../config/graph";

/** Halves a sum into a midpoint. */
const MIDPOINT_DIVISOR = 2;
/** How far given coordinates are pulled in from each side, so a node at 0 or 100 is whole. */
const INSET = GRAPH_LAYOUT.NODE_RADIUS + GRAPH_LAYOUT.NODE_MARGIN;
/** Both perpendicular sides of an edge, preferred side first. */
const LABEL_SIDES = [1, -1] as const;

/** A point in the 100 x 100 drawing box. */
interface Point {
  x: number;
  y: number;
}

/** An edge's drawn line, trimmed to the node circles, and its weight label's place. */
interface EdgeLine {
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

/**
 * Shortest distance from a point to a line segment.
 *
 * @param p Query point.
 * @param a Segment start.
 * @param b Segment end.
 * @returns Euclidean distance in viewBox units.
 */
function pointToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Candidate weight label position at fraction `t` along `a -> b`, offset to `side`.
 *
 * @param a Source position.
 * @param b Target position.
 * @param t Position fraction along the segment.
 * @param side Normal side (+1 or -1).
 * @returns Candidate label point.
 */
function labelAt(a: Point, b: Point, t: number, side: number): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  const ux = dx / length;
  const uy = dy / length;
  return {
    x: a.x + dx * t - uy * GRAPH_LAYOUT.LABEL_OFFSET * side,
    y: a.y + dy * t + ux * GRAPH_LAYOUT.LABEL_OFFSET * side,
  };
}

/**
 * Nearest obstacle distance (other edge segments, node circles, and already placed labels).
 *
 * @param point Candidate label position.
 * @param index Edge index being placed.
 * @param lines All trimmed edge lines.
 * @param nodes All node positions.
 * @param placed Labels already committed.
 * @returns Minimum clearance distance in viewBox units.
 */
function clearance(
  point: Point,
  index: number,
  lines: readonly EdgeLine[],
  nodes: readonly Point[],
  placed: readonly Point[],
): number {
  let min = Number.POSITIVE_INFINITY;
  for (let i = 0; i < lines.length; i += 1) {
    if (i === index) continue;
    min = Math.min(min, pointToSegment(point, lines[i].from, lines[i].to));
  }
  for (const node of nodes) {
    min = Math.min(min, Math.hypot(point.x - node.x, point.y - node.y) - GRAPH_LAYOUT.NODE_RADIUS);
  }
  for (const other of placed) {
    min = Math.min(min, Math.hypot(point.x - other.x, point.y - other.y));
  }
  return min;
}

type GraphEdge = NonNullable<GraphStimulus["edges"]>[number];

/**
 * Compute all edge lines and shift weight labels away from crossing edges and neighboring labels.
 *
 * @param edges Graph edges in render order.
 * @param places Node positions returned by `placeNodes`.
 * @returns Parallel array of lines (null for edges referencing a missing node).
 */
export function layoutEdges(
  edges: readonly GraphEdge[],
  places: Map<string, Point>,
): (EdgeLine | null)[] {
  const raw = edges.map((edge) => {
    const a = places.get(edge.source);
    const b = places.get(edge.target);
    return a && b ? { a, b, line: edgeLine(a, b) } : null;
  });
  const validLines = raw.flatMap((entry) => (entry ? [entry.line] : []));
  const nodes = Array.from(places.values());
  const placed: Point[] = [];
  let validIdx = 0;

  return raw.map((entry, edgeIdx) => {
    if (!entry) return null;
    const currentIdx = validIdx;
    validIdx += 1;
    if (!edges[edgeIdx].weight) return entry.line;

    // Try midpoint first; shift along the edge or flip side when another edge or label crowds it.
    let best = entry.line.label;
    let bestScore = clearance(best, currentIdx, validLines, nodes, placed);
    if (bestScore < GRAPH_LAYOUT.LABEL_CLEARANCE) {
      for (const t of GRAPH_LAYOUT.LABEL_POSITIONS) {
        for (const side of LABEL_SIDES) {
          const candidate = labelAt(entry.a, entry.b, t, side);
          const score = clearance(candidate, currentIdx, validLines, nodes, placed);
          if (score > bestScore) {
            best = candidate;
            bestScore = score;
          }
        }
      }
    }
    placed.push(best);
    return { ...entry.line, label: best };
  });
}
