/**
 * What the model drives in the picture besides the aircraft itself. Pure
 * functions, each of one or two variables of the flight model (brief 008,
 * "Lo que guía el modelo"). All of it is drawing: none of it reaches the
 * flight.
 *
 * | Effect                         | Variable of the model                         |
 * | Dust behind the aircraft       | ground speed and thrust                       |
 * | Contrail                       | air temperature of `observe`, below a threshold |
 * | Camera shake                   | stall warning, rolling on the runway, load factor |
 * | Field of view                  | speed                                         |
 * | Mach cone, in the forces layer | asin(1 / M), computed, above Mach 1 only      |
 */

import type { V3 } from "./pose.ts";

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Field of view of the chase camera, degrees: it opens a little with speed. */
export const FOV = { atRest: 50, atSpeed: 62, from_m_s: 60, to_m_s: 520 } as const;
export function fovFor(speed_m_s: number): number {
  return FOV.atRest + (FOV.atSpeed - FOV.atRest) * smooth(FOV.from_m_s, FOV.to_m_s, speed_m_s);
}

/** Half-angle of the Mach cone, rad: asin(1 / M). Null at Mach 1 or below, where there is no cone. */
export function machConeAngle(mach: number): number | null {
  return mach > 1 ? Math.asin(1 / mach) : null;
}

/**
 * Contrail: the air must be colder than this, K (-40 deg C). A real
 * contrail also needs humidity, which the flight model does not have: this
 * threshold on temperature alone is a simple rule, declared as drawing. In
 * the model's standard atmosphere it is reached at about 8.5 km.
 */
// UNVERIFIED: -40 deg C is the round figure usually given for contrails to form; no source was read for it.
export const CONTRAIL_BELOW_K = 233.15;
/** The contrail is at full strength this many kelvin below the threshold. */
export const CONTRAIL_FULL_K = 4;
export function contrailStrength(temperature_K: number, thrust_N: number): number {
  if (!(thrust_N > 0)) return 0;
  return clamp01((CONTRAIL_BELOW_K - temperature_K) / CONTRAIL_FULL_K);
}

/** Dust raised on the ground roll, 0 to 1: none in the air or at rest with the engine idle; more with speed and with thrust. */
export function dustStrength(onGround: boolean, groundSpeed_m_s: number, thrust_N: number, weight_N: number): number {
  if (!onGround) return 0;
  const blast = clamp01(thrust_N / Math.max(weight_N, 1) / 0.35);
  const roll = smooth(4, 55, groundSpeed_m_s);
  return clamp01(0.55 * blast * smooth(0.5, 12, groundSpeed_m_s + 6 * blast) + 0.45 * roll);
}

export interface ShakeInput {
  readonly onGround: boolean;
  readonly groundSpeed_m_s: number;
  readonly nearStall: boolean;
  readonly loadFactor: number;
}

/** How much the camera shakes, m: the runway under the wheels, the buffet near the stall, and hard pulls. */
export function shakeAmplitude(i: ShakeInput): number {
  const rolling = i.onGround ? 0.035 * smooth(3, 70, i.groundSpeed_m_s) : 0;
  const buffet = !i.onGround && i.nearStall ? 0.09 : 0;
  const pull = !i.onGround ? 0.02 * smooth(2.5, 7, Math.abs(i.loadFactor)) : 0;
  return rolling + buffet + pull;
}

/** The camera's shake at a time of the flight: the same time gives the same shake. A few sines that never line up. */
export function shakeOffset(amplitude_m: number, t: number): V3 {
  if (!(amplitude_m > 0)) return [0, 0, 0];
  const wave = (f: number, phase: number): number => Math.sin(2 * Math.PI * f * t + phase);
  return [0, amplitude_m * (0.6 * wave(11.3, 0.4) + 0.4 * wave(23.9, 1.7)), amplitude_m * (0.6 * wave(8.7, 2.1) + 0.4 * wave(19.1, 0.2))];
}

/** A force of the model as an arrow of the scene: the model's [forward, up] in newtons to metres, a weight being `unit_m` long. */
export function forceArrow(force: readonly [number, number], weight_N: number, unit_m: number): V3 {
  const k = unit_m / Math.max(weight_N, 1e-9);
  return [force[0] * k, force[1] * k, 0];
}

/** The Mach cone as a surface: rings from the apex to the rim, each of so many points. */
export const CONE_RINGS = 22;
export const CONE_POINTS = 96;

export interface ConeSurface {
  readonly positions: Float32Array;
  /** Outward normals of the cone */
  readonly normals: Float32Array;
  /** 0 at the apex to 1 at the rim, and the angle around, 0 to 1 */
  readonly along: Float32Array;
}

/**
 * The Mach cone as a surface that opens backwards from `apex` about
 * `direction` (the direction of flight) with the given half-angle, down to
 * `length_m` behind the apex. Positions are relative to `origin`, worked out
 * in 64-bit numbers.
 */
export function machConeSurface(apex: V3, direction: V3, halfAngle: number, length_m: number, origin: V3 = [0, 0, 0]): ConeSurface {
  const l = Math.hypot(direction[0], direction[1], direction[2]) || 1;
  const d: V3 = [direction[0] / l, direction[1] / l, direction[2] / l];
  // Two unit vectors across the direction of flight.
  const side: V3 = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const a: V3 = [d[1] * side[2] - d[2] * side[1], d[2] * side[0] - d[0] * side[2], d[0] * side[1] - d[1] * side[0]];
  const al = Math.hypot(a[0], a[1], a[2]) || 1;
  const u: V3 = [a[0] / al, a[1] / al, a[2] / al];
  const v: V3 = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
  const n = (CONE_RINGS + 1) * (CONE_POINTS + 1);
  const positions = new Float32Array(n * 3);
  const normals = new Float32Array(n * 3);
  const along = new Float32Array(n * 2);
  const [tan, sin, cos] = [Math.tan(halfAngle), Math.sin(halfAngle), Math.cos(halfAngle)];
  let k = 0;
  for (let i = 0; i <= CONE_RINGS; i++) {
    const t = i / CONE_RINGS;
    const back = length_m * t;
    for (let j = 0; j <= CONE_POINTS; j++, k++) {
      const phi = (2 * Math.PI * j) / CONE_POINTS;
      const [c, s] = [Math.cos(phi), Math.sin(phi)];
      for (let m = 0; m < 3; m++) {
        const out = u[m]! * c + v[m]! * s;
        positions[3 * k + m] = apex[m]! - origin[m]! - d[m]! * back + back * tan * out;
        normals[3 * k + m] = out * cos + d[m]! * sin;
      }
      along[2 * k] = t;
      along[2 * k + 1] = j / CONE_POINTS;
    }
  }
  return { positions, normals, along };
}
