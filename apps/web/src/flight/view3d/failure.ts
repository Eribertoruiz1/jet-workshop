/**
 * The held picture after a failure (brief 009, piece 3): what it shows and
 * how it moves, as pure functions of the last state of the model and of the
 * time since it stopped. The same failure always gives the same picture.
 *
 * All of it is drawing. The flight model stops at the instant of the failure
 * and knows nothing of what comes after: no function here feeds it, and none
 * works out how an aircraft breaks. Two figures of the last state drive the
 * picture, and nothing else does:
 *
 * | What is drawn                       | What drives it                               |
 * | How far the pieces spread           | the speed and the path angle at the impact   |
 * | Fire, and how much smoke            | the fuel that was left                       |
 * | Which way a wing folds              | the sign of the load factor that broke it    |
 * | How far a hard landing slides       | the speed at the touchdown                   |
 *
 * The pieces slide to rest and stay there. They do not bounce, and nothing
 * flies apart faster than the aircraft was going.
 */

import type { Aircraft, FlightState } from "@jet-workshop/physics/flight";
import { CUTS, PIECE_IDS, reachBelow, tailRest, wreckPieces, type Piece, type PieceId } from "./aircraft/wreck.ts";
import { aircraftLayout, type AircraftLayout } from "./aircraft/parts.ts";
import type { CameraPose } from "./camera.ts";
import { poseOf, type Pose3, type Quat, type V3 } from "./pose.ts";
import { IDENTITY, attitude, multiply, rotate, slerp } from "./quat.ts";

const DEG = Math.PI / 180;

export type FailureKind = "ground-crash" | "wing-break" | "hard-landing";

/** What the held picture shows for a failure, or null where the aircraft is left whole (it ran out of runway or of fuel, or the engine failed). */
export function failureKind(s: FlightState): FailureKind | null {
  switch (s.outcome?.kind) {
    case "crash":
      return "ground-crash";
    case "stall":
      // The model ends a stall where it meets the ground.
      return "ground-crash";
    case "hard-landing":
      return "hard-landing";
    case "wing-break":
      return "wing-break";
    default:
      return null;
  }
}

/** The held picture lasts this long before the report, s. Any key ends it, once the first moment has passed. */
export const HOLD_S: Record<FailureKind | "other" | "landed", number> = { "ground-crash": 4, "wing-break": 4, "hard-landing": 3.6, other: 2, landed: 1.2 };
/** A key pressed this soon after the failure is the pilot's, not the player's: it does not end the picture, s. */
export const HOLD_GRACE_S = 0.5;

export function holdSeconds(s: FlightState): number {
  if (!s.outcome) return 0;
  if (s.outcome.kind === "landed") return HOLD_S.landed;
  return HOLD_S[failureKind(s) ?? "other"];
}

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Slowing down evenly to a stop: the share of the way done at a share of the time. */
const slide = (k: number): number => 1 - (1 - clamp01(k)) ** 2;
const fract = (x: number): number => x - Math.floor(x);
/** A fixed number in 0..1 for a whole number: nothing here is left to chance. */
const fixed = (n: number): number => fract(Math.sin(n * 12.9898 + 4.1414) * 43758.5453);

/**
 * How far ahead of the impact the farthest piece comes to rest, m: more the
 * faster the aircraft was going, less the more steeply it came down. Declared,
 * to be seen whole from one camera; a real wreck spreads much farther.
 */
export function wreckReach(speed_m_s: number, pathAngle: number, length_m: number): number {
  return length_m * (0.8 + 0.0135 * Math.max(0, speed_m_s)) * (0.4 + 0.6 * Math.abs(Math.cos(pathAngle)));
}

/** How much fire there is, 0 to 1: none without fuel, more with more of it. */
export function fireStrength(fuel_kg: number): number {
  if (!(fuel_kg > 0)) return 0;
  return 0.35 + 0.65 * (fuel_kg / (fuel_kg + 400));
}

/** How thick the smoke is, 0 to 1. Without fuel there is little: what the torn skin and the hot engine give off. */
export function smokeStrength(fuel_kg: number): number {
  return 0.3 + 0.7 * fireStrength(fuel_kg);
}

/** How far a hard landing slides on its belly before it stops, m. Declared. */
export function bellySlide(speed_m_s: number, length_m: number): number {
  return length_m * (0.4 + 0.016 * Math.max(0, speed_m_s));
}

/** A soft round body of dust, of grit off a runway, of smoke or of flame. */
export interface Billow {
  readonly kind: "dust" | "grit" | "smoke" | "fire";
  /** World position of its middle, m */
  readonly position: V3;
  readonly radius_m: number;
  /** 0 to 1 */
  readonly opacity: number;
  /** Its age over its life, 0 to 1 */
  readonly age: number;
  /** 0 to 1, fixed for the billow: its own shape */
  readonly seed: number;
}

/** A torn strip of ground or runway, world metres: [along the route, to its right]. */
export interface Scar {
  readonly from: readonly [number, number];
  readonly to: readonly [number, number];
  readonly halfWidth_m: number;
  /** Burnt ground about a point, and its radius; zero without fire */
  readonly burnt: readonly [number, number, number];
}

export interface PiecePose {
  readonly id: PieceId;
  readonly position: V3;
  readonly quaternion: Quat;
}

/** A scrap of skin: a small plate, with its size, m. */
export interface Scrap {
  readonly position: V3;
  readonly quaternion: Quat;
  readonly size: V3;
}

/** One instant of the held picture. */
export interface FailureFrame {
  readonly kind: FailureKind;
  readonly pieces: readonly PiecePose[];
  /** Scraps of skin along the mark */
  readonly scraps: readonly Scrap[];
  /** The hull where the flight's own aircraft is still drawn, without the parts that came off; null when it is all in pieces */
  readonly hull: { readonly position: V3; readonly quaternion: Quat; readonly wing: boolean } | null;
  readonly billows: readonly Billow[];
  readonly scar: Scar | null;
  /** Sphere that holds what casts a shadow, m */
  readonly centre: V3;
  readonly radius_m: number;
}

/** Where each piece of a ground crash comes to rest. Fractions of the reach along the flight; body lengths to its right; degrees; s. Drawing. */
const REST: Record<"nose" | "centre" | "tail" | "wingRight" | "wingLeft" | "legRight" | "legLeft" | "legNose", { share: number; right_L: number; yaw: number; pitch: number; roll: number; time_s: number }> = {
  tail: { share: 0.2, right_L: 0.12, yaw: 28, pitch: 4, roll: Number.NaN, time_s: 1.1 },
  centre: { share: 0.56, right_L: -0.06, yaw: -22, pitch: 2, roll: 11, time_s: 1.35 },
  nose: { share: 1, right_L: 0.3, yaw: 74, pitch: -5, roll: 62, time_s: 1.6 },
  wingLeft: { share: 0.4, right_L: -0.62, yaw: -58, pitch: 1.5, roll: 4, time_s: 0.95 },
  wingRight: { share: 0.8, right_L: 0.62, yaw: 64, pitch: -3, roll: -21, time_s: 1.15 },
  legRight: { share: 0.16, right_L: -0.42, yaw: 35, pitch: 0, roll: 88, time_s: 1 },
  legLeft: { share: 0.72, right_L: -0.5, yaw: -80, pitch: 0, roll: -86, time_s: 1.25 },
  legNose: { share: 0.9, right_L: -0.2, yaw: 130, pitch: 0, roll: 84, time_s: 1.5 },
};
/** A piece sinks this far into the ground where it stops, in body diameters. */
const BURIED_D = 0.07;

/** Everything about a failure that does not change while it is shown. */
export interface Failure {
  readonly kind: FailureKind;
  readonly state: FlightState;
  readonly layout: AircraftLayout;
  readonly pieces: ReadonlyMap<PieceId, Piece>;
  readonly rest: ReadonlyMap<PieceId, { readonly position: V3; readonly quaternion: Quat; readonly time_s: number; readonly start: V3 }>;
  readonly reach_m: number;
  /** +1 if the flight was going along the route, -1 if it was going back */
  readonly sense: 1 | -1;
  readonly centre: V3;
  readonly radius_m: number;
}

let lastCut: { readonly shape: string; readonly pieces: Map<PieceId, Piece> } | null = null;
/** The pieces of an aircraft, cut once for its shape: a change of engine or of fuel cuts nothing again. */
export function piecesOf(ac: Aircraft): Map<PieceId, Piece> {
  const shape = [ac.wingId, ac.wingArea_m2, ac.bodyLength_m, ac.span_m, ac.apexStation_m].join(" ");
  if (lastCut?.shape !== shape) lastCut = { shape, pieces: new Map(wreckPieces(ac).map((p) => [p.id, p])) };
  return lastCut.pieces;
}

/** The failure a flight ended in, ready to be shown; null if there is nothing to break. */
export function failureOf(s: FlightState, ac: Aircraft): Failure | null {
  const kind = failureKind(s);
  if (!kind) return null;
  const layout = aircraftLayout(ac);
  const L = layout.length_m;
  const D = layout.diameter_m;
  const pose = poseOf(s);
  const speed = Math.hypot(s.vx, s.vz);
  const sense = s.vx < 0 ? -1 : 1;
  const reach = kind === "ground-crash" ? wreckReach(speed, Math.atan2(s.vz, Math.abs(s.vx)), L) : kind === "hard-landing" ? bellySlide(speed, L) : 0;
  const rest = new Map<PieceId, { position: V3; quaternion: Quat; time_s: number; start: V3 }>();
  const pieces = piecesOf(ac);
  const startOf = (p: Piece): V3 => {
    const r = rotate(pose.quaternion, p.centre);
    return [pose.position[0] + r[0], pose.position[1] + r[1], pose.position[2] + r[2]];
  };
  const lay = (id: PieceId, along: number, right: number, q: Quat, time_s: number): void => {
    const p = pieces.get(id)!;
    const position: V3 = [pose.position[0] + sense * along, reachBelow(p, q) - BURIED_D * D, pose.position[2] + right];
    const start = startOf(p);
    rest.set(id, { position, quaternion: q, time_s: noFaster(time_s, Math.hypot(position[0] - start[0], position[2] - start[2]), speed), start });
  };
  if (kind === "ground-crash") {
    for (const id of PIECE_IDS) {
      if (id === "stubs") continue;
      const r = REST[id];
      const roll = id === "tail" ? tailRest() : r.roll * DEG;
      lay(id, r.share * reach, r.right_L * L, attitude(r.yaw * DEG, r.pitch * DEG, roll), r.time_s);
    }
  } else if (kind === "hard-landing") {
    // The legs tore off where the wheels struck, and lie along the mark: one of them beside the aircraft, on the camera's side.
    lay("legRight", 0.34 * reach, 0.34 * L, attitude(40 * DEG, 0, 88 * DEG), 0.7);
    lay("legLeft", 0.9 * reach, -0.46 * L, attitude(-65 * DEG, 0, -86 * DEG), 1.25);
    lay("legNose", 0.6 * reach, 0.12 * L, attitude(20 * DEG, 0, 85 * DEG), 0.95);
  }
  // What the camera has to hold: the impact, and everything at rest.
  let centre: V3;
  let radius: number;
  if (kind === "ground-crash") {
    const xs = [pose.position[0], ...[...rest.values()].map((r) => r.position[0])];
    const zs = [...rest.values()].map((r) => r.position[2]);
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    centre = [(x0 + x1) / 2, 0.12 * L, (z0 + z1) / 2];
    radius = Math.hypot(x1 - x0, z1 - z0) / 2 + 0.28 * L;
  } else if (kind === "hard-landing") {
    centre = [pose.position[0] + sense * 0.72 * reach, 0.12 * L, pose.position[2]];
    radius = 0.4 * reach + layout.radius_m;
  } else {
    centre = [pose.position[0], pose.position[1] + layout.axisHeight_m, pose.position[2]];
    radius = 1.6 * layout.radius_m;
  }
  return { kind, state: s, layout, pieces, rest, reach_m: reach, sense, centre, radius_m: radius };
}

/** The camera lets go of the aircraft and stands still, at three quarters, far enough to see it all. Drawing. */
export const FAILURE_CAMERA = {
  /** Direction from what failed to the camera, degrees from the route's direction towards its right: ahead and to the left, the side the sun lights */
  azimuthDeg: -62,
  elevationDeg: { "ground-crash": 11, "hard-landing": 9, "wing-break": 24 },
  /** Distance, in radii of what has to be seen */
  distance: { "ground-crash": 1.9, "hard-landing": 2.1, "wing-break": 2.3 },
  fovDeg: 40,
  /** The camera looks this far above the middle of it, in radii: the smoke rises */
  above: { "ground-crash": 0.3, "hard-landing": 0.12, "wing-break": 0 },
  floor_m: 1.7,
} as const;

export function failureCamera(f: Failure): CameraPose {
  const c = FAILURE_CAMERA;
  const az = (f.sense > 0 ? c.azimuthDeg : 180 - c.azimuthDeg - 360) * DEG;
  const el = c.elevationDeg[f.kind] * DEG;
  const d = c.distance[f.kind] * f.radius_m;
  const target: V3 = [f.centre[0], f.centre[1] + c.above[f.kind] * f.radius_m, f.centre[2]];
  return { position: [f.centre[0] + d * Math.cos(el) * Math.cos(az), Math.max(c.floor_m, f.centre[1] + d * Math.sin(el)), f.centre[2] + d * Math.cos(el) * Math.sin(az)], target, fovDeg: c.fovDeg };
}

/** The time a slide takes: at least what keeps it from starting faster than the aircraft was going, within the picture's four seconds. */
function noFaster(time_s: number, distance_m: number, speed_m_s: number): number {
  return Math.min(Math.max(time_s, SLIDE_MAX_S), Math.max(time_s, (2 * distance_m) / Math.max(speed_m_s, 1e-3)));
}
/** A slide is over before the picture is. */
const SLIDE_MAX_S = 3.9;

/** Where a piece is after a time: it slides to its place slowing down evenly, comes down at once and never up again, and turns as it goes. */
function pieceAt(f: Failure, id: PieceId, t: number): PiecePose {
  const r = f.rest.get(id)!;
  const k = slide(t / r.time_s);
  const down = slide(t / 0.3);
  const q0 = poseOf(f.state).quaternion;
  return {
    id,
    position: [r.start[0] + (r.position[0] - r.start[0]) * k, r.start[1] + (r.position[1] - r.start[1]) * down, r.start[2] + (r.position[2] - r.start[2]) * k],
    quaternion: slerp(q0, r.quaternion, 0.65 * smooth(0, 0.35, t) + 0.35 * k),
  };
}

/** How many scraps of skin a ground crash leaves. */
export const SCRAPS = 46;

/** The scraps of a ground crash, t seconds after it: they slide with the pieces and lie along the mark, fewer the farther to its sides. */
function crashScraps(f: Failure, t: number): Scrap[] {
  const L = f.layout.length_m;
  const out: Scrap[] = [];
  for (let i = 0; i < SCRAPS; i++) {
    const share = 0.02 + 1.06 * fixed(i + 701) ** 0.85;
    const aside = (fixed(i + 733) - 0.5) * 2;
    const speed = Math.hypot(f.state.vx, f.state.vz);
    const k = slide(t / noFaster(0.7 + 0.7 * fixed(i + 751), f.reach_m * share + 0.4 * L * aside * aside, speed));
    const size = L * (0.012 + 0.04 * fixed(i + 761) ** 2);
    const tilt = (fixed(i + 811) - 0.5) * 1.1;
    out.push({
      position: [f.state.x + f.sense * f.reach_m * share * k, 0.25 * size + 0.1 * L * (1 - slide(t / 0.28)), aside * Math.abs(aside) * L * (0.35 + 0.4 * k)],
      quaternion: attitude(6.28 * fixed(i + 773) + 1.2 * k, tilt, (fixed(i + 823) - 0.5) * 1.3),
      size: [size, 0.06 * size, size * (0.45 + 0.5 * fixed(i + 787))],
    });
  }
  return out;
}

/** Dust, smoke and fire of a ground crash, t seconds after it. */
function crashBillows(f: Failure, t: number): Billow[] {
  const out: Billow[] = [];
  const L = f.layout.length_m;
  const s = f.state;
  const x0 = s.x;
  const dustLife = 5.2;
  // The dust the pieces raise as they slide: along the mark, thickest where they struck.
  const dust = 30;
  for (let i = 0; i < dust; i++) {
    const u = (i + fixed(i + 11)) / dust;
    const born = 1.15 * u * u;
    const age = t - born;
    if (age < 0 || age > dustLife) continue;
    const along = f.sense * f.reach_m * (0.05 + 0.95 * slide(born / 1.4));
    const side = (fixed(i + 211) - 0.5) * 2;
    out.push({
      kind: "dust",
      position: [x0 + along + f.sense * 0.5 * L * (1 - Math.exp(-age * 1.6)) * (0.4 + fixed(i + 31)), 0.1 * L + (0.09 + 0.16 * fixed(i + 401)) * L * Math.sqrt(age), side * L * (0.28 + 0.5 * (1 - Math.exp(-age * 1.2)))],
      radius_m: L * (0.16 + 0.34 * (1 - Math.exp(-age * 1.1)) + 0.07 * age) * (0.75 + 0.5 * fixed(i + 71)),
      opacity: 0.66 * smooth(0, 0.12, age) * (1 - smooth(0.12 * dustLife, 0.62 * dustLife, age)) * (1 - 0.62 * u),
      age: age / dustLife,
      seed: fixed(i + 3),
    });
  }
  // Smoke: a first dark body thrown up with the impact, then a column that keeps rising from the middle of the wreck.
  const thick = smokeStrength(s.fuel_kg);
  const source = (time: number): V3 => {
    const c = pieceAt(f, "centre", Math.max(0, time));
    return [c.position[0], 0, c.position[2]];
  };
  const smokeLife = 6.5;
  const puffs = 44;
  for (let i = 0; i < puffs; i++) {
    const first = i < 14;
    const born = first ? 0.02 + 0.4 * (i / 14) : 0.42 + ((i - 14) / (puffs - 14)) * 3.7;
    const age = t - born;
    if (age < 0) continue;
    const at = source(born);
    const rise = first ? 0.8 + 0.9 * fixed(i + 91) : 0.95 + 0.35 * fixed(i + 91);
    out.push({
      kind: "smoke",
      position: [at[0] + (fixed(i + 17) - 0.5) * L * (first ? 1.5 : 0.42) * (0.5 + 0.35 * age), 0.16 * L + rise * L * (1 - Math.exp(-age * 0.62)) + 0.06 * L * age, at[2] + (fixed(i + 57) - 0.5) * L * (first ? 0.8 : 0.42) * (0.5 + 0.35 * age)],
      radius_m: L * ((first ? 0.15 : 0.13) + 0.3 * (1 - Math.exp(-age * 0.95)) + 0.055 * age) * (0.8 + 0.4 * fixed(i + 37)) * (0.62 + 0.38 * thick),
      opacity: thick * 0.92 * smooth(0, 0.16, age) * (1 - smooth(0.45 * smokeLife, smokeLife, age)),
      age: age / smokeLife,
      seed: fixed(i + 23),
    });
  }
  // Fire: only with fuel. It burns where the tanks were, low, under the smoke.
  const fire = fireStrength(s.fuel_kg);
  if (fire > 0) {
    const flames = Math.round(26 + 38 * fire);
    for (let i = 0; i < flames; i++) {
      const life = 0.5 + 0.4 * fixed(i + 5);
      const start = 0.1 + 0.4 * fixed(i + 61);
      if (t < start) continue;
      // Each flame licks up, dies and comes again a little aside, for ever the same way.
      const turns = (t - start) / life;
      const n = Math.floor(turns);
      const age = turns - n;
      const spot = i * 97 + n * 13;
      const tail = i % 8 === 0;
      const at = tail ? pieceAt(f, "tail", t).position : source(t);
      const spread = L * (tail ? 0.07 : 0.13 + 0.14 * fire);
      // Tallest in the middle of the fire, low at its edges: one mass, not a row.
      const aside = (fixed(spot) + fixed(spot + 3) - 1) * 1.35;
      const deep = (fixed(spot + 7) + fixed(spot + 11) - 1) * 1.1;
      const tall = 1 - 0.5 * Math.min(1, Math.hypot(aside, deep));
      const radius = L * (0.075 + 0.14 * fire) * (0.6 + 0.6 * fixed(spot + 9)) * tall * (tail ? 0.55 : 1);
      out.push({
        kind: "fire",
        position: [at[0] + aside * spread, radius * (1.05 + 0.5 * age), at[2] + deep * 0.75 * spread],
        radius_m: radius,
        opacity: 0.9 * smooth(0, 0.22, age) * (1 - smooth(0.5, 1, age)),
        age,
        seed: fixed(spot + 1),
      });
    }
  }
  return out;
}

/** Dust of a belly landing, t seconds after the touchdown. */
function bellyBillows(f: Failure, t: number): Billow[] {
  const out: Billow[] = [];
  const L = f.layout.length_m;
  const life = 4.2;
  const n = 44;
  for (let i = 0; i < n; i++) {
    const u = (i + fixed(i + 11)) / n;
    const born = 1.5 * u;
    const age = t - born;
    if (age < 0 || age > life) continue;
    const along = f.sense * f.reach_m * slide(born / BELLY_TIME_S);
    out.push({
      kind: "grit",
      position: [f.state.x + along - f.sense * L * (0.05 + 0.5 * fixed(i + 31)), 0.04 * L + 0.07 * L * Math.sqrt(age) * (0.5 + fixed(i + 401)), (fixed(i + 211) - 0.5) * L * (0.5 + 0.35 * age) + BELLY.aside_L * L * slide(born / BELLY_TIME_S) ** 2],
      radius_m: L * (0.07 + 0.2 * (1 - Math.exp(-age * 1.1)) + 0.05 * age) * (0.7 + 0.6 * fixed(i + 71)),
      opacity: 0.34 * smooth(0, 0.14, age) * (1 - smooth(0.2 * life, life, age)),
      age: age / life,
      seed: fixed(i + 3),
    });
  }
  return out;
}

/** A belly landing slides to a stop in this long, s. */
export const BELLY_TIME_S = 1.7;
/** How far it swings as it slides, degrees, and how far off its line it ends, body lengths to the right. Drawing. */
export const BELLY = { swingDeg: -15, aside_L: 0.22 } as const;

/** The held picture, `t` seconds after the model stopped. */
export function failureFrame(f: Failure, t: number): FailureFrame {
  const s = f.state;
  const L = f.layout.length_m;
  const D = f.layout.diameter_m;
  const pose = poseOf(s);
  const time = Math.max(0, t);
  if (f.kind === "ground-crash") {
    const pieces = [...f.rest.keys()].map((id) => pieceAt(f, id, time));
    const centre = pieces.find((p) => p.id === "centre")!;
    // What is left of the wing on its sides goes with the middle of the body.
    const [a, b] = [f.pieces.get("stubs")!.centre, f.pieces.get("centre")!.centre];
    const off = rotate(centre.quaternion, [a[0] - b[0], a[1] - b[1], a[2] - b[2]]);
    pieces.push({ id: "stubs", position: [centre.position[0] + off[0], centre.position[1] + off[1], centre.position[2] + off[2]], quaternion: centre.quaternion });
    const fire = fireStrength(s.fuel_kg);
    return {
      kind: f.kind,
      pieces,
      scraps: crashScraps(f, time),
      hull: null,
      billows: crashBillows(f, time),
      scar: { from: [s.x - f.sense * 0.35 * L, 0], to: [centre.position[0] + f.sense * 0.1 * L, centre.position[2]], halfWidth_m: 0.15 * L, burnt: [centre.position[0], centre.position[2], fire > 0 ? L * (0.3 + 0.3 * fire) * smooth(0.1, 1.6, time) : 0] },
      centre: f.centre,
      radius_m: f.radius_m,
    };
  }
  if (f.kind === "hard-landing") {
    const k = slide(time / BELLY_TIME_S);
    const down = slide(time / 0.28);
    // On its belly, nose low, one wing tip down and swung off the line it came along. The tip is as far down as the span lets it go.
    const y = s.h + (0.5 * D - f.layout.axisHeight_m - BURIED_D * D) * down;
    const lean = Math.min(9 * DEG, Math.asin(Math.min(1, (0.5 * D - BURIED_D * D) / f.layout.wingTipRight[2])));
    const q = slerp(pose.quaternion, attitude(BELLY.swingDeg * DEG * k, -2.2 * DEG, lean), down);
    const aside = BELLY.aside_L * L * k * k;
    return {
      kind: f.kind,
      pieces: [...f.rest.keys()].map((id) => pieceAt(f, id, time)),
      scraps: [],
      hull: { position: [s.x + f.sense * f.reach_m * k, y, aside], quaternion: q, wing: true },
      billows: bellyBillows(f, time),
      scar: { from: [s.x - f.sense * 0.1 * L, 0], to: [s.x + f.sense * f.reach_m * k, aside], halfWidth_m: 0.075 * L, burnt: [0, 0, 0] },
      centre: f.centre,
      radius_m: f.radius_m,
    };
  }
  // A wing that failed in flight. The hull stays where the model left it; the two halves fold the way they were loaded, and drop behind.
  const up = s.outcome?.kind === "wing-break" && s.outcome.loadFactor < 0 ? -1 : 1;
  const pieces: PiecePose[] = [onAircraft(f, "stubs", pose, [0, 0, 0], IDENTITY)];
  for (const id of ["wingRight", "wingLeft"] as const) {
    const side = id === "wingRight" ? 1 : -1;
    const lead = id === "wingRight" ? 0 : 0.12; // the two do not go at the same instant
    const u = Math.max(0, time - lead);
    const gone = 1 - Math.exp(-u * 0.75);
    const back = -(1.15 * L * gone + 0.12 * L * u);
    const lift = up * 0.42 * L * (1 - Math.exp(-u * 1.5)) - 0.05 * L * u * u * 0.5;
    const out = side * 0.22 * L * gone;
    // Folded up about the body's axis first, then tumbling slowly.
    // The two do not turn alike.
    const own = id === "wingRight" ? WING_TURNS.right : WING_TURNS.left;
    const fold = -side * up * (own.fold * DEG * (1 - Math.exp(-u * 1.7)));
    const q = attitude(side * own.yaw * DEG * gone, up * (own.pitch * DEG * gone + own.spin * DEG * u), fold);
    const piece = onAircraft(f, id, pose, [back, lift, out], q);
    // Low over the ground, it stops on it.
    const lowest = piece.position[1] < f.layout.radius_m ? reachBelow(f.pieces.get(id)!, piece.quaternion) - BURIED_D * D : 0;
    pieces.push(piece.position[1] < lowest ? { ...piece, position: [piece.position[0], lowest, piece.position[2]] } : piece);
  }
  return { kind: f.kind, pieces, scraps: wingScraps(f, pose, up, time), hull: { position: pose.position, quaternion: pose.quaternion, wing: false }, billows: [], scar: null, centre: f.centre, radius_m: f.radius_m };
}

/** How each half of a wing turns as it goes, degrees, and degrees a second. Drawing. */
const WING_TURNS = { right: { fold: 68, yaw: 22, pitch: 40, spin: 14 }, left: { fold: 40, yaw: 46, pitch: 18, spin: -11 } } as const;
/** How many scraps of skin a wing leaves where it tears, on both sides together. */
export const WING_SCRAPS = 16;

/** Scraps of skin from where the wing tore, t seconds after it: behind, spreading, each turning its own way. */
function wingScraps(f: Failure, pose: Pose3, up: 1 | -1, t: number): Scrap[] {
  const L = f.layout.length_m;
  const out: Scrap[] = [];
  const stubs = f.pieces.get("stubs")!.centre;
  for (let i = 0; i < WING_SCRAPS; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const u = Math.max(0, t - 0.12 * fixed(i + 901));
    const gone = 1 - Math.exp(-u * (0.5 + 0.7 * fixed(i + 911)));
    const back = (0.15 - 0.35 * fixed(i + 921)) * L - (1.3 * gone + 0.1 * u) * L * (0.5 + 0.9 * fixed(i + 931));
    const lift = (up * 0.3 * (1 - Math.exp(-u * 1.5)) + (fixed(i + 941) - 0.5) * 0.34 * gone) * L - 0.04 * L * u * u;
    const aside = side * (CUTS.wing_b2 * f.layout.wingTipRight[2] + 0.5 * f.layout.diameter_m + (fixed(i + 951) - 0.3) * 0.5 * L * gone);
    const r = rotate(pose.quaternion, [stubs[0] + back, stubs[1] + lift, aside]);
    const size = L * (0.012 + 0.032 * fixed(i + 961) ** 2);
    out.push({
      position: [pose.position[0] + r[0], Math.max(0.1 * size, pose.position[1] + r[1]), pose.position[2] + r[2]],
      quaternion: multiply(pose.quaternion, attitude(6.28 * fixed(i + 971) + 2.4 * u * (fixed(i + 981) - 0.5), 5 * u * (fixed(i + 983) - 0.5) + fixed(i + 987), 6 * u * (fixed(i + 991) - 0.5))),
      size: [size, 0.06 * size, size * (0.45 + 0.5 * fixed(i + 997))],
    });
  }
  return t > 0 ? out : [];
}

/** A piece at its place on the aircraft, moved by an offset and turned, both in the aircraft's axes. */
function onAircraft(f: Failure, id: PieceId, pose: Pose3, offset: V3, turned: Quat): PiecePose {
  const c = f.pieces.get(id)!.centre;
  const r = rotate(pose.quaternion, [c[0] + offset[0], c[1] + offset[1], c[2] + offset[2]]);
  return { id, position: [pose.position[0] + r[0], pose.position[1] + r[1], pose.position[2] + r[2]], quaternion: multiply(pose.quaternion, turned) };
}
