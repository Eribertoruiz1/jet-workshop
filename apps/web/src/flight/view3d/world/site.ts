/**
 * The buildings of the test range: a control tower by each runway and two
 * hangars by the apron of the first (brief 009, piece 4). Where they stand
 * and how large they are, as plain data. No GPU.
 *
 * Drawing: the flight model does not know them. They do not slow anything,
 * nothing collides with them, and none stands within 150 m of a runway's
 * axis, so a normal flight cannot go through one.
 *
 * Everything is at full scale. A building is a set of boxes for its shadow
 * and for the tests; what is drawn is in `buildings.ts`.
 */

import type { V3 } from "../pose.ts";
import { APRON, type RunwayBox } from "./layout.ts";

/** No building stands closer than this to the axis of a runway, m (brief 009). */
export const CLEAR_OF_AXIS_M = 150;

/** The control tower: where it stands from its runway's threshold, and its parts. Metres. Drawing. */
export const CONTROL_TOWER = {
  /** Along the runway and to its left, m: beyond the end of the apron, near where a fighter leaves the ground */
  along_m: 700,
  left_m: 168,
  base: { half: 4.6, height: 3.4 },
  shaft: { half: 2.6, height: 12.4 },
  deck: { radius: 5.2, top: 12.75 },
  cab: { radiusLow: 3.7, sill: 13.75, radiusHigh: 4.25, top: 16.1 },
  roof: { radius: 4.9, top: 16.55 },
  mast: { top: 21.5 },
  /** Where a pair of eyes stands: in front of the glass, on the side of the runway */
  eye_m: 15.1,
  eyeOut_m: 4.55,
} as const;

/** A hangar: the middle of its front, the way the front faces (a quarter of a turn), and its size, m. */
export interface HangarSite {
  readonly front: readonly [number, number];
  /** 0 faces the runway (+Z), 1 faces back along the route (-X) */
  readonly facing: 0 | 1;
  readonly width: number;
  readonly depth: number;
  readonly eave: number;
  readonly ridge: number;
  /** A low building along one side, its width, m; on the right of one who looks out of the doors, or on the left */
  readonly annex: { readonly side: 1 | -1; readonly width: number; readonly depth: number; readonly height: number };
}

/** The two hangars of the first runway's apron. */
export const HANGARS: readonly HangarSite[] = [
  { front: [500, APRON.z[0] - 9], facing: 0, width: 52, depth: 42, eave: 9.2, ridge: 13.8, annex: { side: 1, width: 8.5, depth: 27, height: 3.7 } },
  { front: [APRON.x[1] + 16, -262], facing: 1, width: 52, depth: 42, eave: 9.2, ridge: 13.8, annex: { side: -1, width: 8.5, depth: 27, height: 3.7 } },
];

/** A line of poles along the far side of each runway, m: what tells the size of the desert behind an aircraft seen from the tower. Drawing. */
export const POLES = { right_m: 236, from_m: -420, to_m: 3420, every_m: 60, height: 8.4, arm: { at: 7.8, half: 1.15 } } as const;

/** A box in world metres: its middle and its half sizes. */
export interface SolidBox {
  readonly centre: V3;
  readonly half: V3;
}

/** The control tower of a runway, as boxes. */
export function towerBoxes(runway: RunwayBox): SolidBox[] {
  const t = CONTROL_TOWER;
  const x = runway.start_m + t.along_m;
  const z = -t.left_m;
  const box = (half: number, y0: number, y1: number): SolidBox => ({ centre: [x, (y0 + y1) / 2, z], half: [half, (y1 - y0) / 2, half] });
  return [box(t.base.half, 0, t.base.height), box(t.shaft.half, 0, t.shaft.height), box(t.deck.radius * 0.9, t.shaft.height, t.deck.top), box(t.cab.radiusHigh * 0.9, t.deck.top, t.cab.top), box(t.roof.radius * 0.92, t.cab.top, t.roof.top)];
}

/** A point of a hangar's own axes (right of one who looks out, up, out of the doors) in the world, m. */
export function hangarPoint(h: HangarSite, right: number, up: number, out: number): V3 {
  // Facing +Z, the right of one who looks out is -X; facing -X, it is -Z.
  return h.facing === 0 ? [h.front[0] - right, up, h.front[1] + out] : [h.front[0] - out, up, h.front[1] - right];
}

/** A hangar as boxes: the body up to its eaves, two steps inside the curve of its roof, and the annex. */
export function hangarBoxes(h: HangarSite): SolidBox[] {
  const make = (right: number, w: number, y0: number, y1: number, out0: number, out1: number): SolidBox => {
    const c = hangarPoint(h, right, (y0 + y1) / 2, (out0 + out1) / 2);
    const along = Math.abs(out1 - out0) / 2;
    return { centre: c, half: h.facing === 0 ? [w / 2, (y1 - y0) / 2, along] : [along, (y1 - y0) / 2, w / 2] };
  };
  const rise = h.ridge - h.eave;
  const a = h.annex;
  return [
    make(0, h.width, 0, h.eave, -h.depth, 0),
    make(0, h.width * 0.8, h.eave, h.eave + 0.33 * rise, -h.depth, 0),
    make(0, h.width * 0.52, h.eave, h.eave + 0.7 * rise, -h.depth, 0),
    make(a.side * (h.width / 2 + a.width / 2), a.width, 0, a.height, -h.depth, -h.depth + a.depth),
  ];
}

/** What stands by a runway: all of it on the first, only the tower on the others. */
export function siteBoxes(runway: RunwayBox, first: boolean): SolidBox[] {
  return [...towerBoxes(runway), ...(first ? HANGARS.flatMap(hangarBoxes) : [])];
}

/** Boxes one site may hold (the ground shader reads them). */
export const MAX_SITE_BOXES = 14;

/** Where the tower camera stands for a runway, world metres: the cab of its control tower. */
export function towerEye(runway: RunwayBox): V3 {
  return [runway.start_m + CONTROL_TOWER.along_m, CONTROL_TOWER.eye_m, -CONTROL_TOWER.left_m + CONTROL_TOWER.eyeOut_m];
}
