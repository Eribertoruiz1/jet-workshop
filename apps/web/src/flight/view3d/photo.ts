/**
 * Photo mode (development only): `flight.html?photo=<name>` puts the scene at
 * one instant of a scripted flight, with one camera, and draws one frame.
 * The same inputs give the same picture. The capture script uses it, and so
 * does the PM to audit (brief 008, "Modo foto").
 */

import { DT, initialState, step, type Aircraft, type FlightState } from "@jet-workshop/physics/flight";
import type { Design } from "../Hangar.tsx";
import { SCENARIO } from "../scenario.ts";
import { GATE1, type FlightScript } from "./scripts.ts";
import { rigidChase, type CameraShot } from "./stage.ts";

export interface Shot {
  readonly design: Design;
  /** The scripted flight and the instant of it, s; without a script the aircraft stands at the start. */
  readonly script?: FlightScript;
  readonly time_s?: number;
  /** Risk test only: moves the state somewhere the script does not reach, to look at the scene there. */
  readonly place?: (s: FlightState, params: URLSearchParams) => FlightState;
  readonly camera: (ac: Aircraft) => CameraShot;
  /** Draws the stand-in probes of the risk test. */
  readonly probes?: boolean;
}

const num = (p: URLSearchParams, key: string, fallback: number): number => {
  const v = Number(p.get(key));
  return p.has(key) && Number.isFinite(v) ? v : fallback;
};

const lowAlong: Shot["camera"] = (ac) => ({ offset: [-1.2 * ac.bodyLength_m, 0.35 * ac.bodyLength_m, 0.45 * ac.bodyLength_m], target: [4 * ac.bodyLength_m, 0.1 * ac.bodyLength_m, 0], fovDeg: 50 });

export const SHOTS: Record<string, Shot> = {
  // Risk test, with a box for the aircraft.
  "risk-start": { design: GATE1.design, camera: (ac) => rigidChase(ac.bodyLength_m), probes: true },
  "risk-climb": { design: GATE1.design, script: GATE1, time_s: 30, camera: (ac) => rigidChase(ac.bodyLength_m), probes: true },
  // The aircraft standing `x` metres along the route (default: on the second runway), moved by `dx` more.
  "risk-far": {
    design: GATE1.design,
    place: (s, p) => ({ ...s, x: num(p, "x", 60100) + num(p, "dx", 0) }),
    camera: lowAlong,
    probes: true,
  },
  // Looking along the runway from 2 m and down at it from 12 km, with the probes far away.
  "risk-low": { design: GATE1.design, place: (s, p) => ({ ...s, x: num(p, "x", 150) }), camera: lowAlong, probes: true },
  "risk-high": {
    design: GATE1.design,
    place: (s, p) => ({ ...s, phase: "air", x: num(p, "x", 1500), h: num(p, "h", 12000), vx: 250 }),
    camera: (ac) => ({ offset: [-1.5 * ac.bodyLength_m, 3 * ac.bodyLength_m, 0], target: [0.5 * ac.bodyLength_m, -4 * ac.bodyLength_m, 0], fovDeg: 22 }),
    probes: true,
  },
  "risk-horizon": {
    design: GATE1.design,
    place: (s, p) => ({ ...s, phase: "air", x: num(p, "x", 20000), h: num(p, "h", 3000), vx: 250 }),
    camera: (ac) => ({ offset: [-3 * ac.bodyLength_m, 1.0 * ac.bodyLength_m, 1.5 * ac.bodyLength_m], target: [30 * ac.bodyLength_m, -1.5 * ac.bodyLength_m, -4 * ac.bodyLength_m], fovDeg: 40 }),
    probes: true,
  },
};

/** Flies a script from the start to an instant. The model's own steps, nothing else. */
export function flyTo(ac: Aircraft, fuel_kg: number, script: FlightScript | undefined, time_s: number): FlightState {
  let s = initialState(ac, fuel_kg, SCENARIO);
  if (!script) return s;
  const steps = Math.round(time_s / DT);
  for (let i = 0; i < steps && !s.outcome; i++) s = step(s, script.controls(i, s, ac), ac, DT);
  return s;
}
