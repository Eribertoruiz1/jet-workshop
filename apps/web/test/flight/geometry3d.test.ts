/**
 * Brief 008, check 3: the meshes of the wing and the body measure what
 * `Aircraft` says (span, chords, sweep, length and diameter) within one part
 * in a million, for the three wings and for two sizes. The meshes measured
 * are the 32-bit arrays that go to the GPU.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bielatWing, type TestedWingId } from "@jet-workshop/physics";
import { ROTATION_LIMIT, makeAircraft, makePlaceholderEngine, type Aircraft } from "@jet-workshop/physics/flight";
import { loadDataset } from "@jet-workshop/validation";
import { TESTED_WINGS, allWingTables } from "../../src/flight/tables.ts";
import { aircraftLayout, aircraftParts, bodyMesh, gearExtension, wingMesh, type Part } from "../../src/flight/view3d/aircraft/parts.ts";
import { DRESSING } from "../../src/flight/view3d/aircraft/proportions.ts";
import { bounds, type MeshData } from "../../src/flight/view3d/aircraft/surfaces.ts";

const tables = allWingTables(loadDataset(readFileSync(new URL("../../../../packages/validation/data/bielat-l52b08.csv", import.meta.url), "utf8")));
const make = (wing: TestedWingId, area: number): Aircraft => makeAircraft({ wing: bielatWing(wing), aero: tables[wing], wingArea_m2: area, engine: makePlaceholderEngine({ staticThrust_N: 15000 }) });
const SIZES = [10, 60] as const;
const DEG = Math.PI / 180;
const PPM = 1e-6;

const near = (measured: number, expected: number, what: string): void => {
  expect(Math.abs(measured - expected) / Math.abs(expected), `${what}: mesh ${measured}, aircraft ${expected}`).toBeLessThan(PPM);
};

function vertices(m: MeshData): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i < m.positions.length; i += 3) out.push([m.positions[i]!, m.positions[i + 1]!, m.positions[i + 2]!]);
  return out;
}

/** World position of a part's vertices with the gear down. */
function placed(p: Part): [number, number, number][] {
  const o = p.hinge?.origin ?? [0, 0, 0];
  return vertices(p.mesh).map(([x, y, z]) => [x + o[0], y + o[1], z + o[2]]);
}

describe("check 3: the meshes of the body and the wing measure what Aircraft says", () => {
  const rows: string[] = [];
  for (const wing of TESTED_WINGS) {
    for (const area of SIZES) {
      it(`${wing} deg wing at ${area} m^2`, () => {
        const ac = make(wing, area);
        const layout = aircraftLayout(ac);
        const body = bounds(bodyMesh(ac));
        const length = body.max[0] - body.min[0];
        const diameterY = body.max[1] - body.min[1];
        const diameterZ = body.max[2] - body.min[2];
        near(length, ac.bodyLength_m, "body length");
        near(diameterY, ac.bodyDiameter_m, "body diameter, vertical");
        near(diameterZ, ac.bodyDiameter_m, "body diameter, lateral");
        // The nose tip is at the station origin and the body lies along the axis.
        near(body.max[0], layout.noseTip[0], "nose tip");
        near((body.max[1] + body.min[1]) / 2, layout.axisHeight_m, "body axis height");

        const w = wingMesh(ac);
        const v = vertices(w);
        const wb = bounds(w);
        const span = wb.max[2] - wb.min[2];
        near(span, ac.span_m, "span");
        const half = ac.span_m / 2;
        const root = v.filter(([, , z]) => Math.abs(z) < 1e-9);
        const tip = v.filter(([, , z]) => z > half * (1 - 1e-7));
        const chord = (pts: [number, number, number][]): number => Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0]));
        const rootChord = chord(root);
        const tipChord = chord(tip);
        near(rootChord, ac.rootChord_m, "root chord");
        near(tipChord, ac.tipChord_m, "tip chord");
        // +X is forward: the leading edge is the largest x of a section.
        const rootLe = Math.max(...root.map((p) => p[0]));
        const tipLe = Math.max(...tip.map((p) => p[0]));
        const sweep = Math.atan2(rootLe - tipLe, half) / DEG;
        near(sweep, ac.leadingEdgeSweepDeg, "leading-edge sweep");
        near(layout.noseTip[0] - rootLe, ac.apexStation_m, "apex station");
        // Mid height, no dihedral: the wing is symmetric about the body axis, at the root and at the tip.
        for (const pts of [root, tip]) {
          const ys = pts.map((p) => p[1] - layout.axisHeight_m);
          expect(Math.abs(Math.max(...ys) + Math.min(...ys))).toBeLessThan(1e-6 * ac.rootChord_m);
        }
        // Thickness ratio of the drawn section: the wing's own, 4 percent.
        const rootThickness = Math.max(...root.map((p) => p[1])) - Math.min(...root.map((p) => p[1]));
        expect(rootThickness / rootChord).toBeGreaterThan(0.99 * ac.wing.planform.thicknessRatio);
        expect(rootThickness / rootChord).toBeLessThan(1.01 * ac.wing.planform.thicknessRatio);
        // The reference area of the trapezoid measured on the mesh.
        near((span * (rootChord + tipChord)) / 2, ac.wingArea_m2, "wing area");
        rows.push(`${wing} deg, ${area} m^2: length ${length} (${ac.bodyLength_m}), diameter ${diameterY} (${ac.bodyDiameter_m}), span ${span} (${ac.span_m}), root ${rootChord} (${ac.rootChord_m}), tip ${tipChord} (${ac.tipChord_m}), sweep ${sweep} (${ac.leadingEdgeSweepDeg})`);
      });
    }
  }
  it("prints the measurements (mesh, then Aircraft in brackets)", () => {
    console.log(`check 3: mesh against Aircraft\n${rows.join("\n")}`);
    expect(rows.length).toBe(TESTED_WINGS.length * SIZES.length);
  });
});

describe("the parts of the dressed aircraft", () => {
  const ac = make("35", 25);
  const parts = aircraftParts(ac);
  const layout = aircraftLayout(ac);

  it("has the body and the wing as the only computed parts", () => {
    expect(parts.filter((p) => p.kind === "model").map((p) => p.name)).toEqual(["body", "wing"]);
    for (const name of ["canopy-glass", "canopy-frame", "fin", "stabilizer", "intake-left", "intake-right", "nozzle", "probe", "nose-tyre", "main-left-tyre", "main-right-tyre", "light-red", "light-green"]) {
      expect(parts.find((p) => p.name === name)?.kind, name).toBe("dressing");
    }
  });

  it("has finite positions, unit normals and triangles that face the way their normals point", () => {
    for (const p of parts) {
      const m = p.mesh;
      expect(m.indices.length, p.name).toBeGreaterThan(0);
      for (const x of m.positions) expect(Number.isFinite(x), p.name).toBe(true);
      for (let i = 0; i < m.normals.length; i += 3) expect(Math.hypot(m.normals[i]!, m.normals[i + 1]!, m.normals[i + 2]!), p.name).toBeCloseTo(1, 5);
      for (let t = 0; t < m.indices.length; t += 3) {
        const [a, b, c] = [m.indices[t]!, m.indices[t + 1]!, m.indices[t + 2]!];
        const P = (i: number): number[] => [m.positions[3 * i]!, m.positions[3 * i + 1]!, m.positions[3 * i + 2]!];
        const N = (i: number): number[] => [m.normals[3 * i]!, m.normals[3 * i + 1]!, m.normals[3 * i + 2]!];
        const [pa, pb, pc] = [P(a), P(b), P(c)];
        const e1 = [pb[0]! - pa[0]!, pb[1]! - pa[1]!, pb[2]! - pa[2]!];
        const e2 = [pc[0]! - pa[0]!, pc[1]! - pa[1]!, pc[2]! - pa[2]!];
        const face = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
        const n = [N(a), N(b), N(c)].reduce((s, v) => [s[0]! + v[0]!, s[1]! + v[1]!, s[2]! + v[2]!], [0, 0, 0]);
        expect(face[0]! * n[0]! + face[1]! * n[1]! + face[2]! * n[2]!, `${p.name} triangle ${t / 3}`).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("has a body whose normals point away from its axis and a wing whose normals point away from its plane", () => {
    const body = parts.find((p) => p.name === "body")!.mesh;
    for (let i = 0; i < body.positions.length; i += 3) {
      const radial = (body.positions[i + 1]! - layout.axisHeight_m) * body.normals[i + 1]! + body.positions[i + 2]! * body.normals[i + 2]!;
      expect(radial).toBeGreaterThanOrEqual(-1e-6);
    }
    const wing = parts.find((p) => p.name === "wing")!.mesh;
    for (let i = 0; i < wing.positions.length; i += 3) {
      const dy = wing.positions[i + 1]! - layout.axisHeight_m;
      if (Math.abs(dy) > 1e-4) expect(Math.sign(dy) * wing.normals[i + 1]!).toBeGreaterThanOrEqual(-1e-6);
    }
  });

  it("has a nozzle whose dark inside faces its axis and aft, so it is drawn when seen from behind", () => {
    const inside = parts.find((p) => p.name === "nozzle-inside")!.mesh;
    for (let i = 0; i < inside.positions.length; i += 3) {
      const dy = inside.positions[i + 1]! - layout.axisHeight_m;
      const dz = inside.positions[i + 2]!;
      const radial = dy * inside.normals[i + 1]! + dz * inside.normals[i + 2]!;
      // The wall faces the axis; the bottom of the pipe faces aft (-X).
      expect(radial, `vertex ${i / 3}`).toBeLessThanOrEqual(1e-6);
      expect(inside.normals[i]!, `vertex ${i / 3}`).toBeLessThanOrEqual(1e-6);
    }
    // Its bottom is behind the body's flat base, which would cover it otherwise.
    const body = parts.find((p) => p.name === "body")!.mesh;
    const bodyEnd = Math.min(...vertices(body).map((v) => v[0]));
    expect(Math.max(...vertices(inside).map((v) => v[0]))).toBeLessThan(bodyEnd);
  });

  it("stands on its wheels: with the model at height zero the three tyres touch the ground and nothing is below it", () => {
    const tyres = parts.filter((p) => p.name.endsWith("-tyre"));
    expect(tyres.length).toBe(3);
    for (const t of tyres) expect(Math.min(...placed(t).map((v) => v[1])), t.name).toBeCloseTo(0, 5);
    for (const p of parts) expect(Math.min(...placed(p).map((v) => v[1])), p.name).toBeGreaterThanOrEqual(-1e-5);
    // The main wheels are at the model's point along the route.
    const main = parts.find((p) => p.name === "main-right-tyre")!;
    const xs = placed(main).map((v) => v[0]);
    expect((Math.max(...xs) + Math.min(...xs)) / 2).toBeCloseTo(0, 5);
  });

  it("clears the runway when rotated to the model's limit on its main wheels", () => {
    for (const wing of TESTED_WINGS) {
      const rotated = aircraftParts(make(wing, 25));
      const c = Math.cos(ROTATION_LIMIT);
      const s = Math.sin(ROTATION_LIMIT);
      for (const p of rotated.filter((q) => !q.hinge)) {
        const lowest = Math.min(...placed(p).map(([x, y]) => x * s + y * c));
        expect(lowest, `${wing} deg, ${p.name}`).toBeGreaterThan(0);
      }
    }
  });

  it("scales with the body: every part of the 60 m^2 aircraft is the 10 m^2 one enlarged", () => {
    const small = aircraftParts(make("47", 10));
    const large = aircraftParts(make("47", 60));
    const k = Math.sqrt(60 / 10);
    for (let i = 0; i < small.length; i++) {
      const a = small[i]!.mesh.positions;
      const b = large[i]!.mesh.positions;
      expect(b.length).toBe(a.length);
      for (let j = 0; j < a.length; j += 97) expect(b[j]!, `${small[i]!.name} ${j}`).toBeCloseTo(a[j]! * k, 4);
    }
  });

  it("puts the gear down near the ground and up in the air", () => {
    expect(gearExtension(0)).toBe(1);
    expect(gearExtension(DRESSING.gear.downBelow_m)).toBe(1);
    expect(gearExtension(DRESSING.gear.upAbove_m)).toBe(0);
    expect(gearExtension(10000)).toBe(0);
    let last = 1;
    for (let h = 0; h <= 60; h += 0.5) {
      const e = gearExtension(h);
      expect(e).toBeLessThanOrEqual(last);
      last = e;
    }
  });
});
