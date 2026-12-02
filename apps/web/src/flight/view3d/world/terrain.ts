/**
 * The relief of the test range: a function of place, and its bake to a grid.
 * Pure, no GPU.
 *
 * The range is invented (brief 008, decision 2). The flight model flies over
 * flat ground at height zero, and this world is flat for real wherever an
 * aircraft can be: `terrainHeight` is exactly zero within
 * `VALLEY_HALF_WIDTH_M` of the route's axis, for any distance along the
 * route. The test checks it. Beyond that the ground rises in an apron of
 * gravel and then in ranges that run along the valley, with basins between
 * them and more ranges behind, until the haze takes them.
 *
 * The relief repeats along the route every `TERRAIN_PERIOD_M` (262 km): far
 * more than the air lets one see, so the repeat is never in view twice.
 */

import type { V3 } from "../pose.ts";
import { VALLEY_HALF_WIDTH_M } from "./layout.ts";

/** Length along the route after which the relief repeats, m. */
export const TERRAIN_PERIOD_M = 262144;
/** Half the width of the baked relief, m: beyond it the ground is a plain. */
export const TERRAIN_HALF_WIDTH_M = 131072;
/** Size of a cell of the bake, m. */
export const TERRAIN_CELL_M = 256;
/** The relief starts this far beyond the valley's edge, m, so the edge itself is level. */
export const TERRAIN_MARGIN_M = 2 * TERRAIN_CELL_M;

const KM = 1000;
const PERIOD_KM = TERRAIN_PERIOD_M / KM;

// A fixed shuffle of 0..255 (a small linear congruential generator), so the relief is the same on every machine.
const PERM = (() => {
  const p = Array.from({ length: 256 }, (_, i) => i);
  let seed = 19521028;
  for (let i = 255; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    [p[i], p[j]] = [p[j]!, p[i]!];
  }
  return new Uint8Array([...p, ...p]);
})();

const GRAD: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [0.7071, 0.7071],
  [-0.7071, 0.7071],
  [0.7071, -0.7071],
  [-0.7071, -0.7071],
];

const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
const wrapInt = (i: number, n: number): number => ((i % n) + n) % n;

/**
 * Gradient noise in -1..1, on a lattice of `cell` (same unit as u and v),
 * repeating exactly along u every `PERIOD_KM`. `seed` picks an independent
 * field. `cell` must divide the period.
 */
export function noise(u: number, v: number, cell: number, seed: number): number {
  const n = Math.round(PERIOD_KM / cell);
  const x = u / cell;
  const y = v / cell;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const corner = (ix: number, iy: number, dx: number, dy: number): number => {
    const g = GRAD[PERM[(PERM[(wrapInt(ix, n) + seed * 17) & 255]! + wrapInt(iy, 256) + seed * 31) & 255]! & 7]!;
    return g[0] * dx + g[1] * dy;
  };
  const a = corner(x0, y0, fx, fy);
  const b = corner(x0 + 1, y0, fx - 1, fy);
  const c = corner(x0, y0 + 1, fx, fy - 1);
  const d = corner(x0 + 1, y0 + 1, fx - 1, fy - 1);
  const sx = fade(fx);
  return (a + (b - a) * sx + (c + (d - c) * sx - (a + (b - a) * sx)) * fade(fy)) * 1.4142;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The ranges, from the valley outwards: distance of the crest line from the valley's edge, half width, and height of its tallest crests. Drawing. */
export const RANGES = [
  { centre_km: 10.5, half_km: 6.5, peak_m: 1650 },
  { centre_km: 32, half_km: 9, peak_m: 2000 },
  { centre_km: 60, half_km: 11, peak_m: 2050 },
  { centre_km: 93, half_km: 13, peak_m: 1800 },
] as const;

/** Height of the ground, m, at a distance along the route and to its right. Zero on the valley floor. */
export function terrainHeight(x_m: number, z_m: number): number {
  const d = Math.abs(z_m) - VALLEY_HALF_WIDTH_M - TERRAIN_MARGIN_M;
  if (d <= 0) return 0;
  const side = z_m > 0 ? 1 : 2;
  const u = x_m / KM;
  const v = d / KM;
  // The gravel apron: a gentle rise from the valley's edge, and the higher basins between the ranges.
  let h = 55 * (1 - Math.exp(-v / 3.5)) + 380 * smooth(4, 26, v);
  // Where the mountain front stands, and how tall each range is here: both wander along the valley.
  const front = 2.8 + 2.4 * noise(u, 0, 32.768, side) + 1.2 * noise(u, 4.4, 8.192, side + 40);
  const rise = smooth(front - 1, front + 3, v);
  let mass = 0;
  for (let k = 0; k < RANGES.length; k++) {
    const r = RANGES[k]!;
    const centre = r.centre_km + 5.2 * noise(u, k * 3.7, 32.768, side + 2 + k) + 2.2 * noise(u, k * 2.1 + 9, 16.384, side + 12 + k);
    const t = (v - centre) / r.half_km;
    if (Math.abs(t) >= 1) continue;
    const tall = 0.78 + 0.34 * noise(u, k * 5.3 + 1.1, 16.384, side + 7 + k);
    mass += r.peak_m * tall * (1 - t * t) ** 2;
  }
  // Fades to a plain before the edge of the bake.
  mass *= 1 - smooth(TERRAIN_HALF_WIDTH_M / KM - 26, TERRAIN_HALF_WIDTH_M / KM - 18, Math.abs(z_m) / KM);
  if (mass > 1) {
    // Ridges and gullies: folded noise, warped so the ridges branch.
    const wu = u + 1.9 * noise(u, v, 8.192, side + 20);
    const wv = v + 1.9 * noise(u, v, 8.192, side + 22);
    let ridge = 0;
    let weight = 0;
    let amp = 1;
    let prev = 1;
    for (const cell of [8.192, 4.096, 2.048, 1.024]) {
      const fold = 1 - Math.abs(noise(wu, wv, cell, side + 30 + Math.round(cell * 8)));
      const term = fold * fold * prev;
      ridge += amp * term;
      weight += amp;
      prev = 0.35 + 0.65 * term;
      amp *= 0.52;
    }
    h += mass * rise * (0.22 + 0.78 * (ridge / weight));
  }
  return h;
}

export interface TerrainBake {
  /** Cells along the route (the period) and across it */
  readonly nx: number;
  readonly nz: number;
  readonly cell_m: number;
  /**
   * Four numbers per cell: height (m), how much of the sun reaches it (0 to
   * 1), and the slopes of the ground along the route and to its right.
   * Cell (i, j) is at x = i * cell, z = -TERRAIN_HALF_WIDTH_M + (j + 0.5) * cell.
   */
  readonly data: Float32Array;
  readonly highest_m: number;
}

/** Bakes the relief to a grid, with the shade the ranges throw on each other for a sun in a direction. */
export function bakeTerrain(sun: V3, cell_m: number = TERRAIN_CELL_M): TerrainBake {
  const nx = Math.round(TERRAIN_PERIOD_M / cell_m);
  const nz = Math.round((2 * TERRAIN_HALF_WIDTH_M) / cell_m);
  const height = new Float32Array(nx * nz);
  let highest = 0;
  for (let j = 0; j < nz; j++) {
    const z = -TERRAIN_HALF_WIDTH_M + (j + 0.5) * cell_m;
    if (Math.abs(z) <= VALLEY_HALF_WIDTH_M + TERRAIN_MARGIN_M) continue;
    for (let i = 0; i < nx; i++) {
      const h = terrainHeight(i * cell_m, z);
      height[j * nx + i] = h;
      if (h > highest) highest = h;
    }
  }
  // Beyond the bake the ground goes on level at the height of its last row, which is how the GPU reads it too.
  const at = (i: number, j: number): number => height[Math.min(nz - 1, Math.max(0, j)) * nx + wrapInt(i, nx)]!;
  const sample = (fi: number, fj: number): number => {
    const i0 = Math.floor(fi);
    const j0 = Math.floor(fj);
    const a = fi - i0;
    const b = fj - j0;
    return (at(i0, j0) * (1 - a) + at(i0 + 1, j0) * a) * (1 - b) + (at(i0, j0 + 1) * (1 - a) + at(i0 + 1, j0 + 1) * a) * b;
  };
  // Towards the sun, one cell at a time: a cell is in shade if the ground between it and the sun stands above the ray.
  const flat = Math.hypot(sun[0], sun[2]);
  const sx = sun[0] / flat;
  const sz = sun[2] / flat;
  const climb = (sun[1] / flat) * cell_m;
  const reach = Math.ceil(highest / Math.max(climb, 1e-6)) + 1;
  const data = new Float32Array(nx * nz * 4);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const h = height[j * nx + i]!;
      let lit = 1;
      if (h > 0 || highest > 0) {
        let least = Number.POSITIVE_INFINITY;
        for (let k = 1; k <= reach; k++) {
          const ray = h + 3 + k * climb;
          if (ray > highest) break;
          const clear = (ray - sample(i + sx * k, j + sz * k)) / (k * cell_m);
          if (clear < least) least = clear;
          if (least < -0.02) break;
        }
        lit = smooth(-0.015, 0.035, least);
      }
      const o = (j * nx + i) * 4;
      data[o] = h;
      data[o + 1] = lit;
      data[o + 2] = (at(i + 1, j) - at(i - 1, j)) / (2 * cell_m);
      data[o + 3] = (at(i, j + 1) - at(i, j - 1)) / (2 * cell_m);
    }
  }
  return { nx, nz, cell_m, data, highest_m: highest };
}

/** How high the ranges stand above the horizon, seen from a place on the valley floor, rad: one value for each of these bearings. */
export const SKYLINE_BEARINGS = 120;
const SKYLINE_STEPS = 140;
/** A crest between two samples may stand this much higher than it says, rad: added where there is a range at all. Measured against the relief (site3d test). */
export const SKYLINE_MARGIN = 0.009;
/**
 * The skyline from a place by the route, as a function of a direction over
 * the ground. Worked out once for the place, from the same relief that is
 * drawn. Between two bearings it is the higher of the two.
 */
export function skylineFrom(x_m: number, eye_m: number): (dx: number, dz: number) => number {
  const at: number[] = [];
  for (let k = 0; k < SKYLINE_BEARINGS; k++) {
    const a = (2 * Math.PI * k) / SKYLINE_BEARINGS;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    let best = 0;
    // The valley is level until its edge; beyond 130 km a range of this height stands no higher than the haze.
    const start = Math.abs(s) > 1e-6 ? Math.min(130000, VALLEY_HALF_WIDTH_M / Math.abs(s)) : 130000;
    for (let i = 0; i <= SKYLINE_STEPS; i++) {
      const r = start + (130000 - start) * (i / SKYLINE_STEPS) ** 1.6;
      const h = terrainHeight(x_m + c * r, s * r);
      if (h > eye_m) best = Math.max(best, Math.atan2(h - eye_m, r));
    }
    at.push(best + SKYLINE_MARGIN);
  }
  return (dx, dz) => {
    const f = ((Math.atan2(dz, dx) / (2 * Math.PI)) * SKYLINE_BEARINGS + SKYLINE_BEARINGS) % SKYLINE_BEARINGS;
    const i = Math.floor(f) % SKYLINE_BEARINGS;
    return Math.max(at[i]!, at[(i + 1) % SKYLINE_BEARINGS]!);
  };
}
