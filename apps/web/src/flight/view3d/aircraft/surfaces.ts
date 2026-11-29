/**
 * Surfaces as plain arrays: positions, normals, texture coordinates and
 * triangles. Pure, no GPU (brief 008: the aircraft's geometry is tested in
 * Node).
 *
 * Every surface is a grid of vertices that carry their own normal. Triangles
 * are wound, one by one, so that their face agrees with those normals, so a
 * surface cannot come out inside-out by a slip in the order of its points.
 */

import type { V3 } from "../pose.ts";

export interface MeshData {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
}

export interface Vertex {
  readonly p: V3;
  readonly n: V3;
  readonly uv: readonly [number, number];
}

export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const length = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
export function unit(a: V3, fallback: V3 = [0, 1, 0]): V3 {
  const l = length(a);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : fallback;
}

export class MeshBuilder {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly uv: number[] = [];
  private readonly idx: number[] = [];

  private push(v: Vertex): number {
    const i = this.pos.length / 3;
    this.pos.push(v.p[0], v.p[1], v.p[2]);
    this.nor.push(v.n[0], v.n[1], v.n[2]);
    this.uv.push(v.uv[0], v.uv[1]);
    return i;
  }

  /** One triangle, wound to face the way its vertices' normals point. Triangles without area are left out. */
  private triangle(a: number, b: number, c: number): void {
    const P = (i: number): V3 => [this.pos[3 * i]!, this.pos[3 * i + 1]!, this.pos[3 * i + 2]!];
    const N = (i: number): V3 => [this.nor[3 * i]!, this.nor[3 * i + 1]!, this.nor[3 * i + 2]!];
    const face = cross(sub(P(b), P(a)), sub(P(c), P(a)));
    if (length(face) < 1e-14) return;
    const towards = dot(face, add(add(N(a), N(b)), N(c)));
    if (towards >= 0) this.idx.push(a, b, c);
    else this.idx.push(a, c, b);
  }

  /** A grid of vertices, rows[i][j]; neighbours in the grid are neighbours on the surface. */
  grid(rows: readonly (readonly Vertex[])[]): this {
    const ids = rows.map((row) => row.map((v) => this.push(v)));
    for (let i = 0; i + 1 < ids.length; i++) {
      const r0 = ids[i]!;
      const r1 = ids[i + 1]!;
      for (let j = 0; j + 1 < r0.length && j + 1 < r1.length; j++) {
        this.triangle(r0[j]!, r1[j]!, r0[j + 1]!);
        this.triangle(r0[j + 1]!, r1[j]!, r1[j + 1]!);
      }
    }
    return this;
  }

  /** One cell of a grid: four vertices, a-b along one side and c-d along the opposite one. */
  quad(a: Vertex, b: Vertex, c: Vertex, d: Vertex): this {
    const [ia, ib, ic, id] = [this.push(a), this.push(b), this.push(c), this.push(d)];
    this.triangle(ia, ic, ib);
    this.triangle(ib, ic, id);
    return this;
  }

  /** A flat cap: a centre and a ring of points, all with the same normal. */
  fan(centre: V3, ring: readonly V3[], normal: V3, uvOf: (p: V3) => readonly [number, number] = () => [0, 0]): this {
    const c = this.push({ p: centre, n: normal, uv: uvOf(centre) });
    const ids = ring.map((p) => this.push({ p, n: normal, uv: uvOf(p) }));
    for (let i = 0; i + 1 < ids.length; i++) this.triangle(c, ids[i]!, ids[i + 1]!);
    return this;
  }

  /** Appends another mesh, moved by `offset`. */
  append(m: MeshData, offset: V3 = [0, 0, 0]): this {
    const base = this.pos.length / 3;
    for (let i = 0; i < m.positions.length; i += 3) this.pos.push(m.positions[i]! + offset[0], m.positions[i + 1]! + offset[1], m.positions[i + 2]! + offset[2]);
    for (const n of m.normals) this.nor.push(n);
    for (const t of m.uvs) this.uv.push(t);
    for (const i of m.indices) this.idx.push(base + i);
    return this;
  }

  build(): MeshData {
    return { positions: new Float32Array(this.pos), normals: new Float32Array(this.nor), uvs: new Float32Array(this.uv), indices: new Uint32Array(this.idx) };
  }
}

/** A frame: where a part's own axes (along, up, side) sit in the aircraft's axes. */
export interface Frame {
  readonly origin: V3;
  readonly along: V3;
  readonly up: V3;
  readonly side: V3;
}

export function place(f: Frame, a: number, u: number, s: number): V3 {
  return [
    f.origin[0] + f.along[0] * a + f.up[0] * u + f.side[0] * s,
    f.origin[1] + f.along[1] * a + f.up[1] * u + f.side[1] * s,
    f.origin[2] + f.along[2] * a + f.up[2] * u + f.side[2] * s,
  ];
}

export function turn(f: Frame, a: number, u: number, s: number): V3 {
  return [f.along[0] * a + f.up[0] * u + f.side[0] * s, f.along[1] * a + f.up[1] * u + f.side[1] * s, f.along[2] * a + f.up[2] * u + f.side[2] * s];
}

/**
 * A surface of revolution about the frame's `along` axis: `profile` is a list
 * of [distance along, radius]. Normals are those of the smooth surface, from
 * the slope of the profile, for a profile that runs the way `along` grows:
 * run the other way, the normals turn over. `outward` false gives the inside
 * of a tube.
 * The texture runs u along the profile and v around, starting below (-up)
 * and going towards +side.
 */
export function revolve(profile: readonly (readonly [number, number])[], segments: number, frame: Frame, options: { outward?: boolean; uRange?: readonly [number, number]; arc?: readonly [number, number]; uOf?: (along: number) => number } = {}): MeshData {
  const outward = options.outward !== false;
  const [u0, u1] = options.uRange ?? [0, 1];
  const [a0, a1] = options.arc ?? [0, 2 * Math.PI];
  const n = profile.length;
  const total = profile.reduce((acc, p, i) => (i === 0 ? 0 : acc + Math.hypot(p[0] - profile[i - 1]![0], p[1] - profile[i - 1]![1])), 0);
  let run = 0;
  const rows: Vertex[][] = [];
  for (let i = 0; i < n; i++) {
    const [a, r] = profile[i]!;
    if (i > 0) run += Math.hypot(a - profile[i - 1]![0], r - profile[i - 1]![1]);
    const before = profile[Math.max(0, i - 1)]!;
    const after = profile[Math.min(n - 1, i + 1)]!;
    const da = after[0] - before[0];
    const dr = after[1] - before[1];
    const l = Math.hypot(da, dr) || 1;
    // Normal in the (along, radial) plane: the tangent turned a quarter turn outwards.
    const na = (-dr / l) * (outward ? 1 : -1);
    const nr = (da / l) * (outward ? 1 : -1);
    const row: Vertex[] = [];
    for (let j = 0; j <= segments; j++) {
      const phi = a0 + ((a1 - a0) * j) / segments;
      const cu = -Math.cos(phi);
      const cs = Math.sin(phi);
      row.push({ p: place(frame, a, r * cu, r * cs), n: unit(turn(frame, na, nr * cu, nr * cs), turn(frame, na < 0 ? -1 : 1, 0, 0)), uv: [options.uOf ? options.uOf(a) : u0 + ((u1 - u0) * (total > 0 ? run / total : 0)), j / segments] });
    }
    rows.push(row);
  }
  return new MeshBuilder().grid(rows).build();
}

/** NACA four-digit thickness form: half thickness over chord at a chord fraction x, for thickness ratio t. A drawing of a section, not the tested 65A one. */
export function nacaHalfThickness(x: number, t: number): number {
  return 5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
}

export interface Trapezoid {
  /** Chord where the span starts, m */
  readonly rootChord: number;
  /** Chord at the far end of the span, m */
  readonly tipChord: number;
  /** Length of the span of this panel, m */
  readonly span: number;
  /** Tangent of the leading edge's sweep */
  readonly tanSweep: number;
  /** Thickness over chord */
  readonly thickness: number;
}

/**
 * One panel of a lifting surface: a trapezoid with a section of constant
 * thickness ratio, from its root (span 0) to its tip, closed at the tip.
 * In the frame, `along` runs from the leading edge aft, `side` along the
 * span and `up` through the thickness; the root's leading edge is at the
 * frame's origin. Normals are exact for this ruled surface.
 * Texture: u is the chord fraction; v runs along the span from vRoot to vTip.
 */
export function liftingPanel(t: Trapezoid, frame: Frame, options: { chordwise?: number; spanwise?: number; vRoot?: number; vTip?: number; closeRoot?: boolean; uOfFace?: (face: 1 | -1) => readonly [number, number] } = {}): MeshData {
  const nc = options.chordwise ?? 28;
  const ns = options.spanwise ?? 8;
  const vRoot = options.vRoot ?? 0;
  const vTip = options.vTip ?? 1;
  const b = new MeshBuilder();
  const dChord = t.tipChord - t.rootChord;
  for (const face of [1, -1] as const) {
    const [uLe, uTe] = options.uOfFace ? options.uOfFace(face) : [0, 1];
    const rows: Vertex[][] = [];
    for (let k = 0; k <= ns; k++) {
      const eta = k / ns;
      const c = t.rootChord + dChord * eta;
      const le = eta * t.span * t.tanSweep;
      const row: Vertex[] = [];
      for (let i = 0; i <= nc; i++) {
        const theta = (Math.PI * i) / nc;
        const x = (1 - Math.cos(theta)) / 2;
        const y = nacaHalfThickness(x, t.thickness) * face;
        // Derivatives with respect to theta and to the span fraction.
        const dx = Math.sin(theta) / 2;
        const half = theta / 2;
        const dy = 5 * t.thickness * ((0.2969 * Math.cos(half)) / 2 - (0.126 + 2 * 0.3516 * x - 3 * 0.2843 * x * x + 4 * 0.1036 * x ** 3) * dx) * face;
        const alongTheta: V3 = [c * dx, c * dy, 0];
        const alongSpan: V3 = [t.span * t.tanSweep + x * dChord, y * dChord, t.span];
        let n = cross(alongTheta, alongSpan);
        if (n[1] * face < 0) n = scale(n, -1);
        const local = unit(n, [-1, 0, 0]);
        row.push({ p: place(frame, le + x * c, y * c, eta * t.span), n: unit(turn(frame, local[0], local[1], local[2])), uv: [uLe + (uTe - uLe) * x, vRoot + (vTip - vRoot) * eta] });
      }
      rows.push(row);
    }
    b.grid(rows);
  }
  // Closures: the trailing edge (the section form leaves it a fraction of a millimetre open), the tip and, if asked, the root.
  const edge: Vertex[][] = [];
  for (const face of [1, -1]) {
    const row: Vertex[] = [];
    for (let k = 0; k <= ns; k++) {
      const eta = k / ns;
      const c = t.rootChord + dChord * eta;
      row.push({ p: place(frame, eta * t.span * t.tanSweep + c, nacaHalfThickness(1, t.thickness) * face * c, eta * t.span), n: unit(turn(frame, 1, 0, 0)), uv: [1, vRoot + (vTip - vRoot) * eta] });
    }
    edge.push(row);
  }
  b.grid(edge);
  const cap = (eta: number, outwards: 1 | -1): void => {
    const c = t.rootChord + dChord * eta;
    const le = eta * t.span * t.tanSweep;
    const ring: V3[] = [];
    for (let i = 0; i <= nc; i++) {
      const x = (1 - Math.cos((Math.PI * i) / nc)) / 2;
      ring.push(place(frame, le + x * c, nacaHalfThickness(x, t.thickness) * c, eta * t.span));
    }
    for (let i = nc; i >= 0; i--) {
      const x = (1 - Math.cos((Math.PI * i) / nc)) / 2;
      ring.push(place(frame, le + x * c, -nacaHalfThickness(x, t.thickness) * c, eta * t.span));
    }
    ring.push(ring[0]!);
    b.fan(place(frame, le + 0.5 * c, 0, eta * t.span), ring, unit(turn(frame, 0, 0, outwards)), () => [0.5, eta === 0 ? vRoot : vTip]);
  };
  cap(1, 1);
  if (options.closeRoot) cap(0, -1);
  return b.build();
}

/**
 * A lofted skin: `sections[i][j]` are points of cross-sections in order
 * along the part. Normals come from the neighbours on the grid (central
 * differences), pointing away from `inside(i)`, a point inside the part at
 * section i. Texture: u along the sections, v around each.
 */
export function loft(sections: readonly (readonly V3[])[], inside: (i: number) => V3, options: { closed?: boolean } = {}): MeshData {
  return new MeshBuilder().grid(loftVertices(sections, inside, options)).build();
}

/** The vertices of a lofted skin, as a grid, for parts that split one skin between two materials. */
export function loftVertices(sections: readonly (readonly V3[])[], inside: (i: number) => V3, options: { closed?: boolean } = {}): Vertex[][] {
  const ni = sections.length;
  const rows: Vertex[][] = [];
  for (let i = 0; i < ni; i++) {
    const sec = sections[i]!;
    const nj = sec.length;
    const row: Vertex[] = [];
    for (let j = 0; j < nj; j++) {
      const p = sec[j]!;
      const jn = options.closed ? (j + 1) % (nj - 1 || 1) : Math.min(nj - 1, j + 1);
      const jp = options.closed ? (j - 1 + (nj - 1)) % (nj - 1 || 1) : Math.max(0, j - 1);
      const dj = sub(sec[jn]!, sec[jp]!);
      const di = sub(sections[Math.min(ni - 1, i + 1)]![j]!, sections[Math.max(0, i - 1)]![j]!);
      const out = sub(p, inside(i));
      let n = cross(di, dj);
      if (length(n) < 1e-12) n = out;
      if (dot(n, out) < 0) n = scale(n, -1);
      row.push({ p, n: unit(n, unit(out)), uv: [ni > 1 ? i / (ni - 1) : 0, nj > 1 ? j / (nj - 1) : 0] });
    }
    rows.push(row);
  }
  return rows;
}

/** A sphere, as a surface of revolution about the frame's `along` axis. */
export function sphere(frame: Frame, radius: number, segments = 16): MeshData {
  const profile: [number, number][] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (Math.PI * i) / segments;
    profile.push([-radius * Math.cos(a), radius * Math.sin(a)]);
  }
  return revolve(profile, segments * 2, frame);
}

/** A box with flat faces, centred at `centre` in the frame, of the given sizes along the frame's axes. */
export function box(frame: Frame, centre: V3, size: V3): MeshData {
  const b = new MeshBuilder();
  const h: V3 = [size[0] / 2, size[1] / 2, size[2] / 2];
  const faces: { n: V3; a: V3; b: V3 }[] = [
    { n: [1, 0, 0], a: [0, 1, 0], b: [0, 0, 1] },
    { n: [-1, 0, 0], a: [0, 1, 0], b: [0, 0, 1] },
    { n: [0, 1, 0], a: [1, 0, 0], b: [0, 0, 1] },
    { n: [0, -1, 0], a: [1, 0, 0], b: [0, 0, 1] },
    { n: [0, 0, 1], a: [1, 0, 0], b: [0, 1, 0] },
    { n: [0, 0, -1], a: [1, 0, 0], b: [0, 1, 0] },
  ];
  for (const f of faces) {
    const rows: Vertex[][] = [];
    for (const sa of [-1, 1]) {
      const row: Vertex[] = [];
      for (const sb of [-1, 1]) {
        const l: V3 = [centre[0] + h[0] * (f.n[0] + f.a[0] * sa + f.b[0] * sb), centre[1] + h[1] * (f.n[1] + f.a[1] * sa + f.b[1] * sb), centre[2] + h[2] * (f.n[2] + f.a[2] * sa + f.b[2] * sb)];
        row.push({ p: place(frame, l[0], l[1], l[2]), n: unit(turn(frame, f.n[0], f.n[1], f.n[2])), uv: [(sa + 1) / 2, (sb + 1) / 2] });
      }
      rows.push(row);
    }
    b.grid(rows);
  }
  return b.build();
}

/** Several meshes as one. */
export function merge(meshes: readonly MeshData[]): MeshData {
  const b = new MeshBuilder();
  for (const m of meshes) b.append(m);
  return b.build();
}

/** The corners of the box that holds a mesh. */
export function bounds(m: MeshData): { min: V3; max: V3 } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = m.positions[i + k]!;
      if (v < min[k]!) min[k] = v;
      if (v > max[k]!) max[k] = v;
    }
  }
  return { min, max };
}
