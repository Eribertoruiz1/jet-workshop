/**
 * The scripted flights the 3D captures use (brief 008): they fly the real
 * model. The gate-1 script here is the one of brief 006, checked against the
 * figures of that brief's checkpoint; the crossing takes off from the first
 * runway and lands on the second.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bielatWing } from "@jet-workshop/physics";
import { DT, initialState, makeAircraft, makePlaceholderEngine, observe, step, type Aircraft, type FlightState } from "@jet-workshop/physics/flight";
import { loadDataset } from "@jet-workshop/validation";
import { fuelLoad, type Design } from "../../src/flight/Hangar.tsx";
import { LANDING_RUNWAY_START_M, RUNWAY_LENGTH_M, SCENARIO } from "../../src/flight/scenario.ts";
import { allWingTables } from "../../src/flight/tables.ts";
import { CRUISE, DIVE, GATE1, crossing, type FlightScript } from "../../src/flight/view3d/scripts.ts";

const tables = allWingTables(loadDataset(readFileSync(new URL("../../../../packages/validation/data/bielat-l52b08.csv", import.meta.url), "utf8")));
const build = (d: Design): Aircraft => makeAircraft({ wing: bielatWing(d.wing), aero: tables[d.wing], wingArea_m2: d.area_m2, engine: makePlaceholderEngine({ staticThrust_N: d.thrust_N }) });

function fly(script: FlightScript, seconds: number, each?: (s: FlightState, ac: Aircraft, i: number) => void): { state: FlightState; ac: Aircraft } {
  const ac = build(script.design);
  let s = initialState(ac, fuelLoad(script.design, ac), SCENARIO);
  for (let i = 0; i < seconds / DT && !s.outcome; i++) {
    s = step(s, script.controls(i, s, ac), ac, DT);
    each?.(s, ac, i);
  }
  return { state: s, ac };
}

describe("the scripted flights of the captures", () => {
  it("flies the gate-1 script of brief 006 to the figures of its checkpoint", () => {
    let at60: FlightState | null = null;
    const { state, ac } = fly(GATE1, 120, (s, _ac, i) => {
      if (i + 1 === Math.round(60 / DT)) at60 = s;
    });
    expect(state.records.liftoff!.t).toBe(12.870178600828945);
    expect(state.records.liftoff!.speed_m_s).toBe(98.94783284994669);
    expect(at60!.h).toBe(1504.49471656442);
    expect(observe(at60!, ac).mach).toBe(1.0543363747336183);
    expect(state.records.maxMach).toBe(1.288482817195051);
  });

  it("crosses from the first runway to the second and lands on it, with the hangar's starting aircraft", () => {
    const marks: Record<string, number> = {};
    let top = 0;
    const { state, ac } = fly(crossing(LANDING_RUNWAY_START_M), 900, (s) => {
      top = Math.max(top, s.h);
      if (marks.liftoff === undefined && s.phase === "air") marks.liftoff = s.t;
      if (marks.gearUp === undefined && s.h > 45) marks.gearUp = s.t;
      if (marks.level === undefined && s.h > 1450) marks.level = s.t;
      if (marks.descent === undefined && marks.level !== undefined && s.h < 1400) marks.descent = s.t;
      if (marks.short === undefined && marks.descent !== undefined && s.h < 150) marks.short = s.t;
      if (marks.flare === undefined && marks.descent !== undefined && s.h < 14) marks.flare = s.t;
    });
    const o = state.outcome;
    console.log("crossing:", JSON.stringify({ outcome: o, x: state.x, top, fuel_kg: state.fuel_kg, maxMach: state.records.maxMach, marks }));
    expect(o?.kind).toBe("landed");
    expect(state.x).toBeGreaterThan(LANDING_RUNWAY_START_M);
    expect(state.x).toBeLessThan(LANDING_RUNWAY_START_M + RUNWAY_LENGTH_M);
    if (o?.kind === "landed") expect(o.sink_m_s).toBeLessThan(ac.limits.gearSink_m_s);
    expect(state.theta).toBeGreaterThanOrEqual(0);
    expect(top).toBeGreaterThan(1400);
    expect(top).toBeLessThan(1700);
  }, 30000);

  it("climbs the gate-1 aircraft to 10 km and holds it there", () => {
    const samples: string[] = [];
    const { state, ac } = fly(CRUISE, 420, (s, a, i) => {
      if ((i + 1) % (30 / DT) === 0) samples.push(`${s.t.toFixed(0)} s: ${s.h.toFixed(0)} m, M ${observe(s, a).mach.toFixed(3)}, x ${(s.x / 1000).toFixed(1)} km`);
    });
    console.log(`cruise:\n${samples.join("\n")}`);
    expect(state.outcome).toBeNull();
    expect(Math.abs(state.h - 10000)).toBeLessThan(150);
    expect(observe(state, ac).mach).toBeGreaterThan(0.6);
  }, 30000);

  it("ends the failing flight on the ground beyond the runway", () => {
    const { state } = fly(DIVE, 200);
    console.log("dive:", JSON.stringify({ outcome: state.outcome, x: state.x }));
    expect(state.outcome?.kind).toBe("crash");
    expect(state.x).toBeGreaterThan(RUNWAY_LENGTH_M);
  });
});
