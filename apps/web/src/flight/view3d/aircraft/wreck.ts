/**
 * The aircraft in a few large pieces, for the held picture after a failure
 * (brief 009, piece 3). Pure, no GPU. Drawing: the flight model has already
 * stopped, and it knows nothing about how an aircraft breaks. The cuts are
 * declared here, the same for every failure; nothing is worked out from
 * loads.
 *
 * The pieces are cut from the same parts the flight draws (`parts.ts`), along
 * ragged lines at declared stations. Each is moved so that its own middle is
 * at the origin, and carries a shade per vertex: dark where the skin tore.
 */

import type { Aircraft } from "@jet-workshop/physics/flight";
import type { Quat, V3 } from "../pose.ts";
import { rotate } from "../quat.ts";
import { aircraftLayout, aircraftParts, bodyRadius, type AircraftLayout, type MaterialKey } from "./parts.ts";
import { DRESSING } from "./proportions.ts";
import { MeshBuilder, cross, length, liftingPanel, revolve, sub, unit, type MeshData, type Trapezoid, type Vertex } from "./surfaces.ts";

export const PIECE_IDS = ["nose", "centre", "tail", "wingRight", "wingLeft", "stubs", "legRight", "legLeft", "legNose"] as const;
export type PieceId = (typeof PIECE_IDS)[number];

/** Where the cuts are. Drawing. */
export const CUTS = {
  /** Stations of the two cuts through the body, in body lengths aft of the nose: behind the canopy, and ahead of the fin */
  nose_L: 0.415,
  tail_L: 0.675,
  /** The wing tears off this far outboard of the body, as a fraction of the half span */
  wing_b2: 0.2,
  /** How ragged the cuts are: along the body (in body lengths) and along the span (as a fraction of the half span) */
  raggedBody_L: 0.034,
  raggedWing_b2: 0.07,
  /** The skin is dark this far from a cut, in body lengths */
  scorch_L: 0.3,
  /** And where nothing has burnt, only the torn edge itself is, in body lengths */
  edge_L: 0.014,
} as const;

export interface PieceMesh {
  readonly material: MaterialKey;
  /** About the piece's own middle */
  readonly mesh: MeshData;
  /** A shade per vertex, 0 (black) to 1 (clean): burnt, as a crash leaves it */
  readonly shade: Float32Array;
  /** The same with nothing burnt: dark only along the torn edge */
  readonly tear: Float32Array;
}

export interface Piece {
  readonly id: PieceId;
  /** The piece's middle, in the aircraft's axes, m */
  readonly centre: V3;
  readonly meshes: readonly PieceMesh[];
}

const fract = (x: number): number => x - Math.floor(x);
/** A fixed number in 0..1 for a whole number: the same cut every time. */
function fixed(n: number, seed: number): number {
  return fract(Math.sin(n * 127.1 + seed * 311.7) * 43758.5453);
}
/** A ragged line: straight from tooth to tooth, large teeth and small ones, -1 to 1. `u` runs over the line in 0..1 and closes on itself. */
function ragged(u: number, seed: number): number {
  const teeth = (count: number, s: number): number => {
    const x = fract(u) * count;
    const i = Math.floor(x);
    const a = fixed(i % count, s);
    const b = fixed((i + 1) % count, s);
    return 2 * (a + (b - a) * (x - i)) - 1;
  };
  return 0.62 * teeth(11, seed) + 0.38 * teeth(37, seed + 5);
}

/** The triangles of a mesh whose middle passes the test, with only the vertices they use. */
export function cutMesh(m: MeshData, keep: (centroid: V3) => boolean): MeshData {
  const map = new Map<number, number>();
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const p = m.positions;
  for (let t = 0; t < m.indices.length; t += 3) {
    const [a, b, c] = [m.indices[t]!, m.indices[t + 1]!, m.indices[t + 2]!];
    const mid: V3 = [(p[3 * a]! + p[3 * b]! + p[3 * c]!) / 3, (p[3 * a + 1]! + p[3 * b + 1]! + p[3 * c + 1]!) / 3, (p[3 * a + 2]! + p[3 * b + 2]! + p[3 * c + 2]!) / 3];
    if (!keep(mid)) continue;
    for (const i of [a, b, c]) {
      let k = map.get(i);
      if (k === undefined) {
        k = positions.length / 3;
        map.set(i, k);
        positions.push(p[3 * i]!, p[3 * i + 1]!, p[3 * i + 2]!);
        normals.push(m.normals[3 * i]!, m.normals[3 * i + 1]!, m.normals[3 * i + 2]!);
        uvs.push(m.uvs[2 * i]!, m.uvs[2 * i + 1]!);
      }
      indices.push(k);
    }
  }
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), uvs: new Float32Array(uvs), indices: new Uint32Array(indices) };
}

/** Moves each vertex of a mesh; the normals are worked out again from the faces, so the dents show. */
export function bend(m: MeshData, move: (p: V3) => V3): MeshData {
  const positions = new Float32Array(m.positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const q = move([m.positions[i]!, m.positions[i + 1]!, m.positions[i + 2]!]);
    positions.set(q, i);
  }
  const normals = new Float32Array(m.normals.length);
  const at = (i: number): V3 => [positions[3 * i]!, positions[3 * i + 1]!, positions[3 * i + 2]!];
  for (let t = 0; t < m.indices.length; t += 3) {
    const [a, b, c] = [m.indices[t]!, m.indices[t + 1]!, m.indices[t + 2]!];
    const face = cross(sub(at(b), at(a)), sub(at(c), at(a)));
    for (const i of [a, b, c]) for (let k = 0; k < 3; k++) normals[3 * i + k]! += face[k]!;
  }
  for (let i = 0; i < normals.length; i += 3) {
    const n: V3 = [normals[i]!, normals[i + 1]!, normals[i + 2]!];
    const old: V3 = [m.normals[i]!, m.normals[i + 1]!, m.normals[i + 2]!];
    normals.set(length(n) > 1e-12 ? unit(n) : old, i);
  }
  return { positions, normals, uvs: m.uvs, indices: m.indices };
}

/** A mesh seen from its inside. */
function insideOut(m: MeshData): MeshData {
  const indices = new Uint32Array(m.indices.length);
  for (let t = 0; t < m.indices.length; t += 3) indices.set([m.indices[t]!, m.indices[t + 2]!, m.indices[t + 1]!], t);
  return { positions: m.positions, normals: m.normals.map((x) => -x), uvs: m.uvs, indices };
}

/** A mesh moved by an offset. */
function moved(m: MeshData, by: V3): MeshData {
  const positions = new Float32Array(m.positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = m.positions[i]! + by[0];
    positions[i + 1] = m.positions[i + 1]! + by[1];
    positions[i + 2] = m.positions[i + 2]! + by[2];
  }
  return { positions, normals: m.normals, uvs: m.uvs, indices: m.indices };
}

/** The body again, in rows close enough to be torn. `inner` gives the dark lining seen through the breaks. */
function tornBody(ac: Aircraft, layout: AircraftLayout, inner: boolean): MeshData {
  const L = ac.bodyLength_m;
  const rows = 120;
  const profile: [number, number][] = [];
  for (let i = 0; i <= rows; i++) {
    const s = L * (i / rows) ** 1.12;
    profile.push([s, bodyRadius(ac, s) * (inner ? 0.975 : 1)]);
  }
  return revolve(profile, 72, layout.stations, { uOf: (a) => a / L, outward: !inner });
}

/** One half of the wing, in strips close enough to be torn. The same panel the flight draws. */
function tornWing(ac: Aircraft, layout: AircraftLayout, side: 1 | -1, inner = 1): MeshData {
  const t: Trapezoid = { rootChord: ac.rootChord_m, tipChord: ac.tipChord_m, span: ac.span_m / 2, tanSweep: Math.tan((ac.leadingEdgeSweepDeg * Math.PI) / 180), thickness: ac.wing.planform.thicknessRatio * inner };
  const origin: V3 = [layout.stations.origin[0] - ac.apexStation_m, layout.stations.origin[1], 0];
  return liftingPanel(t, { origin, along: [-1, 0, 0], up: [0, 1, 0], side: [0, 0, side] }, { chordwise: 32, spanwise: 72, vRoot: 0.5, vTip: side > 0 ? 1 : 0 });
}

/** A flat bulkhead across the body at a station, with its hole: what shows inside a broken end. */
function bulkhead(ac: Aircraft, layout: AircraftLayout, station: number, facing: 1 | -1): MeshData {
  const r = bodyRadius(ac, station) * 0.97;
  const o = layout.stations.origin;
  const rows: Vertex[][] = [];
  for (const k of [0.45, 1]) {
    const row: Vertex[] = [];
    for (let j = 0; j <= 36; j++) {
      const phi = (2 * Math.PI * j) / 36;
      row.push({ p: [o[0] - station, o[1] - k * r * Math.cos(phi), k * r * Math.sin(phi)], n: [facing, 0, 0], uv: [0, 0] });
    }
    rows.push(row);
  }
  return new MeshBuilder().grid(rows).build();
}

const isGear = (name: string): boolean => name.startsWith("main-") || /^nose-(strut|piston|tyre|hub)$/.test(name);

/** Every piece of the aircraft. Always the same for the same aircraft. */
export function wreckPieces(ac: Aircraft): Piece[] {
  const layout = aircraftLayout(ac);
  const parts = aircraftParts(ac);
  const L = layout.length_m;
  const D = layout.diameter_m;
  const b2 = ac.span_m / 2;
  const axisY = layout.axisHeight_m;
  const stationOf = (p: V3): number => layout.mainStation_m - p[0];
  const around = (p: V3): number => fract(Math.atan2(p[2], p[1] - axisY) / (2 * Math.PI));
  const noseCut = (p: V3): number => (CUTS.nose_L + CUTS.raggedBody_L * ragged(around(p), 3)) * L;
  const tailCut = (p: V3): number => (CUTS.tail_L + CUTS.raggedBody_L * ragged(around(p), 8)) * L;
  // The chord fraction along the wing's root, for the ragged line across it.
  const chordAt = (p: V3): number => Math.min(0.999, Math.max(0, (stationOf(p) - ac.apexStation_m) / (1.25 * ac.rootChord_m)));
  const wingCut = (p: V3): number => D / 2 + (CUTS.wing_b2 + CUTS.raggedWing_b2 * ragged(chordAt(p), p[2] > 0 ? 12 : 17)) * b2;
  // Dents: the skin of a broken piece is not round any more. Larger towards the cuts.
  const dent = (p: V3, seed: number): V3 => {
    const s = stationOf(p);
    const near = Math.exp(-(Math.min(Math.abs(s - CUTS.nose_L * L), Math.abs(s - CUTS.tail_L * L)) / (0.07 * L)));
    const u = around(p);
    const k = (0.03 + 0.14 * near) * (ragged(u + 0.13 * Math.sin(s / (0.11 * L)), seed) - 0.25);
    return [p[0], axisY + (p[1] - axisY) * (1 + k), p[2] * (1 + k)];
  };
  const dentWing = (p: V3): V3 => {
    const z = Math.abs(p[2]);
    const lift = 0.034 * L * (z / b2) ** 2 * Math.sin((z / b2) * 5 + stationOf(p) / (0.2 * L)) + 0.016 * L * Math.exp(-Math.abs(z - D / 2 - CUTS.wing_b2 * b2) / (0.1 * b2)) * ragged(chordAt(p), 23);
    return [p[0], p[1] + lift, p[2]];
  };

  const bags: Record<PieceId, { material: MaterialKey; mesh: MeshData; shadeOf: (p: V3) => number; tearOf: (p: V3) => number }[]> = { nose: [], centre: [], tail: [], wingRight: [], wingLeft: [], stubs: [], legRight: [], legLeft: [], legNose: [] };
  const scorch = (d: number): number => {
    const k = Math.min(1, Math.max(0, d / (CUTS.scorch_L * L)));
    return 0.08 + 0.92 * k * k * (3 - 2 * k);
  };
  const bodyShade = (p: V3): number => {
    const s = stationOf(p);
    return scorch(Math.min(Math.abs(s - CUTS.nose_L * L), Math.abs(s - CUTS.tail_L * L)) + 0.07 * L * ragged(around(p), 31)) * (0.74 + 0.26 * ragged(around(p) + (2 * s) / L, 41));
  };
  const wingShade = (p: V3): number => scorch(Math.abs(Math.abs(p[2]) - D / 2 - CUTS.wing_b2 * b2) * 1.1 + 0.06 * L * ragged(chordAt(p), 37)) * (0.8 + 0.2 * ragged(chordAt(p) + (3 * Math.abs(p[2])) / b2, 43));
  const clean = (): number => 0.85;
  const whole = (): number => 1;
  /** Dark where the skin of the wing tore: a hand's breadth of bent, cracked sheet. */
  const wingTear = (p: V3): number => {
    const d = Math.max(0, Math.abs(Math.abs(p[2]) - wingCut(p)) - 0.4 * CUTS.edge_L * L) / (CUTS.edge_L * L);
    return 1 - 0.8 * Math.exp(-d * d);
  };
  const put = (id: PieceId, material: MaterialKey, mesh: MeshData, shadeOf: (p: V3) => number, tearOf: (p: V3) => number = whole): void => {
    if (mesh.indices.length) bags[id].push({ material, mesh, shadeOf, tearOf });
  };
  /** Shares a mesh of the body between the nose, the centre and the tail. */
  const share = (material: MaterialKey, mesh: MeshData, seed: number): void => {
    const dented = bend(mesh, (p) => dent(p, seed));
    put("nose", material, cutMesh(dented, (p) => stationOf(p) < noseCut(p)), bodyShade);
    put("centre", material, cutMesh(dented, (p) => stationOf(p) >= noseCut(p) && stationOf(p) <= tailCut(p)), bodyShade);
    put("tail", material, cutMesh(dented, (p) => stationOf(p) > tailCut(p)), bodyShade);
  };

  share("skinBody", tornBody(ac, layout, false), 51);
  share("soot", tornBody(ac, layout, true), 51);
  for (const [id, station, facing] of [
    ["nose", CUTS.nose_L - 0.075, -1],
    ["centre", CUTS.nose_L + 0.075, 1],
    ["centre", CUTS.tail_L - 0.075, -1],
    ["tail", CUTS.tail_L + 0.075, 1],
  ] as const)
    put(id, "dark", bulkhead(ac, layout, station * L, facing), clean);

  for (const part of parts) {
    if (part.name === "body" || part.name === "wing" || part.crew) continue;
    if (isGear(part.name)) {
      // A leg hangs from its hinge: here it hangs straight down, as it was.
      const h = part.hinge?.origin ?? [0, 0, 0];
      const id: PieceId = part.name.startsWith("main-right") ? "legRight" : part.name.startsWith("main-left") ? "legLeft" : "legNose";
      put(id, part.material, moved(part.mesh, h), clean);
    } else if (part.name === "light-green") put("wingRight", "dark", part.mesh, clean);
    else if (part.name === "light-red") put("wingLeft", "dark", part.mesh, clean);
    else if (part.name.startsWith("intake")) share(part.material, part.mesh, 51);
    else if (part.name === "fin" || part.name === "stabilizer" || part.name.startsWith("nozzle")) put("tail", part.material, part.mesh, part.name.startsWith("nozzle") ? clean : bodyShade);
    else put("nose", part.material, part.mesh, bodyShade);
  }
  for (const side of [1, -1] as const) {
    const wing = tornWing(ac, layout, side);
    const bent = bend(wing, dentWing);
    put(side > 0 ? "wingRight" : "wingLeft", "skinWing", cutMesh(bent, (p) => Math.abs(p[2]) > wingCut(p)), wingShade, wingTear);
    put("stubs", "skinWing", cutMesh(wing, (p) => Math.abs(p[2]) <= wingCut(p)), wingShade, wingTear);
    // What shows inside it where it tore: dark, and only near the tear.
    const lining = insideOut(tornWing(ac, layout, side, 0.86));
    const near = (p: V3): boolean => Math.abs(Math.abs(p[2]) - D / 2 - CUTS.wing_b2 * b2) < 0.3 * b2;
    put(side > 0 ? "wingRight" : "wingLeft", "soot", cutMesh(bend(lining, dentWing), (p) => Math.abs(p[2]) > wingCut(p) && near(p)), clean);
    put("stubs", "soot", cutMesh(lining, (p) => Math.abs(p[2]) <= wingCut(p) && near(p)), clean);
  }

  return PIECE_IDS.map((id) => {
    const min: [number, number, number] = [Infinity, Infinity, Infinity];
    const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (const { mesh } of bags[id])
      for (let i = 0; i < mesh.positions.length; i++) {
        const k = i % 3;
        min[k] = Math.min(min[k]!, mesh.positions[i]!);
        max[k] = Math.max(max[k]!, mesh.positions[i]!);
      }
    const centre: V3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    return {
      id,
      centre,
      meshes: bags[id].map(({ material, mesh, shadeOf, tearOf }) => {
        const n = mesh.positions.length / 3;
        const shade = new Float32Array(n);
        const tear = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          const p: V3 = [mesh.positions[3 * i]!, mesh.positions[3 * i + 1]!, mesh.positions[3 * i + 2]!];
          shade[i] = Math.min(1, Math.max(0.04, shadeOf(p)));
          tear[i] = Math.min(1, Math.max(0.04, tearOf(p)));
        }
        return { material, mesh: moved(mesh, [-centre[0], -centre[1], -centre[2]]), shade, tear };
      }),
    };
  });
}

/** How far a piece reaches below its middle, m, when it lies with an attitude: what it has to be lifted by to rest on the ground. */
export function reachBelow(piece: Piece, q: Quat): number {
  let lowest = 0;
  for (const { mesh } of piece.meshes)
    for (let i = 0; i < mesh.positions.length; i += 3) {
      const y = rotate(q, [mesh.positions[i]!, mesh.positions[i + 1]!, mesh.positions[i + 2]!])[1];
      if (y < lowest) lowest = y;
    }
  return -lowest;
}

/** Roll at which the tail rests on its body and one tip of the stabilizer, rad: from the proportions of the dressing, the same at every size. */
export function tailRest(): number {
  const tipUp = DRESSING.fin.root_D + DRESSING.stabilizer.atFinHeight * DRESSING.fin.height_D;
  const tipOut = DRESSING.stabilizer.semiSpan_D;
  return Math.acos(-0.5 / Math.hypot(tipUp, tipOut)) - Math.atan2(tipOut, tipUp);
}
