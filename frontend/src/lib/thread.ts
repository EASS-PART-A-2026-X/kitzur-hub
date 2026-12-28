/**
 * Random geometry and timing of the passing background thread.
 */
import {
  COIN_FLIP,
  THREAD_CONTROL_AT,
  THREAD_EDGE_SHARE,
  THREAD_MAX_SWAY,
  THREAD_PAUSE_MS,
} from "../config/thread";

/** The visible part of the content panel, in viewport pixels. */
interface ThreadArea {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** A source of numbers from 0 up to 1, like `Math.random`. */
type Random = () => number;

/**
 * Pick a number inside a range.
 *
 * @param range The lowest and highest value.
 * @param random Source of randomness.
 * @returns The number.
 */
function between(range: { MIN: number; MAX: number }, random: Random): number {
  return range.MIN + (range.MAX - range.MIN) * random();
}

/**
 * How long to wait before the next pass.
 *
 * @param random Source of randomness.
 * @returns The pause in milliseconds.
 */
export function threadPause(random: Random = Math.random): number {
  return between(THREAD_PAUSE_MS, random);
}

/**
 * Draw one S-curve from a random edge of the area to the opposite edge.
 *
 * @param area Where the thread may pass.
 * @param random Source of randomness.
 * @returns The SVG path data.
 */
export function threadPath(area: ThreadArea, random: Random = Math.random): string {
  const sideways = random() < COIN_FLIP;
  const backwards = random() < COIN_FLIP;
  const from = between(THREAD_EDGE_SHARE, random);
  const to = between(THREAD_EDGE_SHARE, random);
  const sway = between({ MIN: -THREAD_MAX_SWAY, MAX: THREAD_MAX_SWAY }, random);

  /** Place a point given its share of the way and its share across it. */
  const point = (along: number, across: number) => {
    const way = backwards ? 1 - along : along;
    const [x, y] = sideways ? [way, across] : [across, way];
    return `${area.left + x * area.width} ${area.top + y * area.height}`;
  };
  /** A control point: on the straight line, pushed to one side of it. */
  const control = (along: number, push: number) => point(along, from + (to - from) * along + push);

  const first = control(THREAD_CONTROL_AT.FIRST, sway);
  const second = control(THREAD_CONTROL_AT.SECOND, -sway);
  return `M ${point(0, from)} C ${first}, ${second}, ${point(1, to)}`;
}
