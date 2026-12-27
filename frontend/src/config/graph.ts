/**
 * Constants for drawing graph stimuli in practice and exam questions.
 */

/**
 * Graph stimulus drawing, in the units of a 100 x 100 viewBox (node coordinates from the API
 * are percentages of the same box). Nodes without coordinates sit on a circle, first on top.
 */
export const GRAPH_LAYOUT = {
  VIEW: 100,
  CENTER: 50,
  CIRCLE_RADIUS: 36,
  NODE_RADIUS: 6,
  /** Room between a node at a coordinate of 0 or 100 and the edge of the box. */
  NODE_MARGIN: 2,
  /** The contract's largest coordinate (COORDINATE_MAX): coordinates are percentages. */
  COORDINATE_MAX: 100,
  START_ANGLE: -Math.PI / 2,
  /** How far a weight label sits off its edge, so the line does not cross the text. */
  LABEL_OFFSET: 4,
} as const;

/** The arrowhead of a directed edge: a triangle in its own 10 x 10 box, tip at the line's end. */
export const GRAPH_ARROW = {
  VIEW_BOX: "0 0 10 10",
  PATH: "M 0 0 L 10 5 L 0 10 z",
  TIP_X: 10,
  TIP_Y: 5,
  SIZE: 5,
} as const;
