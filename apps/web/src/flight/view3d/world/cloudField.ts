/**
 * Where the clouds are (brief 009, piece 1). Pure, no GPU. Drawing: the
 * flight model has no clouds, no wind and no water in its air.
 *
 * Two kinds:
 * - fair-weather cumulus, alone and in small groups, with flat bases between
 *   2500 and 3500 m, over less than 15 percent of the sky;
 * - thin wisps at the cruising height, between 9 and 11 km, that the
 *   aircraft flies through.
 *
 * They stand still in the world: there is no wind, and nothing here takes a
 * time. The field is a list of clouds made once from a fixed seed, over a
 * square of 131 km that repeats. It is baked into one texture that the
 * raymarched clouds and their shadows on the ground both read. The clouds
 * are drawn with their outlines moved aside by noise (`WARP_M` at most) and
 * worn away by it; their shadows have the outlines of the field.
 */

import { wrap, type V3 } from "../pose.ts";

/** The field repeats after this distance, along the route and across it, m. */
export const CLOUD_FIELD_M = 131072;
/** Texels of the field along a side: 128 m each. */
export const CLOUD_FIELD_SIZE = 1024;
/** Cumulus: the bases lie between these heights, m, and no cloud is taller than this. */
export const CUMULUS = { baseMin_m: 2500, baseMax_m: 3500, tallest_m: 1500 } as const;
/** The range of heights the bases and depths are coded in, in the texture. */
export const BASE_CODE = { from_m: 2400, span_m: 1200 } as const;
export const DEPTH_CODE_M = 1600;
/** Wisps: between these heights, m, one bundle of threads at most in each cell of the air: so long along the route and so long across it. */
export const WISPS = { from_m: 9000, to_m: 11000, cellX_m: 2048, cellZ_m: 8192 } as const;
/** The list is moved this far to the right of the route, so that the route goes through one of the clouds, 25 km along it. Drawing. */
const FIELD_ASIDE_M = 1705;
/** Cells of the field a side, each with one group of clouds at most. */
const CELLS = 24;

/** One heap of a cumulus: a dome over a circle. A cloud is a few of them, on one base. */
export interface Heap {
  /** In the field, m */
  readonly x: number;
  readonly z: number;
  readonly radius_m: number;
  /** 0 to 1: how high this heap reaches of the cloud's depth */
  readonly strength: number;
}

export interface Cumulus {
  readonly x: number;
  readonly z: number;
  readonly base_m: number;
  readonly depth_m: number;
  readonly heaps: readonly Heap[];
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

/** The cumulus of the field. */
export function cumulusList(): Cumulus[] {
  const rand = seeded(90210);
  const cell = CLOUD_FIELD_M / CELLS;
  const out: Cumulus[] = [];
  for (let j = 0; j < CELLS; j++) {
    for (let i = 0; i < CELLS; i++) {
      const draw = [rand(), rand(), rand(), rand(), rand(), rand()] as const;
      // Streets and gaps: a slow pattern over the field decides where there are more.
      const street = 0.5 + 0.5 * Math.sin((2 * Math.PI * (2 * i + 3 * j)) / CELLS + 0.8 * Math.sin((2 * Math.PI * 3 * i) / CELLS));
      const heapDraws: number[] = [];
      for (let k = 0; k < 49; k++) heapDraws.push(rand());
      if (draw[0] > 0.04 + 0.32 * street ** 1.5) continue;
      // A few large ones, and their small company.
      const size = 0.3 + 0.7 * draw[1] ** 1.5;
      const radius = 1480 * size;
      const x = (i + 0.15 + 0.7 * draw[2]) * cell;
      const z = wrap((j + 0.15 + 0.7 * draw[3]) * cell + FIELD_ASIDE_M, CLOUD_FIELD_M);
      // The bases of a region are at one level, within a few tens of metres; the level changes slowly over the field.
      const base = CUMULUS.baseMin_m + 250 + (CUMULUS.baseMax_m - CUMULUS.baseMin_m - 500) * (0.07 * draw[4] + 0.93 * (0.5 + 0.5 * Math.sin((2 * Math.PI * (i - j)) / CELLS)));
      const depth = Math.min(CUMULUS.tallest_m, (200 + 820 * size) * (0.75 + 0.45 * draw[5]));
      const heaps: Heap[] = [{ x, z, radius_m: radius * 0.6, strength: 0.92 }];
      const count = 7 + Math.floor(heapDraws[0]! * 5);
      for (let k = 0; k < count; k++) {
        const a = 2 * Math.PI * heapDraws[1 + 4 * k]!;
        const d = radius * (0.15 + 0.85 * heapDraws[2 + 4 * k]!);
        // The farther from the middle, the lower.
        heaps.push({ x: x + d * Math.cos(a) * 1.3, z: z + d * Math.sin(a) * 0.85, radius_m: radius * (0.2 + 0.26 * heapDraws[3 + 4 * k]!), strength: (0.62 + 0.38 * heapDraws[4 + 4 * k]!) * (1 - 0.42 * (d / radius)) });
      }
      out.push({ x, z, base_m: base, depth_m: depth, heaps });
    }
  }
  return out;
}

export interface CloudField {
  /** RGBA, 8 bits: how deep in the cloud this column is (0 outside), the cloud's depth, its base; alpha is not used */
  readonly data: Uint8Array;
  readonly size: number;
  readonly clouds: readonly Cumulus[];
}

/** Periodic distance along one axis of the field. */
const near = (d: number): number => d - CLOUD_FIELD_M * Math.round(d / CLOUD_FIELD_M);

let baked: CloudField | null = null;
/** The field, baked once. */
export function cloudField(): CloudField {
  if (baked) return baked;
  const size = CLOUD_FIELD_SIZE;
  const texel = CLOUD_FIELD_M / size;
  const column = new Float32Array(size * size);
  const data = new Uint8Array(size * size * 4);
  const clouds = cumulusList();
  const each = (x: number, z: number, r: number, f: (k: number, d: number) => void): void => {
    const i0 = Math.floor((x - r) / texel);
    const i1 = Math.ceil((x + r) / texel);
    const j0 = Math.floor((z - r) / texel);
    const j1 = Math.ceil((z + r) / texel);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const d = Math.hypot(near((i + 0.5) * texel - x), near((j + 0.5) * texel - z));
        if (d < r) f((((j % size) + size) % size) * size + (((i % size) + size) % size), d);
      }
  };
  for (const c of clouds) {
    for (const h of c.heaps) {
      each(h.x, h.z, h.radius_m, (k, d) => {
        const dome = h.strength * (1 - (d / h.radius_m) ** 2);
        // Heaps run into each other softly.
        column[k] = Math.min(1, Math.max(column[k]!, dome) + 0.16 * Math.min(column[k]!, dome));
      });
    }
  }
  // The base and the depth are known everywhere, as those of the nearest cloud: so they are never lost at a cloud's edge when the texture
  // is filtered, and a shadow looks for its cloud at the right height.
  const cell = CLOUD_FIELD_M / CELLS;
  const byCell: Cumulus[][] = Array.from({ length: CELLS * CELLS }, () => []);
  for (const c of clouds) byCell[Math.min(CELLS - 1, Math.floor(c.z / cell)) * CELLS + Math.min(CELLS - 1, Math.floor(c.x / cell))]!.push(c);
  const blocks = 4; // one answer for each square of 4 by 4 texels: all of it changes slowly
  for (let bj = 0; bj < size / blocks; bj++) {
    for (let bi = 0; bi < size / blocks; bi++) {
      const x = (bi + 0.5) * blocks * texel;
      const z = (bj + 0.5) * blocks * texel;
      const [ci, cj] = [Math.floor(x / cell), Math.floor(z / cell)];
      let best: Cumulus = clouds[0]!;
      let bestD = Number.POSITIVE_INFINITY;
      for (let q = -2; q <= 2; q++)
        for (let p = -2; p <= 2; p++)
          for (const c of byCell[((cj + q + CELLS) % CELLS) * CELLS + ((ci + p + CELLS) % CELLS)]!) {
            const d = Math.hypot(near(c.x - x), near(c.z - z));
            if (d < bestD) {
              bestD = d;
              best = c;
            }
          }
      const depth = Math.round((255 * best.depth_m) / DEPTH_CODE_M);
      const base = Math.round((255 * (best.base_m - BASE_CODE.from_m)) / BASE_CODE.span_m);
      for (let q = 0; q < blocks; q++)
        for (let p = 0; p < blocks; p++) {
          const k = 4 * ((bj * blocks + q) * size + bi * blocks + p);
          data[k + 1] = depth;
          data[k + 2] = base;
          data[k + 3] = 255;
        }
    }
  }
  for (let k = 0; k < size * size; k++) data[4 * k] = Math.round(255 * column[k]!);
  baked = { data, size, clouds };
  return baked;
}

/** A place in the field, for a world position: what the shaders are given is this, whatever the origin of the frame they draw in. */
export function fieldPlace(world_x: number, world_z: number): readonly [number, number] {
  return [wrap(world_x, CLOUD_FIELD_M), wrap(world_z, CLOUD_FIELD_M)];
}

/** What the clouds' shader is given of an eye: its place in the field, and its height. `eye` is in the frame whose origin is `origin`. */
export function seenFrom(origin: V3, eye: V3): V3 {
  const [x, z] = fieldPlace(origin[0] + eye[0], origin[2] + eye[2]);
  return [x, origin[1] + eye[1], z];
}

/** The field at a world position: how deep in a cloud's column, and the cloud's base and depth there. Filtered as the GPU filters it. */
export function fieldAt(world_x: number, world_z: number): { column: number; base_m: number; depth_m: number } {
  const f = cloudField();
  const [x, z] = fieldPlace(world_x, world_z);
  const u = (x / CLOUD_FIELD_M) * f.size - 0.5;
  const v = (z / CLOUD_FIELD_M) * f.size - 0.5;
  const [i, j] = [Math.floor(u), Math.floor(v)];
  const [a, b] = [u - i, v - j];
  const at = (p: number, q: number, c: number): number => f.data[4 * ((((q % f.size) + f.size) % f.size) * f.size + (((p % f.size) + f.size) % f.size)) + c]! / 255;
  const mix = (c: number): number => (at(i, j, c) * (1 - a) + at(i + 1, j, c) * a) * (1 - b) + (at(i, j + 1, c) * (1 - a) + at(i + 1, j + 1, c) * a) * b;
  return { column: mix(0), depth_m: mix(1) * DEPTH_CODE_M, base_m: BASE_CODE.from_m + mix(2) * BASE_CODE.span_m };
}

/** The shape of a dome: a column this deep in the cloud reaches this height, as a share of the cloud's depth, raised to this power. */
export const DOME = 1.7;
/**
 * What the noise leaves of a column is never more than its dome, and nothing
 * below this share of it: the cloud that is drawn lies inside the field.
 */
export const COLUMN_FLOOR = 0.05;

/** True if a point of the air is inside the domes of the field. The cloud that is drawn is these, worn away by noise. */
export function insideDome(p: V3): boolean {
  if (p[1] < CUMULUS.baseMin_m || p[1] > CUMULUS.baseMax_m + CUMULUS.tallest_m) return false;
  const f = fieldAt(p[0], p[2]);
  if (f.column <= COLUMN_FLOOR) return false;
  const h = (p[1] - f.base_m) / Math.max(f.depth_m, 1);
  return h > 0 && h < 1 && f.column > h ** DOME;
}

/**
 * The outlines of the field are drawn moved aside by noise, never by more
 * than this, so they do not show the circles they are made of; and a base is
 * moved up or down by no more than that, m.
 */
export const WARP_M = 170;
export const WARP_BASE_M = 40;

let nearColumns: Uint8Array | null = null;
/** For each texel of the field, whether any texel that its drawing may be moved from has cloud in it. */
function mayHaveColumn(): Uint8Array {
  if (nearColumns) return nearColumns;
  const f = cloudField();
  const texel = CLOUD_FIELD_M / f.size;
  // One texel more on each side: the texture is read between four of them.
  const r = Math.ceil(WARP_M / texel) + 1;
  const out = new Uint8Array(f.size * f.size);
  for (let j = 0; j < f.size; j++)
    for (let i = 0; i < f.size; i++) {
      if (f.data[4 * (j * f.size + i)]! / 255 <= COLUMN_FLOOR) continue;
      for (let q = -r; q <= r; q++) for (let p = -r; p <= r; p++) out[((j + q + f.size) % f.size) * f.size + ((i + p + f.size) % f.size)] = 1;
    }
  nearColumns = out;
  return out;
}

const OFFSETS: readonly (readonly [number, number])[] = [[0, 0], ...[0, 1, 2, 3, 4, 5, 6, 7].map((k) => [WARP_M * Math.cos((k * Math.PI) / 4), WARP_M * Math.sin((k * Math.PI) / 4)] as const)];

/** Whether a point may have cloud in it as it is drawn: inside a dome, or inside one once the point is moved as far as its drawing may be. */
export function mayBeCloud(p: V3): boolean {
  const f = cloudField();
  const [x, z] = fieldPlace(p[0], p[2]);
  const texel = CLOUD_FIELD_M / f.size;
  if (!mayHaveColumn()[(Math.floor(z / texel) % f.size) * f.size + (Math.floor(x / texel) % f.size)]) return false;
  for (const up of [0, WARP_BASE_M, -WARP_BASE_M]) for (const [dx, dz] of OFFSETS) if (insideDome([p[0] + dx, p[1] + up, p[2] + dz])) return true;
  return false;
}

/** Share of the ground that may have cloud over it, seen from straight above: never less than what is drawn. */
export function planCover(): number {
  const f = cloudField();
  const texel = CLOUD_FIELD_M / f.size;
  let n = 0;
  for (let j = 0; j < f.size; j += 2)
    for (let i = 0; i < f.size; i += 2) {
      const [x, z] = [(i + 0.5) * texel, (j + 0.5) * texel];
      if (mayHaveColumn()[j * f.size + i] && OFFSETS.some(([dx, dz]) => fieldAt(x + dx, z + dz).column > COLUMN_FLOOR)) n++;
    }
  return (4 * n) / (f.size * f.size);
}

/** Share of the sky the clouds may cover, seen from a place on the ground: every direction more than `lowest` above the horizon counts by its solid angle. */
export function skyCover(x_m: number, z_m: number, lowest = (10 * Math.PI) / 180): number {
  let hit = 0;
  let all = 0;
  const rings = 24;
  for (let i = 0; i < rings; i++) {
    // Even steps in the sine of the elevation: equal solid angles.
    const s = Math.sin(lowest) + ((i + 0.5) / rings) * (1 - Math.sin(lowest));
    const c = Math.sqrt(1 - s * s);
    for (let k = 0; k < 48; k++) {
      const a = (2 * Math.PI * (k + 0.5)) / 48;
      const d: V3 = [c * Math.cos(a), s, c * Math.sin(a)];
      let inside = false;
      for (let y = CUMULUS.baseMin_m + 40; y < CUMULUS.baseMax_m + CUMULUS.tallest_m && !inside; y += 90) inside = mayBeCloud([x_m + (d[0] * y) / s, y, z_m + (d[2] * y) / s]);
      all++;
      if (inside) hit++;
    }
  }
  return hit / all;
}

/** Where the sunlight that reaches a point went through the air at a height: the point moved up towards the sun. */
export function towardsSun(p: V3, height_m: number, sun: V3): V3 {
  const up = height_m - p[1];
  return [p[0] + (sun[0] / sun[1]) * up, height_m, p[2] + (sun[2] / sun[1]) * up];
}

/** How far into a cloud's depth its shadow is looked up, and the shares of a column at which the shadow starts and is whole. The ground shader uses the same. */
export const SHADOW = { into: 0.15, from: 0.12, to: 0.7, most: 0.58 } as const;

/**
 * How much of the sun a cloud takes from a point, 0 to `SHADOW.most`: the
 * column of cloud the sunlight came through. The same rule as the ground's
 * shader, without the raggedness it adds to the edge.
 */
export function cloudShadow(p: V3, sun: V3): number {
  const first = towardsSun(p, (CUMULUS.baseMin_m + CUMULUS.baseMax_m) / 2, sun);
  const f = fieldAt(first[0], first[2]);
  const level = f.base_m + SHADOW.into * f.depth_m;
  if (p[1] >= level) return 0;
  const at = towardsSun(p, level, sun);
  const c = fieldAt(at[0], at[2]).column;
  const t = Math.min(1, Math.max(0, (c - SHADOW.from) / (SHADOW.to - SHADOW.from)));
  return SHADOW.most * t * t * (3 - 2 * t);
}

/** Texels of the noise the clouds are worn with, along a side of its cube. */
export const NOISE_SIZE = 64;

/**
 * The noise the clouds are worn with: a cube that repeats, RGBA in 8 bits.
 * Red: heaps on heaps (cell noise over gradient noise). Green: finer heaps.
 * Blue: gradient noise alone, for the wisps. Alpha: cell noise, finest.
 */
export function cloudNoise(): Uint8Array {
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
