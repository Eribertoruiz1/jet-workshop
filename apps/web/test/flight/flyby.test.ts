/**
 * Brief 009, piece 1: the fly-by camera. It stands at a point of the air,
 * ahead of the aircraft and to one side, sees it arrive, pass and leave, and
 * stands again ahead only then. Between two stands it does not move: that is
 * what makes the speed on screen the real one.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bielatWing } from "@jet-workshop/physics";
import { DT, initialState, makeAircraft, makePlaceholderEngine, step, type Aircraft, type FlightState } from "@jet-workshop/physics/flight";
import { loadDataset } from "@jet-workshop/validation";
import { fuelLoad, type Design } from "../../src/flight/Hangar.tsx";
import { LANDING_RUNWAY_START_M, SCENARIO } from "../../src/flight/scenario.ts";
import { allWingTables } from "../../src/flight/tables.ts";
import { aircraftLayout } from "../../src/flight/view3d/aircraft/parts.ts";
import { FLYBY, flybyPassed, flybyPose, flybyStart, flybyStep, type Flyby, type Mover } from "../../src/flight/view3d/camera.ts";
import type { V3 } from "../../src/flight/view3d/pose.ts";
import { CRUISE, DIVE, crossing, type FlightScript } from "../../src/flight/view3d/scripts.ts";
import { CAMERAS, nextCamera, viewStart, viewStep, type ViewState } from "../../src/flight/view3d/view.ts";

const tables = allWingTables(loadDataset(readFileSync(new URL("../../../../packages/validation/data/bielat-l52b08.csv", import.meta.url), "utf8")));
const build = (d: Design): Aircraft => makeAircraft({ wing: bielatWing(d.wing), aero: tables[d.wing], wingArea_m2: d.area_m2, engine: makePlaceholderEngine({ staticThrust_N: d.thrust_N }) });
const dist = (a: V3, b: V3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Flies a script and calls back after each step with the state and the view's fly-by rig before and after it. */
function fly(script: FlightScript, seconds: number, each: (s: FlightState, before: Flyby, after: Flyby, mover: Mover) => void): void {
  const ac = build(script.design);
  const layout = aircraftLayout(ac);
  let s = initialState(ac, fuelLoad(script.design, ac), SCENARIO);
  let view: ViewState = viewStart;
  for (let i = 0; i < seconds / DT && !s.outcome; i++) {
    s = step(s, script.controls(i, s, ac), ac, DT);
    const next = viewStep(view, s, ac, DT);
    const mover: Mover = { position: [s.x, s.h, 0], velocity: [s.vx, s.vz, 0], length_m: layout.length_m, axisHeight_m: layout.axisHeight_m };
    each(s, view.flyby, next.flyby, mover);
    view = next;
  }
}

describe("check 3: the fly-by camera", () => {
  for (const [name, script, seconds] of [
    ["the first flight: the roll, the take-off and the climb", crossing(LANDING_RUNWAY_START_M), 150],
    ["the climb to 10 km and the cruise there", CRUISE, 220],
    ["a flight that ends in the ground", DIVE, 80],
  ] as const) {
    it(`does not move between two stands, stands again only once the aircraft has passed, and never below the ground: ${name}`, () => {
      let stands = 0;
      let moved = 0;
      let early = 0;
      let lowest = Number.POSITIVE_INFINITY;
      fly(script, seconds, (_s, before, after, mover) => {
        lowest = Math.min(lowest, after.position[1]);
        if (after.stands === before.stands) {
          if (dist(after.position, before.position) !== 0) moved++;
        } else {
          stands++;
          // Worked out here and not with the camera's own rule: the aircraft is going away from it, and already several lengths off.
          const off = [0, 1, 2].map((k) => mover.position[k]! - before.position[k]!);
          const leaving = off.reduce((a, o, k) => a + o * mover.velocity[k]!, 0) > 0;
          if (before.stands > 0 && !(leaving && Math.hypot(...off) > 3 * mover.length_m)) early++;
        }
      });
      console.log(`check 3 (${name}): ${stands} stands, lowest ${lowest.toFixed(2)} m`);
      expect(moved).toBe(0);
      expect(early).toBe(0);
      expect(stands).toBeGreaterThan(3);
      expect(lowest).toBeGreaterThanOrEqual(FLYBY.floor_m);
    }, 30000);
  }

  it("has passed only when the aircraft is leaving it and already far", () => {
    const rig: Flyby = { position: [1000, 500, -25], heading: [1, 0], side: -1, stands: 1 };
    const at = (x: number, vx: number): Mover => ({ position: [x, 500, 0], velocity: [vx, 0, 0], length_m: 10, axisHeight_m: 1.4 });
    expect(flybyPassed(rig, at(700, 240))).toBe(false); // coming
    expect(flybyPassed(rig, at(1000, 240))).toBe(false); // abeam
    expect(flybyPassed(rig, at(1100, 240))).toBe(false); // just past
    expect(flybyPassed(rig, at(1000 + 240 * FLYBY.trail_s + 60, 240))).toBe(true); // gone
    expect(flybyPassed(rig, at(1000 - 240 * FLYBY.trail_s - 60, 240))).toBe(false); // as far, but still coming
  });

  it("stands ahead of the aircraft, where it will pass, to one side of its path", () => {
    const m: Mover = { position: [5000, 10000, 0], velocity: [240, 0, 0], length_m: 9.8, axisHeight_m: 1.37 };
    const rig = flybyStep(flybyStart, m);
    expect(rig.stands).toBe(1);
    expect(rig.position[0] - m.position[0]).toBeCloseTo(240 * FLYBY.lead_s, 6);
    expect(Math.abs(rig.position[2])).toBeGreaterThan(1.5 * m.length_m);
    // A pure function of what it is given.
    expect(flybyStep(flybyStart, m)).toEqual(rig);
    // An aircraft that stands still keeps the camera where it is, for ever.
    const still: Mover = { ...m, position: [0, 0, 0], velocity: [0, 0, 0] };
    let parked = flybyStep(flybyStart, still);
    const first = parked;
    for (let i = 0; i < 2400; i++) parked = flybyStep(parked, still);
    expect(parked).toEqual(first);
    expect(parked.position[1]).toBeGreaterThanOrEqual(FLYBY.floor_m);
  });

  it("follows the pass with part of its turn, so the aircraft crosses the picture and stays in it", () => {
    const m = (x: number): Mover => ({ position: [x, 10000, 0], velocity: [240, 0, 0], length_m: 9.8, axisHeight_m: 1.37 });
    const rig = flybyStep(flybyStart, m(0));
    const aspect = 16 / 9;
    // Where the aircraft falls across the picture, -1 at one edge and 1 at the other.
    const across = (x: number): number => {
      const pose = flybyPose(rig, m(x));
      const f: V3 = [pose.target[0] - pose.position[0], pose.target[1] - pose.position[1], pose.target[2] - pose.position[2]];
      const fl = Math.hypot(...f);
      const flat = Math.hypot(f[0], f[2]);
      const r: V3 = [-f[2] / flat, 0, f[0] / flat];
      const d: V3 = [x - pose.position[0], 10000 + 1.37 - pose.position[1], -pose.position[2]];
      const deep = (d[0] * f[0] + d[1] * f[1] + d[2] * f[2]) / fl;
      expect(deep).toBeGreaterThan(0);
      return (d[0] * r[0] + d[2] * r[2]) / deep / (Math.tan((pose.fovDeg * Math.PI) / 360) * aspect);
    };
    const abeam = rig.position[0];
    const seen: number[] = [];
    for (let x = abeam - 400; x <= abeam + 400; x += 5) {
      const s = across(x);
      expect(Math.abs(s)).toBeLessThan(0.98);
      seen.push(s);
    }
    // It crosses from one side to the other, in one sense, and through the middle abeam.
    const sign = Math.sign(seen[seen.length - 1]! - seen[0]!);
    for (let i = 1; i < seen.length; i++) expect(Math.sign(seen[i]! - seen[i - 1]!)).toBe(sign);
    expect(Math.abs(across(abeam))).toBeLessThan(0.02);
    expect(Math.abs(seen[seen.length - 1]! - seen[0]!) / 2).toBeGreaterThan(0.4);
  });

  it("is the second of the three cameras the C key goes through", () => {
    expect(CAMERAS).toEqual(["chase", "flyby", "tower"]);
    expect(nextCamera("chase")).toBe("flyby");
    expect(nextCamera("flyby")).toBe("tower");
    expect(nextCamera("tower")).toBe("chase");
  });
});
