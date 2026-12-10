/**
 * The control towers and the hangars, drawn: simple shapes at full scale, in
 * concrete, sheet and glass (brief 009, piece 4). No lettering, no flags.
 * Drawing: see `site.ts`.
 *
 * The geometry is plain arrays, built once. One shader paints it, with the
 * same sun, the same light of the sky and the same air in between as the
 * ground (atmosphere.ts), so a building far away sinks into the haze with
 * the desert it stands on. Where one building shades another, or a roof the
 * wall under it, the shader asks the boxes of `site.ts`.
 */

import { BufferAttribute, BufferGeometry, Color, FrontSide, Group, Mesh, ShaderMaterial, Vector3 } from "three";
import type { V3 } from "../pose.ts";
import { ATMOSPHERE_GLSL, skyIrradiance } from "./atmosphere.ts";
import type { RunwayBox } from "./layout.ts";
import { CONTROL_TOWER, HANGARS, MAX_SITE_BOXES, POLES, hangarPoint, siteBoxes, type HangarSite, type SolidBox } from "./site.ts";

/** What a surface is made of. */
export const SURFACE = { concrete: 0, sheet: 1, roof: 2, glass: 3, dark: 4, door: 5, rail: 6, wood: 7 } as const;
type Surface = (typeof SURFACE)[keyof typeof SURFACE];

export interface BuildingArrays {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  /** Direction of u along the surface, where the ribs of the sheet run across */
  readonly tangents: Float32Array;
  /** u and v along the surface, m, and what it is made of */
  readonly surface: Float32Array;
  readonly indices: Uint32Array;
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const dist = (a: V3, b: V3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

class Builder {
  private readonly p: number[] = [];
  private readonly n: number[] = [];
  private readonly t: number[] = [];
  private readonly s: number[] = [];
  private readonly i: number[] = [];

  /** A flat quad, its corners in order around it; `a` to `b` is u. It faces away from `inside`, or along `normals` where the surface is curved. */
  quad(a: V3, b: V3, c: V3, d: V3, surface: Surface, inside: V3, u0 = 0, normals?: readonly [V3, V3, V3, V3]): this {
    // From the diagonals, so a quad with two corners in one place (a triangle) has its normal too.
    let n = norm(cross(sub(c, a), sub(d, b)));
    const mid: V3 = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2];
    const out = sub(mid, inside);
    const flip = n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0;
    if (flip) n = [-n[0], -n[1], -n[2]];
    const t = norm(sub(b, a));
    const w = dist(a, b);
    const h = dist(a, d);
    const base = this.p.length / 3;
    ([a, b, c, d] as const).forEach((v, k) => {
      this.p.push(...v);
      this.n.push(...(normals ? normals[k]! : n));
      this.t.push(...t);
      this.s.push(u0 + (k === 1 || k === 2 ? w : 0), k >= 2 ? h : 0, surface);
    });
    if (flip) this.i.push(base, base + 2, base + 1, base, base + 3, base + 2);
    else this.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
    return this;
  }

  /** A box given by a function that places its own axes in the world. */
  box(at: (x: number, y: number, z: number) => V3, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, surface: Surface, top: Surface = surface): this {
    const c = at((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    this.quad(at(x0, y0, z1), at(x1, y0, z1), at(x1, y1, z1), at(x0, y1, z1), surface, c);
    this.quad(at(x0, y0, z0), at(x1, y0, z0), at(x1, y1, z0), at(x0, y1, z0), surface, c);
    this.quad(at(x1, y0, z0), at(x1, y0, z1), at(x1, y1, z1), at(x1, y1, z0), surface, c);
    this.quad(at(x0, y0, z0), at(x0, y0, z1), at(x0, y1, z1), at(x0, y1, z0), surface, c);
    this.quad(at(x0, y1, z0), at(x1, y1, z0), at(x1, y1, z1), at(x0, y1, z1), top, c);
    if (y0 > 0.01) this.quad(at(x0, y0, z0), at(x1, y0, z0), at(x1, y0, z1), at(x0, y0, z1), surface, c);
    return this;
  }

  build(): BuildingArrays {
    return { positions: new Float32Array(this.p), normals: new Float32Array(this.n), tangents: new Float32Array(this.t), surface: new Float32Array(this.s), indices: new Uint32Array(this.i) };
  }
}

/** A regular prism (or frustum) with flat sides about a vertical axis. */
function ring(b: Builder, at: (x: number, y: number, z: number) => V3, sides: number, r0: number, y0: number, r1: number, y1: number, surface: Surface, caps: "none" | "top" | "both", capSurface: Surface = surface): void {
  const c = at(0, (y0 + y1) / 2, 0);
  const point = (k: number, r: number, y: number): V3 => {
    const a = (2 * Math.PI * (k + 0.5)) / sides;
    return at(r * Math.sin(a), y, r * Math.cos(a));
  };
  for (let k = 0; k < sides; k++) {
    b.quad(point(k, r0, y0), point(k + 1, r0, y0), point(k + 1, r1, y1), point(k, r1, y1), surface, c, (k * 2 * Math.PI * r0) / sides);
    // Fans of the caps, as degenerate quads.
    if (caps !== "none") b.quad(at(0, y1, 0), point(k, r1, y1), point(k + 1, r1, y1), at(0, y1, 0), capSurface, at(0, y1 - 1, 0));
    if (caps === "both") b.quad(at(0, y0, 0), point(k, r0, y0), point(k + 1, r0, y0), at(0, y0, 0), capSurface, at(0, y0 + 1, 0));
  }
}

/** The control tower, its axis at the origin. +Z looks to the runway. */
export function towerGeometry(): BuildingArrays {
  const b = new Builder();
  const t = CONTROL_TOWER;
  const at = (x: number, y: number, z: number): V3 => [x, y, z];
  b.box(at, -t.base.half, t.base.half, 0, t.base.height, -t.base.half, t.base.half, SURFACE.concrete);
  b.box(at, -t.base.half - 0.25, t.base.half + 0.25, t.base.height, t.base.height + 0.22, -t.base.half - 0.25, t.base.half + 0.25, SURFACE.concrete);
  b.box(at, -t.shaft.half, t.shaft.half, t.base.height, t.shaft.height, -t.shaft.half, t.shaft.half, SURFACE.concrete);
  // A door and windows in the base, and a slit of glass up the shaft: what gives its size away.
  for (const side of [1, -1]) {
    const z = side * (t.base.half + 0.03);
    const inside: V3 = [0, 1, 0];
    b.quad(at(-0.55, 0, z), at(0.55, 0, z), at(0.55, 2.15, z), at(-0.55, 2.15, z), SURFACE.dark, inside);
    for (const x of [-3.2, 2]) b.quad(at(x, 1.1, z), at(x + 1.3, 1.1, z), at(x + 1.3, 2.3, z), at(x, 2.3, z), SURFACE.glass, inside);
    const s = side * (t.shaft.half + 0.03);
    b.quad(at(-0.4, 4.6, s), at(0.4, 4.6, s), at(0.4, 11.4, s), at(-0.4, 11.4, s), SURFACE.glass, inside);
    b.quad(at(s, 4.6, -0.4), at(s, 4.6, 0.4), at(s, 11.4, 0.4), at(s, 11.4, -0.4), SURFACE.glass, inside);
  }
  // The deck, its rail, and the cab: a low wall, glass leaning out, and the roof.
  ring(b, at, 8, t.shaft.half + 0.6, t.shaft.height - 0.9, t.deck.radius, t.shaft.height, SURFACE.concrete, "none");
  ring(b, at, 8, t.deck.radius, t.shaft.height, t.deck.radius, t.deck.top, SURFACE.concrete, "both");
  for (let k = 0; k < 24; k++) {
    const a = (2 * Math.PI * (k + 0.5)) / 24;
    const r = t.deck.radius * 0.955 * (1 - 0.045 * Math.abs(Math.sin(4 * (a - Math.PI / 8))));
    const [x, z] = [r * Math.sin(a), r * Math.cos(a)];
    b.box(at, x - 0.025, x + 0.025, t.deck.top, t.deck.top + 1.05, z - 0.025, z + 0.025, SURFACE.rail);
  }
  for (const y of [t.deck.top + 0.55, t.deck.top + 1.05]) ring(b, at, 8, t.deck.radius * 0.96, y, t.deck.radius * 0.96, y + 0.05, SURFACE.rail, "none");
  ring(b, at, 8, t.cab.radiusLow, t.deck.top, t.cab.radiusLow, t.cab.sill, SURFACE.door, "none");
  ring(b, at, 8, t.cab.radiusLow, t.cab.sill, t.cab.radiusHigh, t.cab.top, SURFACE.glass, "none");
  for (let k = 0; k < 8; k++) {
    const a = (2 * Math.PI * (k + 0.5)) / 8;
    const inside: V3 = [0, 15, 0];
    const edge = (r: number, y: number, side: number): V3 => [r * Math.sin(a) + side * 0.07 * Math.cos(a), y, r * Math.cos(a) - side * 0.07 * Math.sin(a)];
    b.quad(edge(t.cab.radiusLow + 0.03, t.cab.sill, -1), edge(t.cab.radiusLow + 0.03, t.cab.sill, 1), edge(t.cab.radiusHigh + 0.03, t.cab.top, 1), edge(t.cab.radiusHigh + 0.03, t.cab.top, -1), SURFACE.door, inside);
  }
  ring(b, at, 8, t.roof.radius, t.cab.top, t.roof.radius, t.roof.top, SURFACE.concrete, "both");
  b.box(at, -0.9, 0.9, t.roof.top, t.roof.top + 1, -0.7, 0.7, SURFACE.sheet);
  b.box(at, -0.06, 0.06, t.roof.top + 1, t.mast.top, -0.06, 0.06, SURFACE.rail);
  for (const [x, z, h] of [
    [-2.8, 1.6, 3.2],
    [2.4, -2.2, 2.6],
  ] as const)
    b.box(at, x - 0.025, x + 0.025, t.roof.top, t.roof.top + h, z - 0.025, z + 0.025, SURFACE.rail);
  return b.build();
}

/** The poles along a runway, from its threshold. Each leans a little its own way, always the same. */
export function polesGeometry(): BuildingArrays {
  const b = new Builder();
  for (let k = 0, x = POLES.from_m; x <= POLES.to_m; k++, x += POLES.every_m) {
    const lean = [Math.sin(k * 12.9) * 0.02, Math.sin(k * 7.3 + 1) * 0.02] as const;
    const at = (dx: number, y: number, dz: number): V3 => [x + dx + lean[0] * y, y, POLES.right_m + dz + lean[1] * y];
    b.box(at, -0.13, 0.13, 0, POLES.height, -0.13, 0.13, SURFACE.wood);
    b.box(at, -0.07, 0.07, POLES.arm.at, POLES.arm.at + 0.14, -POLES.arm.half, POLES.arm.half, SURFACE.wood);
  }
  return b.build();
}

/** A hangar in world metres. */
export function hangarGeometry(h: HangarSite): BuildingArrays {
  const b = new Builder();
  const at = (x: number, y: number, z: number): V3 => hangarPoint(h, x, y, z);
  const w = h.width / 2;
  const rise = h.ridge - h.eave;
  const roofY = (x: number): number => h.eave + rise * (1 - (x / w) ** 2);
  const middle = at(0, h.eave / 2, -h.depth / 2);
  const plinth = 0.9;
  // Plinth.
  b.box(at, -w - 0.12, -w + 0.4, 0, plinth, -h.depth - 0.12, 0.12, SURFACE.concrete);
  b.box(at, w - 0.4, w + 0.12, 0, plinth, -h.depth - 0.12, 0.12, SURFACE.concrete);
  b.box(at, -w, w, 0, plinth, -h.depth - 0.12, -h.depth + 0.4, SURFACE.concrete);
  // Side walls and the back.
  for (const side of [1, -1]) {
    b.quad(at(side * w, plinth, 0), at(side * w, plinth, -h.depth), at(side * w, h.eave, -h.depth), at(side * w, h.eave, 0), SURFACE.sheet, middle);
    for (let k = 0; k < 7; k++) {
      const z = -3.4 - k * 5.6;
      const x = side * (w + 0.04);
      b.quad(at(x, 5.2, z), at(x, 5.2, z - 3.2), at(x, 7, z - 3.2), at(x, 7, z), SURFACE.glass, middle);
    }
  }
  b.quad(at(-w, plinth, -h.depth), at(w, plinth, -h.depth), at(w, h.eave, -h.depth), at(-w, h.eave, -h.depth), SURFACE.sheet, middle);
  // Front: piers, the beam over the doors, the doors on two tracks, one of them slid open.
  const door = { half: w - 4, top: 7.9 };
  for (const side of [1, -1]) b.quad(at(side * door.half, plinth, 0), at(side * w, plinth, 0), at(side * w, h.eave, 0), at(side * door.half, h.eave, 0), SURFACE.sheet, middle);
  b.quad(at(-door.half, door.top, 0), at(door.half, door.top, 0), at(door.half, h.eave, 0), at(-door.half, h.eave, 0), SURFACE.sheet, middle);
  b.box(at, -door.half - 0.5, door.half + 0.5, door.top - 0.15, door.top + 0.45, 0, 0.5, SURFACE.rail);
  const leaves = 8;
  const leaf = (2 * door.half) / leaves;
  for (let k = 0; k < leaves; k++) {
    const x0 = -door.half + k * leaf;
    if (k === 2) {
      // The open leaf: the dark inside, set back, and its walls.
      b.quad(at(x0, 0, -0.6), at(x0 + leaf, 0, -0.6), at(x0 + leaf, door.top, -0.6), at(x0, door.top, -0.6), SURFACE.dark, at(x0 + leaf / 2, 3, -4));
      continue;
    }
    const out = k % 2 ? 0.28 : 0.06;
    b.box(at, x0 - 0.06, x0 + leaf + 0.06, 0.05, door.top, out - 0.1, out, SURFACE.door);
    for (let j = 0; j < 3; j++) {
      const x = x0 + leaf * (0.1 + 0.28 * j);
      b.quad(at(x, 5.4, out + 0.04), at(x + leaf * 0.22, 5.4, out + 0.04), at(x + leaf * 0.22, 6.8, out + 0.04), at(x, 6.8, out + 0.04), SURFACE.glass, middle);
    }
  }
  // A person's door in the pier: the size of everything.
  b.quad(at(w - 2.6, 0.02, 0.05), at(w - 1.6, 0.02, 0.05), at(w - 1.6, 2.12, 0.05), at(w - 2.6, 2.12, 0.05), SURFACE.dark, middle);
  // The gables and the roof, over a shallow arch.
  const strips = 20;
  const over = 0.5;
  for (let k = 0; k < strips; k++) {
    const x0 = -w + (2 * w * k) / strips;
    const x1 = -w + (2 * w * (k + 1)) / strips;
    for (const z of [0, -h.depth]) b.quad(at(x0, h.eave, z), at(x1, h.eave, z), at(x1, roofY(x1), z), at(x0, roofY(x0), z), SURFACE.sheet, middle, x0 + w);
    const normalAt = (x: number): V3 => {
      const slope = (-2 * rise * x) / (w * w);
      const n = sub(at(-slope, 1, 0), at(0, 0, 0));
      return norm(n);
    };
    const [n0, n1] = [normalAt(x0), normalAt(x1)];
    // u along the depth, so the ribs of the sheet run down the slope.
    b.quad(at(x0, roofY(x0) + 0.05, over), at(x0, roofY(x0) + 0.05, -h.depth - over), at(x1, roofY(x1) + 0.05, -h.depth - over), at(x1, roofY(x1) + 0.05, over), SURFACE.roof, middle, 0, [n0, n0, n1, n1]);
    // The edge of the roof, seen from the front.
    b.quad(at(x0, roofY(x0) - 0.25, over), at(x1, roofY(x1) - 0.25, over), at(x1, roofY(x1) + 0.05, over), at(x0, roofY(x0) + 0.05, over), SURFACE.door, middle);
  }
  for (const side of [1, -1]) b.box(at, side * w - 0.25, side * w + 0.25, h.eave - 0.3, h.eave + 0.06, -h.depth - over, over, SURFACE.door);
  for (let k = 0; k < 4; k++) {
    const z = -6 - k * 10;
    b.box(at, -0.8, 0.8, h.ridge - 0.1, h.ridge + 1, z - 1.4, z + 1.4, SURFACE.sheet, SURFACE.roof);
  }
  // The annex: offices along one side.
  const a = h.annex;
  const ax0 = a.side > 0 ? w : -w - a.width;
  b.box(at, ax0, ax0 + a.width, 0, a.height, -h.depth, -h.depth + a.depth, SURFACE.concrete);
  b.box(at, ax0 - 0.2, ax0 + a.width + 0.2, a.height, a.height + 0.25, -h.depth - 0.2, -h.depth + a.depth + 0.2, SURFACE.concrete);
  const face = -h.depth + a.depth + 0.03;
  const annexMiddle = at(ax0 + a.width / 2, 1.5, -h.depth + a.depth / 2);
  b.quad(at(ax0 + 0.9, 0.02, face), at(ax0 + 1.9, 0.02, face), at(ax0 + 1.9, 2.14, face), at(ax0 + 0.9, 2.14, face), SURFACE.dark, annexMiddle);
  for (const x of [3.2, 5.6]) b.quad(at(ax0 + x, 1, face), at(ax0 + x + 1.6, 1, face), at(ax0 + x + 1.6, 2.3, face), at(ax0 + x, 2.3, face), SURFACE.glass, annexMiddle);
  const outer = a.side > 0 ? ax0 + a.width + 0.03 : ax0 - 0.03;
  for (let k = 0; k < 6; k++) {
    const z = -h.depth + 2.2 + k * 4.2;
    b.quad(at(outer, 1, z), at(outer, 1, z + 1.7), at(outer, 2.3, z + 1.7), at(outer, 2.3, z), SURFACE.glass, annexMiddle);
  }
  return b.build();
}

const VERTEX = /* glsl */ `
attribute vec3 along;
attribute vec3 surface;
varying vec3 vPos;
varying vec3 vNormal2;
varying vec3 vAlong;
varying vec3 vSurface;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vPos = w.xyz;
  vNormal2 = normal;
  vAlong = along;
  vSurface = surface;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

/** GLSL: the boxes of the nearest site, in the frame the GPU draws in. Needs `uBoxes` and `uBoxCount`. */
export const SITE_GLSL = /* glsl */ `
uniform vec3 uBoxCentre[${MAX_SITE_BOXES}];
uniform vec3 uBoxHalf[${MAX_SITE_BOXES}];
uniform int uBoxCount;
uniform vec4 uSite; // middle of the site and its reach, m; zero reach without one
`;

const FRAGMENT = /* glsl */ `
precision highp float;
varying vec3 vPos;
varying vec3 vNormal2;
varying vec3 vAlong;
varying vec3 vSurface;
uniform vec3 uSunDir;
uniform vec3 uSkyE;
uniform vec3 uCamera;
uniform float uOriginY;
uniform vec3 uConcrete;
uniform vec3 uSheet;
${ATMOSPHERE_GLSL}
${SITE_GLSL}

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

// True if a box stands between a point and the sun.
bool blocked(vec3 p) {
  for (int i = 0; i < ${MAX_SITE_BOXES}; i++) {
    if (i >= uBoxCount) break;
    vec3 rel = p - uBoxCentre[i];
    vec3 inv = 1.0 / uSunDir;
    vec3 t0 = (-uBoxHalf[i] - rel) * inv;
    vec3 t1 = (uBoxHalf[i] - rel) * inv;
    vec3 tmin = min(t0, t1);
    vec3 tmax = max(t0, t1);
    float enter = max(max(tmin.x, tmin.y), tmin.z);
    float leave = min(min(tmax.x, tmax.y), tmax.z);
    if (leave > max(enter, 0.02)) return true;
  }
  return false;
}

void main() {
  float kind = floor(vSurface.z + 0.5);
  vec2 uv = vSurface.xy;
  vec3 n = normalize(vNormal2);
  vec3 toFrag = vPos - uCamera;
  float dist = length(toFrag);
  vec3 v = toFrag / max(dist, 1e-3);
  float height = vPos.y + uOriginY;
  float px = max(length(dFdx(uv)), length(dFdy(uv)));
  vec3 albedo = uConcrete;
  if (kind < 0.5) {
    // Concrete: lifts of the pour, streaks under its edges.
    float lifts = 1.0 - 0.05 * (1.0 - smoothstep(0.02, 0.05 + px, abs(fract(height / 1.2) - 0.5) * 1.2));
    albedo = uConcrete * lifts * (0.9 + 0.14 * noise(uv * 0.7) + 0.08 * noise(uv * 3.1 + 7.0)) * (1.0 - 0.16 * smoothstep(0.45, 0.9, noise(vec2(uv.x * 2.3, uv.y * 0.18) + 3.0)));
  } else if (kind < 2.5 || (kind > 4.5 && kind < 5.5)) {
    // Sheet: ribs across, sheets of slightly different age, a little rust and dust low down.
    float pitch = kind > 4.5 ? 0.6 : 0.3;
    float rib = sin(6.2831853 * uv.x / pitch) * (1.0 - smoothstep(0.12 * pitch, 0.6 * pitch, px));
    n = normalize(n + vAlong * rib * 0.34);
    float sheet = hash(vec2(floor(uv.x / 1.05), floor(uv.y / 3.1) + kind * 7.0));
    float seam = 1.0 - 0.14 * (1.0 - smoothstep(0.015, 0.03 + px, abs(fract(uv.y / 3.1) * 3.1)));
    float worn = smoothstep(0.55, 0.9, noise(vec2(uv.x * 0.9, uv.y * 0.12) + 11.0));
    albedo = uSheet * (kind > 4.5 ? 0.88 : 1.0) * (0.93 + 0.1 * sheet) * seam * mix(1.0, 0.8 + 0.2 * noise(uv * 2.0), 0.5);
    albedo = mix(albedo, albedo * vec3(0.92, 0.82, 0.7), 0.35 * worn);
    albedo = mix(albedo, vec3(0.45, 0.37, 0.27) * 0.8, 0.28 * (1.0 - smoothstep(0.0, 2.4, height)) * step(kind, 1.5));
  } else if (kind > 6.5) {
    albedo = vec3(0.16, 0.125, 0.095) * (0.8 + 0.4 * noise(vec2(uv.x * 9.0, uv.y * 0.6)));
  } else if (kind > 5.5) {
    albedo = uSheet * 0.42;
  }
  bool shade = blocked(vPos + n * 0.12);
  vec3 sunHere = ATM_SUN_E * atmSun(height);
  float facing = max(dot(n, uSunDir), 0.0) * max(sign(dot(normalize(vNormal2), uSunDir)), 0.0);
  vec3 sun = shade ? vec3(0.0) : sunHere * facing;
  vec3 skyFill = mix(uSkyE, vec3(dot(uSkyE, vec3(0.3333))), 0.55);
  vec3 bounce = ATM_GROUND * (ATM_SUN_E * atmSun(0.0) * uSunDir.y + uSkyE) * 0.5 * (1.0 - n.y);
  // Corners and the foot of a wall see less of the sky.
  float open = 0.72 + 0.28 * smoothstep(0.0, 3.0, height);
  vec3 colour = albedo / 3.14159265 * (sun + (skyFill * 0.5 * (1.0 + n.y) + bounce) * open);
  if (kind > 2.5 && kind < 3.5) {
    // Glass: dark inside, and the sky or the desert mirrored, more at a slant.
    vec3 r = reflect(v, normalize(vNormal2));
    float f0 = 0.04 + 0.96 * pow(1.0 - clamp(-dot(v, normalize(vNormal2)), 0.0, 1.0), 5.0);
    vec3 through;
    vec3 mirrored = r.y > 0.0 ? atmScatter(max(height, 1.0), r, atmReach(max(height, 1.0), r.y), 6, through) : ATM_GROUND / 3.14159265 * (ATM_SUN_E * atmSun(0.0) * uSunDir.y + uSkyE);
    // Panes, in frames.
    vec2 pane = abs(fract(uv / vec2(0.8, 0.9)) - 0.5);
    float bar = smoothstep(0.44 - px, 0.46, max(pane.x, pane.y)) * (1.0 - smoothstep(0.05, 0.3, px));
    colour = mix(vec3(0.02, 0.025, 0.03) + mirrored * (0.06 + f0), colour * 0.35, bar);
    float glint = pow(max(dot(r, uSunDir), 0.0), 900.0);
    if (!shade) colour += sunHere * glint * 2.0;
  } else if (kind > 3.5 && kind < 4.5) {
    // Doors and the inside of a hangar.
    colour = vec3(0.028, 0.026, 0.024) * (1.0 + 0.5 * (1.0 - smoothstep(0.0, 6.0, uv.y)));
  }
  vec3 through2;
  vec3 air = atmScatter(max(uCamera.y + uOriginY, 1.0), v, dist, 8, through2);
  gl_FragColor = vec4(colour * through2 + air, 1.0);
}
`;

export interface SiteUniforms {
  readonly uBoxCentre: { value: Vector3[] };
  readonly uBoxHalf: { value: Vector3[] };
  readonly uBoxCount: { value: number };
  readonly uSite: { value: { x: number; y: number; z: number; w: number; set(x: number, y: number, z: number, w: number): unknown } };
}

export interface Buildings {
  readonly object: Group;
  update(origin: V3, camera: V3): void;
  dispose(): void;
}

/** The boxes of the site nearest to a place along the route, and the ball that holds them. */
export function nearestSite(runways: readonly RunwayBox[], x_m: number): { boxes: readonly SolidBox[]; centre: V3; reach_m: number } {
  let best = 0;
  runways.forEach((r, i) => {
    const d = (k: RunwayBox): number => Math.abs(x_m - (k.start_m + CONTROL_TOWER.along_m));
    if (d(r) < d(runways[best]!)) best = i;
  });
  const boxes = siteBoxes(runways[best]!, best === 0);
  const xs = boxes.flatMap((b) => [b.centre[0] - b.half[0], b.centre[0] + b.half[0]]);
  const zs = boxes.flatMap((b) => [b.centre[2] - b.half[2], b.centre[2] + b.half[2]]);
  const centre: V3 = [(Math.min(...xs) + Math.max(...xs)) / 2, 0, (Math.min(...zs) + Math.max(...zs)) / 2];
  const reach = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) / 2 + 60;
  return { boxes, centre, reach_m: reach };
}

/** Writes the boxes of the nearest site into the uniforms the ground and the buildings share. */
export function updateSite(u: SiteUniforms, runways: readonly RunwayBox[], origin: V3): void {
  const site = nearestSite(runways, origin[0]);
  site.boxes.forEach((b, i) => {
    u.uBoxCentre.value[i]!.set(b.centre[0] - origin[0], b.centre[1] - origin[1], b.centre[2] - origin[2]);
    u.uBoxHalf.value[i]!.set(b.half[0], b.half[1], b.half[2]);
  });
  u.uBoxCount.value = site.boxes.length;
  u.uSite.value.set(site.centre[0] - origin[0], site.centre[1] - origin[1], site.centre[2] - origin[2], site.reach_m);
}

export function createBuildings(runways: readonly RunwayBox[], colours: { readonly concrete: string; readonly sheetMetal: string }, sunDir: V3, site: SiteUniforms): Buildings {
  const skyE = skyIrradiance(0, sunDir);
  const uniforms = {
    ...site,
    uSunDir: { value: new Vector3(...sunDir) },
    uSkyE: { value: new Vector3(...skyE) },
    uCamera: { value: new Vector3() },
    uOriginY: { value: 0 },
    uConcrete: { value: new Color(colours.concrete) },
    uSheet: { value: new Color(colours.sheetMetal) },
  };
  const material = new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, side: FrontSide, uniforms });
  const object = new Group();
  const geometries: BufferGeometry[] = [];
  const meshes: { mesh: Mesh; at: V3 }[] = [];
  const add = (arrays: BuildingArrays, at: V3, centred: boolean): void => {
    const g = new BufferGeometry();
    // What is given in world metres is moved to its own middle, so the numbers the GPU works with stay small.
    let shift: V3 = [0, 0, 0];
    let positions = arrays.positions;
    if (!centred) {
      shift = [positions[0]!, 0, positions[2]!];
      positions = positions.slice();
      for (let i = 0; i < positions.length; i += 3) {
        positions[i]! -= shift[0];
        positions[i + 2]! -= shift[2];
      }
    }
    g.setAttribute("position", new BufferAttribute(positions, 3));
    g.setAttribute("normal", new BufferAttribute(arrays.normals, 3));
    g.setAttribute("along", new BufferAttribute(arrays.tangents, 3));
    g.setAttribute("surface", new BufferAttribute(arrays.surface, 3));
    g.setIndex(new BufferAttribute(arrays.indices, 1));
    g.computeBoundingSphere();
    geometries.push(g);
    const mesh = new Mesh(g, material);
    object.add(mesh);
    meshes.push({ mesh, at: [at[0] + shift[0], at[1], at[2] + shift[2]] });
  };
  const tower = towerGeometry();
  const poles = polesGeometry();
  for (const r of runways) {
    add(tower, [r.start_m + CONTROL_TOWER.along_m, 0, -CONTROL_TOWER.left_m], true);
    add(poles, [r.start_m, 0, 0], true);
  }
  for (const h of HANGARS) add(hangarGeometry(h), [runways[0]!.start_m, 0, 0], false);
  return {
    object,
    update(origin, camera) {
      uniforms.uCamera.value.set(camera[0], camera[1], camera[2]);
      uniforms.uOriginY.value = origin[1];
      for (const { mesh, at } of meshes) mesh.position.set(at[0] - origin[0], at[1] - origin[1], at[2] - origin[2]);
    },
    dispose() {
      for (const g of geometries) g.dispose();
      material.dispose();
    },
  };
}
