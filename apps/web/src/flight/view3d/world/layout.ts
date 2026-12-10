/**
 * Where things are on the test range. Pure data, no GPU.
 *
 * The runways come from the scenario the model flies in (`SCENARIO`): the
 * scene never writes their position or length (brief 008). Everything else
 * here is drawing: the range is invented, and the model only knows flat
 * ground at height zero with runways on the route's axis.
 */

import type { Scenario } from "@jet-workshop/physics/flight";

/** Runway width, m. Drawing: the model's runways have no width. Close to the 150 ft of the runway the markings below are sized for. */
export const RUNWAY_WIDTH_M = 45;

/** Pavement drawn beyond each end of a runway, m. Drawing: it is not runway, and the model does not know it. */
export const PAVED_END_M = 120;

/** A paved rectangle on the ground, world metres: [from, to] along the route and to its right. */
export interface PavedBox {
  readonly x: readonly [number, number];
  readonly z: readonly [number, number];
}

/**
 * The apron by the first runway, to its left (the side the sun lights), and
 * the two taxiways that join it to the runway (they start well inside it). Drawing: the model does not
 * know them, and an aircraft that comes down on them has not landed.
 */
export const APRON: PavedBox = { x: [180, 640], z: [-330, -95] };
export const TAXIWAYS: readonly PavedBox[] = [
  { x: [215, 238], z: [-130, -RUNWAY_WIDTH_M / 2] },
  { x: [582, 605], z: [-130, -RUNWAY_WIDTH_M / 2] },
];

/** Concrete in front of the hangars and about the control tower, joined to the apron. Drawing. */
export const PADS: readonly PavedBox[] = [
  { x: [472, 528], z: [-341, -328] },
  { x: [638, 658], z: [-290, -234] },
  { x: [688, 712], z: [-182, -156] },
  { x: [632, 692], z: [-173, -166] },
];

/** Where aircraft are parked on the apron, m along the route; the middle one is the aircraft's in the hangar page. All on one line. */
export const STANDS = { x: [320, 410, 500], z: -190 } as const;
/** The painted line along the apron that the taxiways join, m to the right of the axis, and where an aircraft waits before the runway. */
export const TAXI_LINE_Z = -150;
export const HOLD_Z = -62;

/** Half the width of the flat valley floor, m, measured from the route's axis. The ranges start beyond it. */
export const VALLEY_HALF_WIDTH_M = 16384;

/**
 * Heading of the route, degrees from north. Invented, like the range: it only
 * names the runways. With the sun behind and to the left of the route in the
 * morning, the route runs west-south-west.
 */
export const ROUTE_HEADING_DEG = 250;

/**
 * Runway markings, in metres. Dimensions as stated (in metres) by FAA
 * Advisory Circular 150/5340-1M, "Standards for Airport Markings", Change 1
 * (23 December 2020), chapter 2 and figure A-1, for a precision runway
 * 150 ft wide; a work of the US government. `report text`, read on
 * 28 November 2026:
 * - centre line (par. 2.4): stripes 120 ft (36.5 m), gaps 80 ft (24.3 m), 36 in (0.9 m) wide;
 * - threshold (par. 2.5, table 2-2): starts 20 ft (6 m) in; twelve stripes 150 ft (45.7 m) long and
 *   5.75 ft (1.75 m) wide, 5.75 ft apart, the middle pair 11.5 ft (3.5 m) apart;
 * - designation (par. 2.3, figure A-6): numerals 60 ft (18.3 m) high, 20 ft (6.1 m) wide, with strokes 5 ft
 *   (1.5 m) wide where they run along the runway and 10 ft where they run across it, 15 ft (4.5 m) between numerals;
 * - aiming point (par. 2.6): two blocks 150 ft (45.7 m) by 30 ft (9.1 m), from 1020 ft (311 m), 72 ft (21.9 m) apart;
 * - touchdown zone (par. 2.7): bars 75 ft (22.9 m) by 6 ft (1.8 m), 5 ft (1.5 m) apart, in groups every 500 ft (152 m),
 *   the innermost 72 ft apart;
 * - side stripes (par. 2.8): 36 in (0.9 m), their outer edge on the pavement's edge.
 * Not confirmed in the circular's text, so drawing: the 40 ft (12 m) between the threshold stripes, the numerals
 * and the first centre-line stripe (read off figure A-1), the number of bars in each touchdown group (3, 2, 2, 1, 1,
 * the usual pattern), and the shapes of the numerals, which are simple strokes and not the forms of figure A-6.
 * The runway here is 45 m wide, 0.7 m less than 150 ft.
 */
export const MARKINGS = {
  centreStripe_m: 36.5,
  centreGap_m: 24.3,
  centreWidth_m: 0.9,
  thresholdStart_m: 6,
  thresholdLength_m: 45.7,
  thresholdStripe_m: 1.75,
  thresholdPitch_m: 3.5,
  thresholdCentreGap_m: 3.5,
  thresholdStripesPerSide: 6,
  numeralHeight_m: 18.3,
  numeralWidth_m: 6.1,
  numeralStroke_m: 1.5,
  numeralSpacing_m: 4.5,
  numeralGap_m: 12,
  aimStart_m: 311,
  aimLength_m: 45.7,
  aimWidth_m: 9.1,
  aimInner_m: 21.9,
  touchdownPitch_m: 152,
  touchdownLength_m: 22.9,
  touchdownBar_m: 1.8,
  touchdownGap_m: 1.5,
  edgeStripe_m: 0.9,
} as const;

export interface RunwayBox {
  /** Threshold, m along the route */
  readonly start_m: number;
  /** Far end, m along the route */
  readonly end_m: number;
  readonly length_m: number;
  readonly halfWidth_m: number;
  /** The number painted at the threshold: the route's heading in tens of degrees. The far end carries the reciprocal. */
  readonly designation: number;
}

/** The runways of the scene: the scenario's, each with the drawn width. */
export function runwayBoxes(scenario: Scenario): RunwayBox[] {
  return scenario.runways.map((r) => ({ start_m: r.start_m, end_m: r.start_m + r.length_m, length_m: r.length_m, halfWidth_m: RUNWAY_WIDTH_M / 2, designation: Math.round(ROUTE_HEADING_DEG / 10) }));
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
