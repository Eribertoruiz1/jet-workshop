/**
 * Where the thin clouds of the cruising height are (brief 009, piece 1).
 * Pure, no GPU. Drawing: the flight model has no clouds, no wind and no water
 * in its air.
 *
 * Wisps between 9 and 11 km: bundles of fibres, one at most in each cell of
 * the air, in rows to both sides of the route. The route runs between two
 * rows: seen from near they do not reach the bar (the third picture review),
 * and an aircraft that cannot turn never comes near one. They stand still in
 * the world: there is no wind, and nothing here takes a time. The cirrus of brief 008
 * (sky.ts) are above them; those fade out as the aircraft climbs near them,
 * and the wisps fade in.
 *
 * The cumulus of the brief were drawn and taken out: after two reviews they
 * did not reach the bar, and the brief says what to do then
 * (docs/cp/009.md).
 */

import { wrap, type V3 } from "../pose.ts";

/** The field repeats after this distance, along the route and across it, m. */
export const WISP_FIELD_M = 131072;
/** Between these heights, m; one bundle at most in each cell of the air, so long along the route and so long across it; and in this share of the cells. */
export const WISPS = { from_m: 9000, to_m: 11000, cellX_m: 2048, cellZ_m: 8192, share: 0.58 } as const;
/** A bundle: half width, half depth (a number in 0..1 takes it from the first to the first plus the second), and where its ends fade, m. */
export const BUNDLE = { wide: [150, 220], deep: [130, 170], aside: 420, sway: 620, lift: 420, slant: 0.07, lean: 0.5, ends: [300, 2700] } as const;
/** Extinction inside a wisp, 1/m. Set by eye. */
export const SIGMA_WISP = 0.0021;
/** Seen from lower than the first of these heights there are none, and from higher than the second there are all. Below, the sky has its cirrus, as it had. */
export const WISPS_SEEN_FROM = [5500, 8200] as const;

/** How much of the wisps is drawn for an eye at a height, 0 to 1. */
export function wispShare(height_m: number): number {
  const k = Math.min(1, Math.max(0, (height_m - WISPS_SEEN_FROM[0]) / (WISPS_SEEN_FROM[1] - WISPS_SEEN_FROM[0])));
  return k * k * (3 - 2 * k);
}

/** A place of the world in the field, m. The route (z = 0) is the line between two rows of cells. */
export function fieldPlace(world_x: number, world_z: number): readonly [number, number] {
  return [wrap(world_x, WISP_FIELD_M), wrap(world_z, WISP_FIELD_M)];
}

/** What the shader is given of an eye: its place in the field, and its height. `eye` is in the frame whose origin is `origin`. */
export function seenFrom(origin: V3, eye: V3): V3 {
  const [x, z] = fieldPlace(origin[0] + eye[0], origin[2] + eye[2]);
  return [x, origin[1] + eye[1], z];
}

/** A small seeded generator (mulberry32): the same clouds every time. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Texels a side of the cube of noise. */
export const NOISE_SIZE = 64;

/**
 * The noise the wisps are made of: a cube that repeats, RGBA in 8 bits. Red
 * and green, cell noise, move the bundles about; blue, gradient noise, is
 * their fibres; alpha, the finest cells, is not used.
 */
export function wispNoise(): Uint8Array {
  const n = NOISE_SIZE;
  const rand = seeded(404);
  /** Nearest feature point of a lattice of c cells a side, as 1 at the point and 0 a cell away. */
  const cells = (c: number): ((x: number, y: number, z: number) => number) => {
    const pts = new Float32Array(c * c * c * 3);
    for (let i = 0; i < pts.length; i++) pts[i] = rand();
    return (x, y, z) => {
      const [fx, fy, fz] = [x * c, y * c, z * c];
      const [ix, iy, iz] = [Math.floor(fx), Math.floor(fy), Math.floor(fz)];
      let best = 9;
      for (let dz = -1; dz <= 1; dz++)
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const k = 3 * ((((iz + dz + c) % c) * c + ((iy + dy + c) % c)) * c + ((ix + dx + c) % c));
            const ex = ix + dx + pts[k]! - fx;
            const ey = iy + dy + pts[k + 1]! - fy;
            const ez = iz + dz + pts[k + 2]! - fz;
            const d = ex * ex + ey * ey + ez * ez;
            if (d < best) best = d;
          }
      return 1 - Math.min(1, Math.sqrt(best));
    };
  };
  /** Gradient noise on a lattice of c cells a side, about -1 to 1. */
  const gradient = (c: number): ((x: number, y: number, z: number) => number) => {
    const grad = new Float32Array(c * c * c * 3);
    for (let i = 0; i < grad.length; i += 3) {
      const u = 2 * rand() - 1;
      const a = 2 * Math.PI * rand();
      const r = Math.sqrt(1 - u * u);
      grad.set([r * Math.cos(a), r * Math.sin(a), u], i);
    }
    const s = (t: number): number => t * t * t * (t * (6 * t - 15) + 10);
    return (x, y, z) => {
      const [fx, fy, fz] = [x * c, y * c, z * c];
      const [ix, iy, iz] = [Math.floor(fx), Math.floor(fy), Math.floor(fz)];
      const [rx, ry, rz] = [fx - ix, fy - iy, fz - iz];
      const corner = (dx: number, dy: number, dz: number): number => {
        const k = 3 * ((((iz + dz) % c) * c + ((iy + dy) % c)) * c + ((ix + dx) % c));
        return grad[k]! * (rx - dx) + grad[k + 1]! * (ry - dy) + grad[k + 2]! * (rz - dz);
      };
      const [u, v, w] = [s(rx), s(ry), s(rz)];
      const l = (a: number, b: number, t: number): number => a + (b - a) * t;
      return 1.6 * l(l(l(corner(0, 0, 0), corner(1, 0, 0), u), l(corner(0, 1, 0), corner(1, 1, 0), u), v), l(l(corner(0, 0, 1), corner(1, 0, 1), u), l(corner(0, 1, 1), corner(1, 1, 1), u), v), w);
    };
  };
  // Each finer octave is a coarser one read at twice the place, so it is worked out once.
  const fill = (fn: (x: number, y: number, z: number) => number): Float32Array => {
    const a = new Float32Array(n * n * n);
    for (let z = 0, k = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, k++) a[k] = fn(x / n, y / n, z / n);
    return a;
  };
  const w4 = fill(cells(4));
  const w8 = fill(cells(8));
  const g4 = fill(gradient(4));
  const at = (a: Float32Array, x: number, y: number, z: number, times: number): number => a[((z * times) % n) * n * n + ((y * times) % n) * n + ((x * times) % n)]!;
  const out = new Uint8Array(n * n * n * 4);
  const clamp = (x: number): number => Math.min(1, Math.max(0, x));
  for (let z = 0; z < n; z++)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const [a, b, c] = [at(w4, x, y, z, 1), at(w8, x, y, z, 1), at(w8, x, y, z, 2)];
        const smoothNoise = 0.5 + 0.5 * (0.57 * at(g4, x, y, z, 1) + 0.28 * at(g4, x, y, z, 2) + 0.15 * at(g4, x, y, z, 4));
        const heaps = 0.625 * a + 0.25 * b + 0.125 * c;
        const k = 4 * ((z * n + y) * n + x);
        // Gradient noise, filled up to the heaps.
        out[k] = Math.round(255 * clamp(heaps + (1 - heaps) * clamp((smoothNoise - 0.28) / 0.55) * 0.62));
        out[k + 1] = Math.round(255 * clamp(0.6 * b + 0.4 * c));
        out[k + 2] = Math.round(255 * clamp(smoothNoise));
        out[k + 3] = Math.round(255 * c);
      }
  return out;
}

let noiseOnce: Uint8Array | null = null;
/** The noise read between its texels, as the GPU reads it. */
function noiseAt(u: number, v: number, w: number, channel: number): number {
  noiseOnce ??= wispNoise();
  const n = NOISE_SIZE;
  const at = [u, v, w].map((x) => wrap(x, 1) * n - 0.5);
  const base = at.map(Math.floor);
  let sum = 0;
  for (let k = 0; k < 8; k++) {
    let share = 1;
    const i = [0, 1, 2].map((a) => {
      const up = (k >> a) & 1;
      const f = at[a]! - base[a]!;
      share *= up ? f : 1 - f;
      return (base[a]! + up + n) % n;
    });
    sum += share * noiseOnce[4 * ((i[2]! * n + i[1]!) * n + i[0]!) + channel]!;
  }
  return sum / 255;
}
const fract = (x: number): number => x - Math.floor(x);
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** Four numbers in 0..1 fixed for a cell: the shader's. */
function hash4(x: number, z: number): readonly [number, number, number, number] {
  const q = [fract(x * 0.1031), fract(z * 0.103), fract(x * 0.0973), fract(z * 0.1099)];
  const d = q[0]! * (q[3]! + 33.33) + q[1]! * (q[2]! + 33.33) + q[2]! * (q[0]! + 33.33) + q[3]! * (q[1]! + 33.33);
  const [a, b, c, e] = q.map((v) => v + d) as [number, number, number, number];
  return [fract((a + b) * c), fract((a + c) * e), fract((b + c) * b), fract((c + e) * a)];
}

/** How much wisp there is at a point of the world, 0 to 1: the shader's rule (wisps.ts) seen from near, where nothing is left out. */
export function wispAt(p: V3): number {
  if (p[1] < WISPS.from_m || p[1] > WISPS.to_m) return 0;
  const [x, z] = fieldPlace(p[0], p[2]);
  const cell = [Math.floor(x / WISPS.cellX_m), Math.floor(z / WISPS.cellZ_m)] as const;
  const r = hash4(cell[0] + 7, cell[1] + 7);
  if (r[3] > WISPS.share) return 0;
  const along = x - (cell[0] + 0.5) * WISPS.cellX_m;
  const across = z - (cell[1] + 0.5) * WISPS.cellZ_m;
  const slow = [0, 1, 2].map((c) => noiseAt(x / 8192 + 0.3, p[1] / 16384 + 0.3, z / 8192 + 0.3, c) - 0.5);
  const middle = WISPS.from_m + 350 + (WISPS.to_m - WISPS.from_m - 700) * r[2] + BUNDLE.lift * slow[1]!;
  const dx = (along - (r[1] - 0.5) * BUNDLE.aside + BUNDLE.sway * slow[0]! + BUNDLE.slant * across * (r[0] - 0.5) + BUNDLE.lean * (p[1] - middle)) / (BUNDLE.wide[0] + BUNDLE.wide[1] * r[0]);
  const dy = (p[1] - middle) / (BUNDLE.deep[0] + BUNDLE.deep[1] * r[1]);
  const body = Math.exp(-dx * dx - dy * dy) * (1 - smooth(BUNDLE.ends[0], BUNDLE.ends[1], Math.abs(across)));
  if (body < 0.015) return 0;
  const q = [x + 500 * slow[0]!, p[1] + 300 * slow[1]!, z + 300 * slow[2]!] as const;
  const read = (a: number, b: number, c: number, off: number): number => noiseAt(q[0] / a + off, q[1] / b + off, q[2] / c + off, 2) - 0.5;
  const v = 0.5 + 0.45 * read(1024, 512, 8192, 0) + 0.55 * read(512, 256, 4096, 0.15) + 0.6 * read(128, 128, 2048, 0.4) + 0.28 * read(32, 64, 512, 0.7);
  return body * smooth(0.42, 0.86, v + 0.1 * body - 0.03);
}
