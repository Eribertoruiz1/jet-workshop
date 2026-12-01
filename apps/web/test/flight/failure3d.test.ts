/**
 * Brief 009, piece 3: the held picture after a failure. Every part of it is a
 * pure function of the last state of the model and of the time since, and
 * none of it reaches the model.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bielatWing } from "@jet-workshop/physics";
import { DT, initialState, makeAircraft, makePlaceholderEngine, observe, step, type Aircraft, type FlightState, type Outcome } from "@jet-workshop/physics/flight";
import { loadDataset } from "@jet-workshop/validation";
import { fuelLoad, type Design } from "../../src/flight/Hangar.tsx";
import { SCENARIO } from "../../src/flight/scenario.ts";
import { allWingTables } from "../../src/flight/tables.ts";
import { aircraftLayout } from "../../src/flight/view3d/aircraft/parts.ts";
import { PIECE_IDS, reachBelow, wreckPieces } from "../../src/flight/view3d/aircraft/wreck.ts";
import { HOLD_GRACE_S, HOLD_S, bellySlide, failureCamera, failureFrame, failureKind, failureOf, fireStrength, holdSeconds, piecesOf, smokeStrength, wreckReach } from "../../src/flight/view3d/failure.ts";
import { poseOf } from "../../src/flight/view3d/pose.ts";
import { rotate } from "../../src/flight/view3d/quat.ts";
import { DIVE, DROP, SNAP, type FlightScript } from "../../src/flight/view3d/scripts.ts";

const tables = allWingTables(loadDataset(readFileSync(new URL("../../../../packages/validation/data/bielat-l52b08.csv", import.meta.url), "utf8")));
const build = (d: Design): Aircraft => makeAircraft({ wing: bielatWing(d.wing), aero: tables[d.wing], wingArea_m2: d.area_m2, engine: makePlaceholderEngine({ staticThrust_N: d.thrust_N }) });

function fly(script: FlightScript, seconds = 300): { state: FlightState; ac: Aircraft; design: Design } {
  const ac = build(script.design);
  let s = initialState(ac, fuelLoad(script.design, ac), SCENARIO);
  for (let i = 0; i < seconds / DT && !s.outcome; i++) s = step(s, script.controls(i, s, ac), ac, DT);
  return { state: s, ac, design: script.design };
}
const crash = fly(DIVE);
const drop = fly(DROP);
const snap = fly(SNAP);
const with_ = (s: FlightState, over: Partial<FlightState>): FlightState => ({ ...s, ...over });
const freeze = <T,>(x: T): T => {
  if (x && typeof x === "object" && !Object.isFrozen(x)) {
    Object.freeze(x);
    for (const v of Object.values(x)) freeze(v);
  }
  return x;
};

describe("check 4: which failures break the aircraft", () => {
  it("takes the kind from the outcome of the model", () => {
    expect(failureKind(crash.state)).toBe("ground-crash");
    expect(failureKind(drop.state)).toBe("hard-landing");
    expect(failureKind(snap.state)).toBe("wing-break");
    const kinds: [Outcome["kind"], string | null][] = [
      ["landed", null],
      ["no-takeoff", null],
      ["out-of-fuel", null],
      ["engine-failure", null],
      ["stall", "ground-crash"],
    ];
    for (const [kind, expected] of kinds) expect(failureKind(with_(crash.state, { outcome: { kind, t: 1 } as Outcome }))).toBe(expected);
    expect(failureKind(with_(crash.state, { outcome: null }))).toBeNull();
    expect(failureOf(with_(crash.state, { outcome: null }), crash.ac)).toBeNull();
    console.log("check 4:", JSON.stringify({ crash: crash.state.outcome, drop: drop.state.outcome, snap: snap.state.outcome }));
  });

  it("holds the picture four seconds at most", () => {
    for (const s of Object.values(HOLD_S)) expect(s).toBeLessThanOrEqual(4);
    expect(holdSeconds(crash.state)).toBe(HOLD_S["ground-crash"]);
    expect(holdSeconds(with_(crash.state, { outcome: null }))).toBe(0);
    expect(HOLD_GRACE_S).toBeLessThan(1);
  });
});

describe("check 4: what the last state drives", () => {
  it("the faster the impact, the farther the pieces; the steeper, the nearer", () => {
    let last = 0;
    for (let v = 10; v <= 400; v += 10) {
      const r = wreckReach(v, -10 * (Math.PI / 180), 10);
      expect(r).toBeGreaterThan(last);
      last = r;
    }
    expect(wreckReach(150, -80 * (Math.PI / 180), 10)).toBeLessThan(wreckReach(150, -5 * (Math.PI / 180), 10));
    // The same on the pieces themselves, for the same aircraft.
    const farthest = (vx: number): number => {
      const s = with_(crash.state, { vx });
      const f = failureOf(s, crash.ac)!;
      return Math.max(...failureFrame(f, 4).pieces.map((p) => p.position[0])) - s.x;
    };
    expect(farthest(60)).toBeLessThan(farthest(120));
    expect(farthest(120)).toBeLessThan(farthest(240));
    console.log(`check 4: farthest piece from the impact at 60, 120 and 240 m/s: ${[60, 120, 240].map((v) => farthest(v).toFixed(1)).join(", ")} m`);
  });

  it("no fuel, no fire; more fuel, more fire and more smoke", () => {
    expect(fireStrength(0)).toBe(0);
    expect(fireStrength(-1)).toBe(0);
    let last = 0;
    for (let kg = 1; kg <= 2000; kg += 50) {
      expect(fireStrength(kg)).toBeGreaterThan(last);
      expect(fireStrength(kg)).toBeLessThanOrEqual(1);
      last = fireStrength(kg);
    }
    expect(smokeStrength(700)).toBeGreaterThan(smokeStrength(0));
    for (let t = 0; t <= 4; t += 0.1) {
      const dry = failureFrame(failureOf(with_(crash.state, { fuel_kg: 0 }), crash.ac)!, t);
      expect(dry.billows.filter((b) => b.kind === "fire")).toEqual([]);
      expect(dry.scar!.burnt[2]).toBe(0);
    }
    const wet = failureFrame(failureOf(with_(crash.state, { fuel_kg: 700 }), crash.ac)!, 1.5);
    expect(wet.billows.some((b) => b.kind === "fire")).toBe(true);
    expect(wet.billows.some((b) => b.kind === "smoke")).toBe(true);
    expect(wet.billows.some((b) => b.kind === "dust")).toBe(true);
    // A hard landing and a wing failure burn nothing.
    for (const { state, ac } of [drop, snap]) for (let t = 0; t <= 4; t += 0.5) expect(failureFrame(failureOf(state, ac)!, t).billows.some((b) => b.kind === "fire")).toBe(false);
  });

  it("a wing folds the way it was loaded, and both halves fall behind", () => {
    const f = failureOf(snap.state, snap.ac)!;
    const span = (load: number): { y: number; x: number }[] => {
      const s = with_(snap.state, { outcome: { ...(snap.state.outcome as Extract<Outcome, { kind: "wing-break" }>), loadFactor: load } });
      const at = failureFrame(failureOf(s, snap.ac)!, 0.8);
      return (["wingRight", "wingLeft"] as const).map((id) => {
        const p = at.pieces.find((q) => q.id === id)!;
        const piece = f.pieces.get(id)!;
        const tip = rotate(p.quaternion, [0, 0, (id === "wingRight" ? 1 : -1) * Math.abs(piece.centre[2])]);
        return { y: tip[1], x: p.position[0] - s.x };
      });
    };
    for (const w of span(7.4)) expect(w.y).toBeGreaterThan(0.5);
    for (const w of span(-3.1)) expect(w.y).toBeLessThan(-0.5);
    const late = failureFrame(f, 4);
    const early = failureFrame(f, 0);
    for (const id of ["wingRight", "wingLeft"] as const) {
      const a = early.pieces.find((p) => p.id === id)!;
      const b = late.pieces.find((p) => p.id === id)!;
      expect(b.position[0]).toBeLessThan(a.position[0] - 0.8 * f.layout.length_m);
    }
    // The hull stays exactly where the model left it.
    expect(late.hull).toEqual({ position: poseOf(snap.state).position, quaternion: poseOf(snap.state).quaternion, wing: false });
  });

  it("a hard landing ends on its belly, without its legs, farther on the faster it was", () => {
    expect(bellySlide(90, 10)).toBeGreaterThan(bellySlide(60, 10));
    const f = failureOf(drop.state, drop.ac)!;
    const end = failureFrame(f, 4);
    const D = f.layout.diameter_m;
    // The axis is about half a diameter above the ground.
    expect(end.hull!.position[1] + f.layout.axisHeight_m).toBeGreaterThan(0.3 * D);
    expect(end.hull!.position[1] + f.layout.axisHeight_m).toBeLessThan(0.55 * D);
    expect(end.hull!.wing).toBe(true);
    expect(end.pieces.map((p) => p.id).sort()).toEqual(["legLeft", "legNose", "legRight"]);
  });
});

describe("check 4: how the pieces move", () => {
  it("start where they were on the aircraft, slide ahead, come down and stay down", () => {
    const f = failureOf(crash.state, crash.ac)!;
    const pose = poseOf(crash.state);
    for (const p of failureFrame(f, 0).pieces) {
      const c = rotate(pose.quaternion, f.pieces.get(p.id)!.centre);
      for (let k = 0; k < 3; k++) expect(p.position[k]!).toBeCloseTo(pose.position[k]! + c[k]!, 9);
      expect(p.quaternion[3]).toBeCloseTo(pose.quaternion[3], 12);
    }
    const paths = new Map<string, { y: number; x: number; v: number }>();
    let fastest = 0;
    for (let i = 1; i <= 480; i++) {
      for (const p of failureFrame(f, i / 120).pieces) {
        const before = paths.get(p.id);
        if (before) {
          // Never back, and never up off the ground: nothing bounces. (The nose is below the ground when the model stops, so its leg comes up to it.)
          if (p.id === "stubs") continue; // fixed to the middle of the body, and turns with it
          const rest = f.rest.get(p.id)!.position[1];
          expect(p.position[0]).toBeGreaterThanOrEqual(before.x - 1e-9);
          expect(p.position[1]).toBeLessThanOrEqual(Math.max(before.y, rest) + 1e-9);
          fastest = Math.max(fastest, (p.position[0] - before.x) * 120);
        }
        paths.set(p.id, { x: p.position[0], y: p.position[1], v: 0 });
      }
    }
    // Nothing goes faster than the aircraft was going.
    expect(fastest).toBeLessThanOrEqual(Math.hypot(crash.state.vx, crash.state.vz));
    // At rest on the ground, a little buried: not floating, not under it.
    for (const p of failureFrame(f, 4).pieces) {
      const below = reachBelow(f.pieces.get(p.id)!, p.quaternion);
      if (p.id !== "stubs") expect(p.position[1] - below).toBeLessThan(0);
      expect(p.position[1] - below).toBeGreaterThan(-0.1 * f.layout.diameter_m);
    }
    expect(failureFrame(f, 3.5).pieces).toEqual(failureFrame(f, 4).pieces);
  });

  it("go over the ground no faster than the aircraft was going, whatever the speed and the slope of the impact", () => {
    // As slow as the held picture's four seconds let them be.
    for (const [vx, vz] of [
      [8, -2],
      [-12, -3],
      [0, -40],
      [30, -60],
      [60, -4],
      [125, -8],
      [400, -90],
    ] as const) {
      const s = with_(crash.state, { vx, vz });
      const f = failureOf(s, crash.ac)!;
      const speed = Math.hypot(vx, vz);
      let before = failureFrame(f, 0);
      for (let i = 1; i <= 240; i++) {
        const now = failureFrame(f, i / 60);
        for (const p of now.pieces) {
          if (p.id === "stubs") continue; // fixed to the middle of the body, which is there
          const q = before.pieces.find((b) => b.id === p.id)!;
          expect(Math.hypot(p.position[0] - q.position[0], p.position[2] - q.position[2]) * 60).toBeLessThanOrEqual(speed * 1.001);
        }
        before = now;
      }
    }
  });

  it("a wing that fails low over the ground leaves its halves on it, not under it, and the legs where they were", () => {
    for (const load of [7.4, -3.1]) {
      const s = with_(snap.state, { h: 4, outcome: { ...(snap.state.outcome as Extract<Outcome, { kind: "wing-break" }>), loadFactor: load } });
      const f = failureOf(s, snap.ac)!;
      for (let t = 0; t <= 4; t += 0.1) {
        for (const p of failureFrame(f, t).pieces) {
          if (p.id === "stubs") continue;
          expect(p.position[1] - reachBelow(f.pieces.get(p.id)!, p.quaternion)).toBeGreaterThan(-0.1 * f.layout.diameter_m);
        }
      }
      expect(failureFrame(f, 4).pieces.map((p) => p.id).sort()).toEqual(["stubs", "wingLeft", "wingRight"]);
    }
  });

  it("are cut once for a shape, whatever the engine and the fuel", () => {
    const a = build(DIVE.design);
    const b = build({ ...DIVE.design, thrust_N: DIVE.design.thrust_N + 5000 });
    expect(piecesOf(b)).toBe(piecesOf(a));
    expect(piecesOf(build({ ...DIVE.design, area_m2: DIVE.design.area_m2 + 5 }))).not.toBe(piecesOf(a));
  });

  it("no pilot, few pieces, the whole aircraft in them", () => {
    const pieces = wreckPieces(crash.ac);
    expect(pieces.map((p) => p.id)).toEqual([...PIECE_IDS]);
    expect(pieces.length).toBeLessThanOrEqual(10);
    for (const p of pieces) {
      expect(p.meshes.length).toBeGreaterThan(0);
      expect(p.meshes.some((m) => m.material === "helmet")).toBe(false);
      for (const m of p.meshes) {
        expect(m.shade.length).toBe(m.mesh.positions.length / 3);
        for (const v of m.mesh.positions) expect(Number.isFinite(v)).toBe(true);
      }
    }
    // The wing halves reach the tips the model's own wing reaches.
    const span = crash.ac.span_m / 2;
    const right = pieces.find((p) => p.id === "wingRight")!;
    let out = 0;
    for (const m of right.meshes) if (m.material === "skinWing") for (let i = 2; i < m.mesh.positions.length; i += 3) out = Math.max(out, m.mesh.positions[i]! + right.centre[2]);
    expect(out).toBeCloseTo(span, 4);
  });

  it("the camera stands still and holds all of it in the picture, above the ground", () => {
    for (const { state, ac } of [crash, drop, snap]) {
      const f = failureOf(state, ac)!;
      const pose = failureCamera(f);
      expect(failureCamera(f)).toEqual(pose);
      expect(pose.position[1]).toBeGreaterThanOrEqual(1.7);
      const fwd = [pose.target[0] - pose.position[0], pose.target[1] - pose.position[1], pose.target[2] - pose.position[2]];
      const fl = Math.hypot(...fwd);
      const flat = Math.hypot(fwd[0]!, fwd[2]!);
      const right = [-fwd[2]! / flat, 0, fwd[0]! / flat];
      const tan = Math.tan((pose.fovDeg * Math.PI) / 360);
      for (const t of [0, 1, 2, 4]) {
        for (const p of failureFrame(f, t).pieces) {
          const d = [p.position[0] - pose.position[0], p.position[1] - pose.position[1], p.position[2] - pose.position[2]];
          const deep = (d[0]! * fwd[0]! + d[1]! * fwd[1]! + d[2]! * fwd[2]!) / fl;
          expect(deep).toBeGreaterThan(1);
          // Inside the picture across, at 16:9.
          expect(Math.abs((d[0]! * right[0]! + d[2]! * right[2]!) / deep)).toBeLessThan(tan * (16 / 9));
        }
      }
    }
  });
});

describe("check 4: the model is not touched", () => {
  it("the state is identical before and after the held picture, and the same failure gives the same picture", () => {
    for (const { state, ac, design } of [crash, drop, snap]) {
      const before = structuredClone({ ...state, scenario: SCENARIO, engine: null, engineOutput: state.engineOutput });
      freeze(state);
      const f = failureOf(state, ac)!;
      for (let t = 0; t <= 4; t += 1 / 60) failureFrame(f, t);
      failureCamera(f);
      expect({ ...state, scenario: SCENARIO, engine: null, engineOutput: state.engineOutput }).toEqual(before);
      // The model itself, asked to go on, does not move.
      expect(step(state, { throttle: 1, pitch: 1, afterburner: false }, ac, DT)).toBe(state);
      expect(observe(state, ac)).toEqual(observe(state, ac));
      const again = failureOf(state, build(design))!;
      expect(failureFrame(again, 1.234)).toEqual(failureFrame(f, 1.234));
    }
  });

  it("works for the three wings and for small and large aircraft", () => {
    for (const wing of ["10.8", "35", "47"] as const) {
      for (const area_m2 of [10, 60]) {
        const ac = build({ ...DIVE.design, wing, area_m2 });
        const f = failureOf(crash.state, ac)!;
        const L = aircraftLayout(ac).length_m;
        const end = failureFrame(f, 4);
        expect(end.pieces.map((p) => p.id).sort()).toEqual([...PIECE_IDS].sort());
        for (const p of end.pieces) {
          expect(p.position.every(Number.isFinite)).toBe(true);
          expect(p.position[1]).toBeGreaterThan(-0.1);
          expect(p.position[1]).toBeLessThan(0.4 * L);
        }
      }
    }
  });
});
