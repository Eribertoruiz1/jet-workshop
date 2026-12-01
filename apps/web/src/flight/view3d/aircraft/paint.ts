/**
 * The aircraft's finish, painted by code onto canvases: polished aluminium
 * in panels that reflect a little differently, discreet panel lines, a matte
 * black anti-glare panel ahead of the canopy, one orange band on the fin and
 * the wing tips, and the invented registration on the fin (brief 008).
 * No texture comes from anywhere else. Browser only: it needs a canvas.
 *
 * Each surface gets three maps: colour; one with roughness in green and
 * metalness in blue (the layout three.js reads) and, in red, how much of the
 * light the sheet spreads widely (model.ts, `HAZE`); and the relief of the sheet,
 * a normal map: each panel a little bulged between its frames and a little
 * tilted, as riveted sheet is, and a fine step at each seam. The slopes are
 * tenths of a degree: more than that and the metal turns into crumpled foil. Coordinates are
 * fractions of each part (station and angle on the body, chord and span on
 * the wing and the fin), so one set of maps serves every size of aircraft.
 */

import { CanvasTexture, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, SRGBColorSpace, type Texture } from "three";
import { DRESSING, REGISTRATION } from "./proportions.ts";

export interface PaintColours {
  readonly aluminium: string;
  readonly antiglare: string;
  readonly testOrange: string;
}

export interface SurfaceMaps {
  readonly colour: Texture;
  readonly surface: Texture;
  readonly relief: Texture;
}

export interface Paint {
  readonly body: SurfaceMaps;
  readonly wing: SurfaceMaps;
  readonly fin: SurfaceMaps;
  dispose(): void;
}

/** Roughness of the bare panels (brief 008: "de 0.25 a 0.45"). */
export const PANEL_ROUGHNESS = [0.25, 0.45] as const;
const PAINT_ROUGHNESS = 0.62;
const MATTE_ROUGHNESS = 0.92;

/** A small seeded generator (mulberry32): the same panels every time. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Layer {
  readonly colour: CanvasRenderingContext2D;
  readonly surface: CanvasRenderingContext2D;
  readonly w: number;
  readonly h: number;
}

function layer(w: number, h: number): Layer {
  const make = (): CanvasRenderingContext2D => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    if (!ctx) throw new Error("no 2D canvas for the aircraft's paint");
    return ctx;
  };
  return { colour: make(), surface: make(), w, h };
}

const surfaceStyle = (roughness: number, metalness: number, haze = 0.45): string => `rgb(${Math.round(haze * 255)}, ${Math.round(roughness * 255)}, ${Math.round(metalness * 255)})`;

function hexToRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Bare metal in panels: a grid of cells, each with its own slight tint and roughness. `xs` and `ys` are fractions, sorted, from 0 to 1. */
function panels(l: Layer, xs: readonly number[], ys: readonly number[], base: string, rand: () => number, rough: readonly [number, number] = PANEL_ROUGHNESS, haze: readonly [number, number] = [0.24, 0.5]): void {
  const [r, g, b] = hexToRgb(base);
  for (let i = 0; i + 1 < xs.length; i++) {
    for (let j = 0; j + 1 < ys.length; j++) {
      const x = xs[i]! * l.w;
      const y = ys[j]! * l.h;
      const w = (xs[i + 1]! - xs[i]!) * l.w;
      const h = (ys[j + 1]! - ys[j]!) * l.h;
      const shade = 0.955 + 0.045 * rand();
      const warm = (rand() - 0.5) * 0.012;
      l.colour.fillStyle = `rgb(${Math.round(r * shade * (1 + warm))}, ${Math.round(g * shade)}, ${Math.round(b * shade * (1 - warm))})`;
      l.colour.fillRect(x, y, w + 1, h + 1);
      // Most panels near the middle of the range, a few at its ends: neighbours differ, but the skin does not turn into a quilt.
      const value = rough[0] + (rough[1] - rough[0]) * ((rand() + rand() + rand()) / 3);
      l.surface.fillStyle = surfaceStyle(value, 1, haze[0] + (haze[1] - haze[0]) * ((rand() + rand()) / 2));
      l.surface.fillRect(x, y, w + 1, h + 1);
    }
  }
}

/** Fine streaks along the airflow: the metal is rolled and polished, not a mirror. */
function streaks(l: Layer, rand: () => number, count: number, alongX: boolean): void {
  for (let i = 0; i < count; i++) {
    const a = 0.03 + 0.09 * rand();
    const light = rand() > 0.5;
    l.surface.fillStyle = light ? `rgba(235, 140, 255, ${a})` : `rgba(30, 45, 255, ${a})`;
    l.colour.fillStyle = light ? `rgba(255, 255, 255, ${a * 0.5})` : `rgba(120, 124, 128, ${a * 0.5})`;
    if (alongX) {
      const y = rand() * l.h;
      const x = rand() * l.w;
      const len = (0.05 + 0.3 * rand()) * l.w;
      const t = 1 + 2 * rand();
      l.surface.fillRect(x, y, len, t);
      l.colour.fillRect(x, y, len, t);
    } else {
      const x = rand() * l.w;
      const y = rand() * l.h;
      const len = (0.05 + 0.3 * rand()) * l.h;
      const t = 1 + 2 * rand();
      l.surface.fillRect(x, y, t, len);
      l.colour.fillRect(x, y, t, len);
    }
  }
}

/** Panel lines: thin, dark and a little rough. Segments in fractions: [x0, y0, x1, y1]. */
function lines(l: Layer, segments: readonly (readonly [number, number, number, number])[], width: number, alpha: number): void {
  for (const ctx of [l.colour, l.surface]) {
    ctx.lineCap = "butt";
    ctx.lineWidth = width;
    ctx.strokeStyle = ctx === l.colour ? `rgba(52, 56, 60, ${alpha})` : `rgba(140, 190, 150, ${Math.min(1, alpha * 1.4)})`;
    ctx.beginPath();
    for (const [x0, y0, x1, y1] of segments) {
      ctx.moveTo(x0 * l.w, y0 * l.h);
      ctx.lineTo(x1 * l.w, y1 * l.h);
    }
    ctx.stroke();
  }
}

/** Rows of fasteners along a line, as faint dots. */
function fasteners(l: Layer, segments: readonly (readonly [number, number, number, number])[], pitchPx: number, offsetPx: number): void {
  l.colour.fillStyle = "rgba(70, 74, 78, 0.32)";
  l.surface.fillStyle = "rgba(140, 170, 200, 0.5)";
  for (const [x0, y0, x1, y1] of segments) {
    const dx = (x1 - x0) * l.w;
    const dy = (y1 - y0) * l.h;
    const len = Math.hypot(dx, dy);
    if (len < 1) continue;
    const nx = -dy / len;
    const ny = dx / len;
    for (let s = pitchPx / 2; s < len; s += pitchPx) {
      for (const side of [-1, 1]) {
        const x = x0 * l.w + (dx * s) / len + nx * offsetPx * side;
        const y = y0 * l.h + (dy * s) / len + ny * offsetPx * side;
        l.colour.fillRect(x - 0.9, y - 0.9, 1.8, 1.8);
        l.surface.fillRect(x - 0.9, y - 0.9, 1.8, 1.8);
      }
    }
  }
}

/** A painted area: a polygon in fractions, in a flat colour, not metal. */
function painted(l: Layer, polygon: readonly (readonly [number, number])[], colour: string, roughness: number): void {
  for (const ctx of [l.colour, l.surface]) {
    ctx.fillStyle = ctx === l.colour ? colour : surfaceStyle(roughness, 0);
    ctx.beginPath();
    polygon.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x * l.w, y * l.h) : ctx.lineTo(x * l.w, y * l.h)));
    ctx.closePath();
    ctx.fill();
  }
}

/** How a sheet is bent. Slopes in degrees; drawing, set by eye within what riveted sheet does. */
export const RELIEF = {
  /** Greatest slope of a panel's bulge, at its edges; each panel takes a share of it, out or in */
  bulgeDeg: 1,
  /** Tilt of a whole panel against its neighbours */
  tiltDeg: 0.45,
  /** Long, shallow waves over the whole surface */
  waveDeg: 0.22,
  /** The step at a seam, over a pixel or two */
  seamDeg: 2.4,
} as const;

/** Smooth noise on a small lattice, -1 to 1, with a fixed seed. */
function waves(rand: () => number, nx: number, ny: number): (u: number, v: number) => number {
  const g: number[] = [];
  for (let i = 0; i < (nx + 1) * (ny + 1); i++) g.push(2 * rand() - 1);
  const s = (t: number): number => t * t * (3 - 2 * t);
  return (u, v) => {
    const x = Math.min(nx - 1e-6, Math.max(0, u * nx));
    const y = Math.min(ny - 1e-6, Math.max(0, v * ny));
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const [a, b] = [s(x - i), s(y - j)];
    const at = (p: number, q: number): number => g[q * (nx + 1) + p]!;
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
}

/**
 * The relief of a sheet in panels, as a normal map. `us` and `vs` are the seams (fractions, sorted, from 0 to 1); `strength` scales the
 * slopes. Seams in `seamU` and `seamV` show a step; the others are frames under a sheet that runs over them.
 */
function relief(w: number, h: number, us: readonly number[], vs: readonly number[], seamU: readonly number[], seamV: readonly number[], rand: () => number, strength: number, anisotropy: number, wrapV: boolean): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no 2D canvas for the aircraft's paint");
  const image = ctx.createImageData(w, h);
  const D = Math.PI / 180;
  const panels: { bu: number; bv: number; tu: number; tv: number }[][] = us.slice(0, -1).map(() =>
    vs.slice(0, -1).map(() => {
      const out = rand() < 0.72 ? 1 : -1;
      const k = out * (0.35 + 0.65 * rand()) * RELIEF.bulgeDeg * D * strength;
      return { bu: k, bv: k * (0.6 + 0.4 * rand()), tu: (2 * rand() - 1) * RELIEF.tiltDeg * D * strength, tv: (2 * rand() - 1) * RELIEF.tiltDeg * D * strength };
    }),
  );
  const waveU = waves(rand, 7, 9);
  const waveV = waves(rand, 7, 9);
  const find = (list: readonly number[], x: number): number => {
    let i = 0;
    while (i + 2 < list.length && x >= list[i + 1]!) i++;
    return i;
  };
  const step = (seams: readonly number[], x: number, size: number): number => {
    for (const s of seams) {
      const d = (x - s) * size;
      if (Math.abs(d) < 2) return Math.sign(d || 1) * (1 - Math.abs(Math.abs(d) - 0.8) / 1.2);
    }
    return 0;
  };
  const rows = Array.from({ length: w }, (_, x) => {
    const u = (x + 0.5) / w;
    const i = find(us, u);
    return { u, i, a: (u - us[i]!) / (us[i + 1]! - us[i]!), seam: step(seamU, u, w) };
  });
  for (let y = 0; y < h; y++) {
    const v = 1 - (y + 0.5) / h;
    const j = find(vs, v);
    const b = (v - vs[j]!) / (vs[j + 1]! - vs[j]!);
    const seamHere = step(seamV, v, h);
    for (let x = 0; x < w; x++) {
      const r = rows[x]!;
      const p = panels[r.i]![j]!;
      const su = p.tu + p.bu * Math.cos(Math.PI * r.a) * Math.sin(Math.PI * b) + waveU(r.u, v) * RELIEF.waveDeg * D * strength + r.seam * RELIEF.seamDeg * D * strength;
      const sv = p.tv + p.bv * Math.cos(Math.PI * b) * Math.sin(Math.PI * r.a) + waveV(r.u, v) * RELIEF.waveDeg * D * strength + seamHere * RELIEF.seamDeg * D * strength;
      const k = 4 * (y * w + x);
      // Eight bits hold a slope of a quarter of a degree: a fixed, fine dither keeps the gentle ones from stepping.
      const dither = ((x * 7 + y * 13) % 16) / 16 - 0.47;
      image.data[k] = Math.round(127.5 - 127.5 * su + dither);
      image.data[k + 1] = Math.round(127.5 - 127.5 * sv + dither);
      image.data[k + 2] = 255;
      image.data[k + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const t = new CanvasTexture(canvas);
  t.colorSpace = NoColorSpace;
  t.anisotropy = anisotropy;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  if (wrapV) t.wrapT = RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

function toMaps(l: Layer, reliefMap: Texture, anisotropy: number, wrapV: boolean): SurfaceMaps {
  const make = (ctx: CanvasRenderingContext2D, srgb: boolean): Texture => {
    const t = new CanvasTexture(ctx.canvas);
    t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
    t.anisotropy = anisotropy;
    t.minFilter = LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    if (wrapV) t.wrapT = RepeatWrapping;
    t.needsUpdate = true;
    return t;
  };
  return { colour: make(l.colour, true), surface: make(l.surface, false), relief: reliefMap };
}

/** Canvas rows run down; texture v runs up. A fraction of v as a fraction of the canvas height. */
const row = (v: number): number => 1 - v;

/** The body's frames (stations) and seams (angles), as fractions. */
const BODY_FRAMES = [0, 0.035, 0.09, 0.14, 0.2, 0.265, 0.335, 0.4, 0.47, 0.54, 0.61, 0.68, 0.75, 0.82, 0.89, 0.94, 0.98, 1] as const;
const BODY_SEAMS = [0, 0.0625, 0.1875, 0.3125, 0.4375, 0.5625, 0.6875, 0.8125, 0.9375, 1] as const;

function paintBody(c: PaintColours): Layer {
  const l = layer(2048, 1024);
  const rand = seeded(52);
  const frames = BODY_FRAMES;
  const seams = BODY_SEAMS;
  panels(l, frames, seams, c.aluminium, rand);
  streaks(l, rand, 900, true);
  const segs: [number, number, number, number][] = [];
  for (const x of frames.slice(1, -1)) segs.push([x, 0, x, 1]);
  for (const y of seams.slice(1, -1)) segs.push([0.035, y, 1, y]);
  lines(l, segs, 1.6, 0.5);
  fasteners(l, segs, 13, 4);
  // Access panels, on the sides and below: closed outlines with their fasteners.
  const hatches: [number, number, number, number][] = [
    [0.105, 0.2, 0.03, 0.05],
    [0.105, 0.75, 0.03, 0.05],
    [0.43, 0.085, 0.05, 0.06],
    [0.56, 0.86, 0.045, 0.05],
    [0.56, 0.09, 0.045, 0.05],
    [0.71, 0.2, 0.05, 0.07],
    [0.71, 0.73, 0.05, 0.07],
    [0.84, 0.3, 0.035, 0.05],
    [0.84, 0.65, 0.035, 0.05],
  ];
  for (const [x, y, w, h] of hatches) {
    const box: [number, number, number, number][] = [
      [x, y, x + w, y],
      [x + w, y, x + w, y + h],
      [x + w, y + h, x, y + h],
      [x, y + h, x, y],
    ];
    lines(l, box, 1.4, 0.5);
    fasteners(l, box, 9, 2.5);
  }
  // Heat on the metal ahead of the nozzle: darker and browner towards the end of the body.
  const heat = l.colour.createLinearGradient(0.9 * l.w, 0, l.w, 0);
  heat.addColorStop(0, "rgba(120, 96, 70, 0)");
  heat.addColorStop(1, "rgba(104, 84, 64, 0.5)");
  l.colour.fillStyle = heat;
  l.colour.fillRect(0.9 * l.w, 0, 0.1 * l.w, l.h);
  // The anti-glare panel: on top of the nose, from near the tip to the windscreen, wider towards the canopy.
  const a = DRESSING.antiglare;
  const wide = a.halfAngleDeg / 360;
  const end = DRESSING.canopy.start_L + 0.03;
  painted(
    l,
    [
      [a.start_L, row(0.5 - 0.55 * wide)],
      [end, row(0.5 - wide)],
      [end, row(0.5 + wide)],
      [a.start_L, row(0.5 + 0.55 * wide)],
    ],
    c.antiglare,
    MATTE_ROUGHNESS,
  );
  return l;
}

/** The wing's seams along the chord, its ribs along the span (tip to tip), and the frames under its sheets, closer together. */
const WING_CHORDS = [0, 0.07, 0.25, 0.45, 0.7, 1] as const;
const WING_RIBS = Array.from({ length: 11 }, (_, i) => i / 10);
const WING_STRINGERS = [0, 0.07, 0.16, 0.25, 0.35, 0.45, 0.575, 0.7, 0.85, 1] as const;
const WING_FRAMES = Array.from({ length: 33 }, (_, i) => i / 32);

/**
 * The wing's sheets: from and to along the chord and along each half span (root 0, tip 1), how much darker (negative: lighter), the
 * roughness the sheet leans to, or null, and its haze. Long sheets of different stock, as a wing is skinned, not a quilt: the leading
 * edge is polished bright; the flap and the aileron are of thinner, duller sheet. Drawing, set by eye.
 */
const WING_SHEETS: readonly { readonly chord: readonly [number, number]; readonly span: readonly [number, number]; readonly darker: number; readonly roughness: number | null; readonly haze: number }[] = [
  { chord: [0, 0.07], span: [0, 1], darker: -0.06, roughness: 0.2, haze: 0.12 },
  { chord: [0.07, 0.25], span: [0, 0.6], darker: 0, roughness: 0.25, haze: 0.28 },
  { chord: [0.07, 0.25], span: [0.6, 1], darker: 0.02, roughness: 0.3, haze: 0.66 },
  { chord: [0.25, 0.45], span: [0, 0.4], darker: -0.05, roughness: 0.27, haze: 0.62 },
  { chord: [0.25, 0.45], span: [0.4, 1], darker: -0.02, roughness: 0.24, haze: 0.2 },
  { chord: [0.45, 0.7], span: [0, 0.8], darker: 0, roughness: 0.28, haze: 0.5 },
  { chord: [0.45, 0.7], span: [0.8, 1], darker: -0.04, roughness: 0.26, haze: 0.24 },
  { chord: [0.7, 1], span: [0, 0.56], darker: 0.05, roughness: 0.33, haze: 0.36 },
  { chord: [0.7, 1], span: [0.56, 1], darker: 0.02, roughness: 0.28, haze: 0.72 },
];

function paintWing(c: PaintColours): Layer {
  const l = layer(1024, 2048);
  const rand = seeded(1952);
  const chords = WING_CHORDS;
  const ribs = WING_RIBS;
  panels(l, chords, ribs, c.aluminium, rand, [0.25, 0.38], [0.3, 0.55]);
  for (const s of WING_SHEETS) {
    for (const side of [1, -1]) {
      const [va, vb] = [row(0.5 + (side * s.span[0]) / 2), row(0.5 + (side * s.span[1]) / 2)];
      const box = [s.chord[0] * l.w, Math.min(va, vb) * l.h, (s.chord[1] - s.chord[0]) * l.w, Math.abs(vb - va) * l.h] as const;
      l.colour.fillStyle = s.darker >= 0 ? `rgba(0, 0, 0, ${s.darker})` : `rgba(255, 255, 255, ${-s.darker})`;
      l.colour.fillRect(...box);
      l.surface.fillStyle = `rgba(${Math.round(s.haze * 255)}, ${Math.round((s.roughness ?? 0.33) * 255)}, 255, 0.8)`;
      l.surface.fillRect(...box);
    }
  }
  // Where the wing meets the body it sees less of the sky.
  for (const side of [1, -1]) {
    const shade = l.colour.createLinearGradient(0, row(0.5) * l.h, 0, row(0.5 + side * 0.075) * l.h);
    shade.addColorStop(0, "rgba(20, 22, 26, 0.42)");
    shade.addColorStop(0.6, "rgba(20, 22, 26, 0.3)");
    shade.addColorStop(1, "rgba(20, 22, 26, 0)");
    l.colour.fillStyle = shade;
    l.colour.fillRect(0, side > 0 ? row(0.575) * l.h : row(0.5) * l.h, l.w, 0.075 * l.h);
  }
  // What the air has drawn back over the years: streaks from the seams, along the chord.
  for (let i = 0; i < 260; i++) {
    const x = [0.07, 0.25, 0.45, 0.7][Math.floor(rand() * 4)]! * l.w;
    const y = rand() * l.h;
    const len = (0.06 + 0.2 * rand()) * l.w;
    const a = 0.04 + 0.09 * rand();
    const wide = 2 + 6 * rand();
    for (const ctx of [l.colour, l.surface]) {
      const g = ctx.createLinearGradient(x, 0, x + len, 0);
      g.addColorStop(0, ctx === l.colour ? `rgba(60, 58, 54, ${a})` : `rgba(200, 120, 250, ${a * 2.4})`);
      g.addColorStop(1, ctx === l.colour ? "rgba(60, 58, 54, 0)" : "rgba(200, 120, 250, 0)");
      ctx.fillStyle = g;
      ctx.fillRect(x, y, len, wide);
    }
  }
  streaks(l, rand, 700, true);
  const segs: [number, number, number, number][] = [];
  for (const x of chords.slice(1, -1)) segs.push([x, 0, x, 1]);
  for (const y of ribs.slice(1, -1)) segs.push([0, y, 0.7, y]);
  lines(l, segs, 1.5, 0.45);
  fasteners(l, segs, 12, 3.5);
  // Control surfaces behind 70 percent of the chord: an inboard flap and an outboard aileron on each half. Their gaps are a little wider and darker.
  const gaps: [number, number, number, number][] = [[0.7, 0, 0.7, 1]];
  for (const eta of [0.14, 0.55, 0.57, 0.93]) {
    for (const side of [-1, 1]) gaps.push([0.7, row(0.5 + (side * eta) / 2), 1, row(0.5 + (side * eta) / 2)]);
  }
  lines(l, gaps, 2.6, 0.7);
  // Orange tips.
  const tip = DRESSING.wingTip.band / 2;
  for (const [v0, v1] of [
    [0, tip],
    [1 - tip, 1],
  ] as const) {
    painted(
      l,
      [
        [0, row(v0)],
        [1, row(v0)],
        [1, row(v1)],
        [0, row(v1)],
      ],
      c.testOrange,
      PAINT_ROUGHNESS,
    );
  }
  return l;
}

/**
 * The fin: its left side on the left half of the map (leading edge at u = 0,
 * trailing edge at 0.5) and its right side on the right half (trailing edge
 * at 0.5, leading edge at 1), so the registration reads from left to right
 * on both. `fineness` is the body's length over its diameter.
 */
function paintFin(c: PaintColours, fineness: number): Layer {
  const l = layer(1024, 1024);
  const rand = seeded(7);
  const f = DRESSING.fin;
  const chordStations = [0, 0.1, 0.4, 0.68, 1];
  const half = (side: 0 | 1, x: number): number => (side === 0 ? x * 0.5 : 1 - x * 0.5);
  const heights: number[] = [];
  for (let i = 0; i <= 8; i++) heights.push(i / 8);
  for (const side of [0, 1] as const) {
    const xs = chordStations.map((x) => half(side, x)).sort((a, b) => a - b);
    panels(l, xs, heights, c.aluminium, rand);
  }
  streaks(l, rand, 300, true);
  const segs: [number, number, number, number][] = [];
  for (const side of [0, 1] as const) {
    for (const x of chordStations.slice(1, -1)) segs.push([half(side, x), 0, half(side, x), 1]);
    for (const y of heights.slice(1, -1)) segs.push([half(side, 0), y, half(side, 0.68), y]);
  }
  lines(l, segs, 1.5, 0.45);
  fasteners(l, segs, 11, 3.5);
  // The rudder's hinge line.
  lines(
    l,
    ([0, 1] as const).map((side) => [half(side, 0.68), 0, half(side, 0.68), 1] as [number, number, number, number]),
    2.6,
    0.7,
  );
  // The orange band, the same on both sides.
  painted(
    l,
    [
      [0, row(f.band[0])],
      [1, row(f.band[0])],
      [1, row(f.band[1])],
      [0, row(f.band[1])],
    ],
    c.testOrange,
    PAINT_ROUGHNESS,
  );
  // The registration. The map is in chord and height fractions, and the fin is swept and tapered: the letters are drawn through the
  // local map from metres on the fin to pixels, so they stand upright on the aircraft.
  const height = f.height_D / fineness; // in body lengths
  const chordAt = (v: number): number => f.rootChord_L + (f.tipChord_L - f.rootChord_L) * v;
  const [v0, u0] = f.registrationAt;
  const c0 = chordAt(v0);
  const slope = Math.tan((f.sweepDeg * Math.PI) / 180) + (u0 * (f.tipChord_L - f.rootChord_L)) / height;
  const letter = 0.2 * height; // letter height, in body lengths
  const fontPx = 100;
  const s = letter / (0.72 * fontPx); // body lengths per font pixel (capitals are about 0.72 of the font size)
  for (const ctx of [l.colour, l.surface]) {
    for (const side of [0, 1] as const) {
      const lean = side === 0 ? -1 : 1;
      ctx.save();
      // x on the map per body length along the reading direction, and per body length of height.
      const ax = (0.5 * l.w) / c0;
      const cx = (lean * 0.5 * l.w * slope) / c0;
      const dy = -l.h / height;
      ctx.setTransform(ax * s, 0, -cx * s, -dy * s, half(side, u0) * l.w, row(v0) * l.h);
      ctx.font = `700 ${fontPx}px "B612", sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = ctx === l.colour ? c.antiglare : surfaceStyle(PAINT_ROUGHNESS, 0);
      ctx.fillText(REGISTRATION, 0, 0);
      ctx.restore();
    }
  }
  return l;
}

/** Waits for the page's typeface, so the registration is drawn with it. */
export async function paintReady(): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return;
  try {
    await document.fonts.load('700 100px "B612"');
  } catch {
    // Without the typeface the registration is drawn with the browser's sans-serif.
  }
}

export function createPaint(colours: PaintColours, fineness: number, anisotropy: number): Paint {
  const finChords = [0, 0.05, 0.12, 0.2, 0.27, 0.34, 0.42, 0.5];
  const finU = [...finChords, ...finChords.slice(0, -1).reverse().map((x) => 1 - x)];
  const body = toMaps(paintBody(colours), relief(2048, 1024, BODY_FRAMES, BODY_SEAMS, BODY_FRAMES.slice(1, -1), BODY_SEAMS.slice(1, -1), seeded(152), 0.7, anisotropy, true), anisotropy, true);
  const wing = toMaps(paintWing(colours), relief(1024, 2048, WING_STRINGERS, WING_FRAMES, [0.07, 0.25, 0.45, 0.7], WING_RIBS.slice(1, -1), seeded(2052), 1, anisotropy, false), anisotropy, false);
  const fin = toMaps(paintFin(colours, fineness), relief(1024, 1024, finU, Array.from({ length: 9 }, (_, i) => i / 8), [0.05, 0.2, 0.34, 0.66, 0.8, 0.95], [], seeded(107), 0.8, anisotropy, false), anisotropy, false);
  return {
    body,
    wing,
    fin,
    dispose() {
      for (const m of [body, wing, fin]) {
        m.colour.dispose();
        m.surface.dispose();
        m.relief.dispose();
      }
    },
  };
}
