/**
 * Where things are on the test range. Pure data, no GPU.
 *
 * The runways come from the scenario the model flies in (`SCENARIO`): the
 * scene never writes their position or length (brief 008). Everything else
 * here is drawing: the range is invented, and the model only knows flat
 * ground at height zero with runways on the route's axis.
 */

import type { Scenario } from "@jet-workshop/physics/flight";

/** Runway width, m. Drawing: the model's runways have no width. 45 m is the width of a runway for large aircraft (ICAO code letter E). */
export const RUNWAY_WIDTH_M = 45;

/** Half the width of the flat valley floor, m, measured from the route's axis. The ranges start beyond it. */
export const VALLEY_HALF_WIDTH_M = 16384;

export interface RunwayBox {
  /** Threshold, m along the route */
  readonly start_m: number;
  /** Far end, m along the route */
  readonly end_m: number;
  readonly length_m: number;
  readonly halfWidth_m: number;
}

/** The runways of the scene: the scenario's, each with the drawn width. */
export function runwayBoxes(scenario: Scenario): RunwayBox[] {
  return scenario.runways.map((r) => ({ start_m: r.start_m, end_m: r.start_m + r.length_m, length_m: r.length_m, halfWidth_m: RUNWAY_WIDTH_M / 2 }));
}

/** The runway nearest to a position along the route (the tower camera stands by it). */
export function nearestRunway(boxes: readonly RunwayBox[], x_m: number): RunwayBox {
  if (!boxes.length) throw new RangeError("the scene needs a runway");
  let best = boxes[0]!;
  let bestD = Number.POSITIVE_INFINITY;
  for (const b of boxes) {
    const d = x_m < b.start_m ? b.start_m - x_m : x_m > b.end_m ? x_m - b.end_m : 0;
    if (d < bestD) {
      best = b;
      bestD = d;
    }
  }
  return best;
}
