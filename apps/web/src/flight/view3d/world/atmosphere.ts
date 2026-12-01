/**
 * The air of the test range: one model of the atmosphere, used by the sky,
 * by the haze over the ground and by the light on the aircraft (brief 008:
 * "el cielo y la bruma salen de un modelo de atmósfera, no de un degradado
 * pintado").
 *
 * The model, and what it leaves out:
 * - Air and haze thin out exponentially with height: Rayleigh scattering by
 *   the air with a scale height of 8 km, Mie scattering by haze with a scale
 *   height of 1.2 km. The Rayleigh coefficients and the ozone absorption are
 *   those of Hillaire, "A Scalable and Production Ready Sky and Atmosphere
 *   Rendering Technique" (2020), table 1.
 * - The haze is set by the visibility the brief asks for, about 150 km at
 *   the ground: by Koschmieder's rule the extinction is 3.912 / 150 km at
 *   550 nm, and what Rayleigh scattering does not give, the haze does.
 * - The ground is flat, as in the flight model, so the air is layered flat
 *   too (plane-parallel). With the sun 30 deg up that costs nothing visible.
 * - Sunlight scattered once is integrated along the line of sight, with the
 *   light lost on the way in and on the way out. Light scattered more than
 *   once is not computed: it is one constant, bluish light that every bit of
 *   air and haze sends on in all directions (`MULTIPLE`), set by eye. Without
 *   it the sky near the horizon comes out green, which it is not.
 * Drawing, not physics of the flight: the flight model has its own standard
 * atmosphere and does not read this file.
 *
 * The same integral is written twice: in GLSL for the GPU, and in
 * TypeScript for the values the CPU needs (the colour of the sunlight at a
 * height, the light the sky gives the ground) and for the tests.
 */

import type { V3 } from "../pose.ts";

/** Rayleigh scattering at sea level, 1/m, for red, green and blue. */
// UNVERIFIED: written from memory of Hillaire (2020), table 1; check the three coefficients, and the ozone ones below, against the paper.
export const BETA_RAYLEIGH: V3 = [5.802e-6, 13.558e-6, 33.1e-6];
export const SCALE_HEIGHT_RAYLEIGH_M = 8000;
/** Visibility at the ground, m (brief 008: "unos 150 km"). */
export const VISIBILITY_M = 150000;
/** Koschmieder: extinction at which contrast falls to 2 percent at the visibility distance. */
export const KOSCHMIEDER = 3.912;
/** Haze extinction at sea level, 1/m: what the visibility leaves after Rayleigh scattering in green. */
export const BETA_MIE_EXTINCTION = KOSCHMIEDER / VISIBILITY_M - BETA_RAYLEIGH[1];
/** Share of the haze's extinction that is scattering. Declared, set by eye. */
export const MIE_ALBEDO = 0.92;
export const BETA_MIE_SCATTERING = BETA_MIE_EXTINCTION * MIE_ALBEDO;
export const SCALE_HEIGHT_MIE_M = 1200;
/** Asymmetry of the haze's forward scattering (Henyey-Greenstein). Declared, set by eye. */
export const MIE_G = 0.76;
/** Ozone: absorption per metre times a layer 15 km thick, as one column. */
export const OZONE_COLUMN: V3 = [0.65e-6 * 15000, 1.881e-6 * 15000, 0.085e-6 * 15000];
/** Light scattered more than once: what each bit of air or haze sends on per steradian, in the scene's units. Set by eye. */
export const MULTIPLE: V3 = [0.16, 0.24, 0.36];
/** Sunlight above the air, in the scene's units of irradiance. */
export const SUN_IRRADIANCE: V3 = [20, 20, 20];
/** Mean reflectance of the valley floor seen from far away, linear. Drawing. */
export const GROUND_ALBEDO: V3 = [0.36, 0.3, 0.22];
/** Height above which the air is taken as empty, m. */
export const TOP_M = 80000;
/** Longest line of sight integrated, m. */
export const FAR_M = 1.5e6;
/** Angular radius of the sun, rad. */
export const SUN_RADIUS = 0.00465;

const f = (x: number): string => (Number.isInteger(x) ? `${x}.0` : `${x}`);
const v3 = (v: V3): string => `vec3(${f(v[0])}, ${f(v[1])}, ${f(v[2])})`;

/** GLSL: the model. Needs `uniform vec3 uSunDir` (unit, towards the sun). */
export const ATMOSPHERE_GLSL = /* glsl */ `
const vec3 ATM_BETA_R = ${v3(BETA_RAYLEIGH)};
const float ATM_H_R = ${f(SCALE_HEIGHT_RAYLEIGH_M)};
const float ATM_BETA_ME = ${f(BETA_MIE_EXTINCTION)};
const float ATM_BETA_MS = ${f(BETA_MIE_SCATTERING)};
const float ATM_H_M = ${f(SCALE_HEIGHT_MIE_M)};
const float ATM_G = ${f(MIE_G)};
const vec3 ATM_OZONE = ${v3(OZONE_COLUMN)};
const vec3 ATM_MULTIPLE = ${v3(MULTIPLE)};
const vec3 ATM_SUN_E = ${v3(SUN_IRRADIANCE)};
const vec3 ATM_GROUND = ${v3(GROUND_ALBEDO)};
const float ATM_TOP = ${f(TOP_M)};
const float ATM_FAR = ${f(FAR_M)};

// (1 - exp(-x)) / x, well behaved near zero.
float atmG(float x) {
  return abs(x) < 1e-3 ? 1.0 - 0.5 * x : (1.0 - exp(-x)) / x;
}

// Density of air and of haze, each integrated from height h0 along a ray of vertical slope mu for a distance t.
vec2 atmColumn(float h0, float mu, float t) {
  return vec2(exp(-h0 / ATM_H_R) * t * atmG(mu * t / ATM_H_R), exp(-h0 / ATM_H_M) * t * atmG(mu * t / ATM_H_M));
}

// What is left of the sunlight when it reaches a height.
vec3 atmSun(float h) {
  float hh = max(h, 0.0);
  return exp(-(ATM_BETA_R * ATM_H_R * exp(-hh / ATM_H_R) + ATM_BETA_ME * ATM_H_M * exp(-hh / ATM_H_M) + ATM_OZONE) / max(uSunDir.y, 0.05));
}

// Light scattered into a line of sight of length tEnd from height h0 along v, and what the line lets through.
vec3 atmScatter(float h0, vec3 v, float tEnd, const int steps, out vec3 through) {
  float mu = v.y;
  float c = dot(v, uSunDir);
  float pR = 0.0596831 * (1.0 + c * c);
  float pM = 0.0795775 * (1.0 - ATM_G * ATM_G) / pow(1.0 + ATM_G * ATM_G - 2.0 * ATM_G * c, 1.5);
  vec3 light = vec3(0.0);
  vec3 before = vec3(1.0);
  float tBefore = 0.0;
  for (int i = 1; i <= steps; i++) {
    float k = float(i) / float(steps);
    float t = tEnd * k * k;
    vec2 col = atmColumn(h0, mu, t);
    vec3 now = exp(-(ATM_BETA_R * col.x + ATM_BETA_ME * col.y));
    // The source is taken where most of this stretch's air is: towards its lower end.
    float h = max(h0 + mu * mix(tBefore, t, mu < 0.0 ? 0.72 : 0.28), 0.0);
    float dR = exp(-h / ATM_H_R);
    float dM = exp(-h / ATM_H_M);
    vec3 sR = ATM_BETA_R * dR;
    vec3 source = ((sR * pR + ATM_BETA_MS * dM * pM) * ATM_SUN_E * atmSun(h) + (sR + ATM_BETA_MS * dM) * ATM_MULTIPLE) / (sR + ATM_BETA_ME * dM);
    light += source * (before - now);
    before = now;
    tBefore = t;
  }
  through = before;
  return light;
}

// Length of a line of sight from height h0 along v: to the ground if it looks down, to the top of the air if it looks up.
float atmReach(float h0, float mu) {
  if (mu < -1e-6) return min(h0 / -mu, ATM_FAR);
  if (mu > 1e-6) return min((ATM_TOP - h0) / mu, ATM_FAR);
  return ATM_FAR;
}
`;

const gx = (x: number): number => (Math.abs(x) < 1e-3 ? 1 - 0.5 * x : (1 - Math.exp(-x)) / x);

/** What is left of the sunlight when it reaches a height, for a sun `sunElevation` rad above the horizon. */
export function sunTransmittance(height_m: number, sunElevation: number): V3 {
  const h = Math.max(height_m, 0);
  const m = 1 / Math.max(Math.sin(sunElevation), 0.05);
  const dR = SCALE_HEIGHT_RAYLEIGH_M * Math.exp(-h / SCALE_HEIGHT_RAYLEIGH_M);
  const dM = BETA_MIE_EXTINCTION * SCALE_HEIGHT_MIE_M * Math.exp(-h / SCALE_HEIGHT_MIE_M);
  return [0, 1, 2].map((i) => Math.exp(-(BETA_RAYLEIGH[i]! * dR + dM + OZONE_COLUMN[i]!) * m)) as unknown as V3;
}

/** Sunlight reaching a height, in the scene's units of irradiance on a surface facing the sun. */
export function sunlight(height_m: number, sunElevation: number): V3 {
  const t = sunTransmittance(height_m, sunElevation);
  return [SUN_IRRADIANCE[0] * t[0], SUN_IRRADIANCE[1] * t[1], SUN_IRRADIANCE[2] * t[2]];
}

/** What a line of sight of a length lets through, from a height, along a ray of vertical slope mu. */
export function transmittance(height_m: number, mu: number, length_m: number): V3 {
  const cR = Math.exp(-height_m / SCALE_HEIGHT_RAYLEIGH_M) * length_m * gx((mu * length_m) / SCALE_HEIGHT_RAYLEIGH_M);
  const cM = Math.exp(-height_m / SCALE_HEIGHT_MIE_M) * length_m * gx((mu * length_m) / SCALE_HEIGHT_MIE_M);
  return [0, 1, 2].map((i) => Math.exp(-(BETA_RAYLEIGH[i]! * cR + BETA_MIE_EXTINCTION * cM))) as unknown as V3;
}

export function reach(height_m: number, mu: number): number {
  if (mu < -1e-6) return Math.min(height_m / -mu, FAR_M);
  if (mu > 1e-6) return Math.min((TOP_M - height_m) / mu, FAR_M);
  return FAR_M;
}

/** The same integral as `atmScatter` in the shader. */
export function scatter(height_m: number, view: V3, sun: V3, length_m: number, steps: number): { light: V3; through: V3 } {
  const mu = view[1];
  const c = view[0] * sun[0] + view[1] * sun[1] + view[2] * sun[2];
  const pR = 0.0596831 * (1 + c * c);
  const pM = (0.0795775 * (1 - MIE_G * MIE_G)) / Math.pow(1 + MIE_G * MIE_G - 2 * MIE_G * c, 1.5);
  const elevation = Math.asin(Math.min(1, Math.max(-1, sun[1])));
  const light = [0, 0, 0];
  let before: V3 = [1, 1, 1];
  let tBefore = 0;
  for (let i = 1; i <= steps; i++) {
    const k = i / steps;
    const t = length_m * k * k;
    const now = transmittance(height_m, mu, t);
    const h = Math.max(height_m + mu * (tBefore + (mu < 0 ? 0.72 : 0.28) * (t - tBefore)), 0);
    const dR = Math.exp(-h / SCALE_HEIGHT_RAYLEIGH_M);
    const dM = Math.exp(-h / SCALE_HEIGHT_MIE_M);
    const sun_h = sunlight(h, elevation);
    for (let ch = 0; ch < 3; ch++) {
      const sR = BETA_RAYLEIGH[ch]! * dR;
      const source = ((sR * pR + BETA_MIE_SCATTERING * dM * pM) * sun_h[ch]! + (sR + BETA_MIE_SCATTERING * dM) * MULTIPLE[ch]!) / (sR + BETA_MIE_EXTINCTION * dM);
      light[ch]! += source * (before[ch]! - now[ch]!);
    }
    before = now;
    tBefore = t;
  }
  return { light: [light[0]!, light[1]!, light[2]!], through: before };
}

/** Light the ground gives back towards a viewer, far away: the mean valley floor under the sun and the sky. */
export function groundRadiance(sun: V3, skyIrradiance: V3): V3 {
  const elevation = Math.asin(Math.min(1, Math.max(-1, sun[1])));
  const direct = sunlight(0, elevation);
  return [0, 1, 2].map((i) => (GROUND_ALBEDO[i]! / Math.PI) * (direct[i]! * Math.max(sun[1], 0) + skyIrradiance[i]!)) as unknown as V3;
}

/** Radiance of the sky from a height along a direction that looks up or level (no ground behind it). */
export function skyRadiance(height_m: number, view: V3, sun: V3, steps = 16): V3 {
  return scatter(height_m, view, sun, reach(height_m, Math.max(view[1], 0)), steps).light;
}

/**
 * Light the sky gives a level surface at a height, in the scene's units of
 * irradiance: the radiance of the upper half of the sky, weighted by the
 * cosine of the angle to the vertical.
 */
export function skyIrradiance(height_m: number, sun: V3): V3 {
  const out = [0, 0, 0];
  const nTheta = 12;
  const nPhi = 24;
  for (let i = 0; i < nTheta; i++) {
    // Even steps in the cosine of the zenith angle: equal solid angles.
    const mu = (i + 0.5) / nTheta;
    const r = Math.sqrt(1 - mu * mu);
    for (let j = 0; j < nPhi; j++) {
      const phi = (2 * Math.PI * (j + 0.5)) / nPhi;
      const L = skyRadiance(height_m, [r * Math.cos(phi), mu, r * Math.sin(phi)], sun, 12);
      const w = (mu * 2 * Math.PI) / (nTheta * nPhi);
      for (let ch = 0; ch < 3; ch++) out[ch]! += L[ch]! * w;
    }
  }
  return [out[0]!, out[1]!, out[2]!];
}
