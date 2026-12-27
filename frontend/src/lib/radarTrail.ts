/**
 * The fading trail behind the radar's arm, shared by the round scope and the lecture strip.
 */
import { RADAR_SCOPE } from "../config/constants";

/**
 * Width of each flat trail slice, narrowest first, as a fraction of a turn or of the strip.
 *
 * Developer note: the design allows flat fills only, so the fade is made of overlapping slices
 * that all end at the arm.
 */
export const TRAIL_WIDTHS: readonly number[] = Array.from(
  { length: RADAR_SCOPE.TRAIL_STEPS },
  (_, step) => ((step + 1) / RADAR_SCOPE.TRAIL_STEPS) * RADAR_SCOPE.TRAIL_SPAN,
);
