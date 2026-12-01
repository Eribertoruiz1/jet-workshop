/**
 * Photo mode (development only): `flight.html?photo=<name>` puts the scene at
 * one instant of a scripted flight, with one camera, and draws one frame.
 * The same inputs give the same picture. The capture script uses it, and so
 * does the PM to audit (brief 008, "Modo foto").
 */

import type { TestedWingId } from "@jet-workshop/physics";
import { DT, initialState, observe, step, type Aircraft, type FlightState } from "@jet-workshop/physics/flight";
import { defaultDesign, type Design } from "../Hangar.tsx";
import { LANDING_RUNWAY_START_M, SCENARIO } from "../scenario.ts";
import type { AircraftLayout } from "./aircraft/parts.ts";
import { HANGAR, type CameraPose } from "./camera.ts";
import { failureCamera, failureOf } from "./failure.ts";
import { CRUISE, DIVE, DROP, GATE1, SNAP, crossing, type FlightScript } from "./scripts.ts";
import type { SceneFrame } from "./stage.ts";
import { machCone } from "./symbols.ts";
import { failureSceneFrame, flightCamera, flightFrame, hangarFrame, viewStart, viewStep, type CameraKind, type ViewState } from "./view.ts";
import type { RunwayBox } from "./world/layout.ts";

export interface ShotContext {
  readonly aircraft: Aircraft;
  readonly layout: AircraftLayout;
  readonly runways: readonly RunwayBox[];
  readonly params: URLSearchParams;
}

export interface Shot {
  readonly design: Design;
  /** The scripted flight and the instant of it, s; without a script the aircraft stands at the start. */
  readonly script?: FlightScript;
  readonly time_s?: number;
  /** Risk test only: moves the state somewhere the script does not reach, to look at the scene there. */
  readonly place?: (s: FlightState, params: URLSearchParams) => FlightState;
  /** The camera of a flight shot: one of the page's cameras, or a fixed one given relative to the aircraft's point. */
  readonly camera?: CameraKind | ((ctx: ShotContext, s: FlightState) => CameraPose);
  /** A hangar shot: the aircraft on the apron, turned and seen from an elevation. */
  readonly hangar?: { readonly yawDeg: number; readonly elevationDeg?: number };
  readonly modelLayer?: boolean;
  /** The forces layer of the readouts */
  readonly forces?: boolean;
  /** Seconds after the instant, with the model standing still: the held picture after a flight has ended. */
  readonly after_s?: number;
  /** Draws the stand-in probes of the risk test. */
  readonly probes?: boolean;
}

const num = (p: URLSearchParams, key: string, fallback: number): number => {
  const v = Number(p.get(key));
  return p.has(key) && Number.isFinite(v) ? v : fallback;
};

/** A camera fixed to the aircraft's point: offsets in body lengths. */
const fixed =
  (offset: readonly [number, number, number], target: readonly [number, number, number], fovDeg: number) =>
  (ctx: ShotContext, s: FlightState): CameraPose => {
    const L = ctx.layout.length_m;
    return { position: [s.x + offset[0] * L, Math.max(s.h + offset[1] * L, 1.2), offset[2] * L], target: [s.x + target[0] * L, s.h + target[1] * L, target[2] * L], fovDeg };
  };

const lowAlong = fixed([-1.2, 0.35, 0.45], [4, 0.1, 0], 50);
const withWing = (wing: TestedWingId): Design => ({ ...defaultDesign, wing });
/** The whole first flight, from the first runway to the second. Its marks (apps/web/test/flight/scripts3d.test.ts): lift-off at 27.3 s, level at 104 s, descent from 297 s, touchdown at 543.09 s. */
const CROSSING = crossing(LANDING_RUNWAY_START_M);
const threeQuarter = fixed([-1.6, 0.25, -1.9], [0.2, 0.12, 0], 42);

export const SHOTS: Record<string, Shot> = {
  // The hangar: each wing, from three sides.
  "hangar-35-front": { design: withWing("35"), hangar: { yawDeg: HANGAR.startYawDeg } },
  "hangar-35-side": { design: withWing("35"), hangar: { yawDeg: 176, elevationDeg: 6 } },
  "hangar-35-rear": { design: withWing("35"), hangar: { yawDeg: 296, elevationDeg: 16 } },
  "hangar-47-front": { design: withWing("47"), hangar: { yawDeg: 136, elevationDeg: 22 } },
  "hangar-47-side": { design: withWing("47"), hangar: { yawDeg: 171, elevationDeg: 5 } },
  "hangar-47-rear": { design: withWing("47"), hangar: { yawDeg: 311, elevationDeg: 12 } },
  "hangar-10-front": { design: withWing("10.8"), hangar: { yawDeg: 101, elevationDeg: 8 } },
  "hangar-10-side": { design: withWing("10.8"), hangar: { yawDeg: 181, elevationDeg: 30 } },
  "hangar-10-rear": { design: withWing("10.8"), hangar: { yawDeg: 281, elevationDeg: 10 } },
  "hangar-model": { design: withWing("35"), hangar: { yawDeg: HANGAR.startYawDeg, elevationDeg: 14 }, modelLayer: true },

  // The first flight, from the first runway to the second.
  "flight-start": { design: CROSSING.design, script: CROSSING, time_s: 0, camera: "chase" },
  "flight-roll": { design: CROSSING.design, script: CROSSING, time_s: 19, camera: "chase" },
  "flight-liftoff": { design: CROSSING.design, script: CROSSING, time_s: 32.6, camera: threeQuarter },
  "flight-climb": { design: CROSSING.design, script: CROSSING, time_s: 62, camera: "chase" },
  "flight-approach": { design: CROSSING.design, script: CROSSING, time_s: 535, camera: "chase" },
  "flight-touchdown": { design: CROSSING.design, script: CROSSING, time_s: 543, camera: threeQuarter },
  "flight-tower": { design: CROSSING.design, script: CROSSING, time_s: 31, camera: "tower" },
  "flight-tower-roll": { design: CROSSING.design, script: CROSSING, time_s: 19, camera: "tower" },
  "flight-tower-climb": { design: CROSSING.design, script: CROSSING, time_s: 46, camera: "tower" },
  // The gate-1 aircraft: the cruise at 10 km and the pass through Mach 1.
  "flight-cruise": { design: CRUISE.design, script: CRUISE, time_s: 240, camera: fixed([3.5, 0.9, -4.5], [-3, 0, 0], 50) },
  // The fly-by camera in the cruise: the motion strip moves `t` over one pass.
  "flyby-cruise": { design: CRUISE.design, script: CRUISE, time_s: 240, camera: "flyby" },
  "flyby-low": { design: CROSSING.design, script: CROSSING, time_s: 26, camera: "flyby" },
  "flight-cruise-chase": { design: CRUISE.design, script: CRUISE, time_s: 240, camera: "chase" },
  "flight-mach1": { design: GATE1.design, script: GATE1, time_s: 59, camera: fixed([-0.4, 0.5, -3.4], [0.1, 0.1, 0], 46), forces: true },
  "flight-mach13": { design: GATE1.design, script: GATE1, time_s: 127, camera: fixed([-0.2, 0.55, -3.9], [0.15, 0.1, 0], 46), forces: true },
  "flight-mach1-chase": { design: GATE1.design, script: GATE1, time_s: 59, camera: "chase", forces: true },
  // A flight that ends on the ground beyond the runway.
  "flight-failure": { design: DIVE.design, script: DIVE, time_s: 90, after_s: 2.6 },
  "flight-wing-failure": { design: SNAP.design, script: SNAP, time_s: 90, after_s: 0.9 },
  "flight-hard-landing": { design: DROP.design, script: DROP, time_s: 90, after_s: 2.2 },
  // The wing beside the body, from above, from behind and from below (brief 009, piece 2).
  "wing-above": { design: CROSSING.design, script: CROSSING, time_s: 150, camera: fixed([-0.55, 1.5, -1.25], [-0.22, 0.1, -0.08], 40) },
  "wing-behind": { design: CROSSING.design, script: CROSSING, time_s: 150, camera: fixed([-1.75, 0.62, -0.75], [0.1, 0.1, 0.02], 36) },
  "wing-below": { design: CROSSING.design, script: CROSSING, time_s: 150, camera: fixed([-0.35, -1.0, -1.6], [-0.15, 0.12, 0], 40) },
  "flight-dust": { design: CROSSING.design, script: CROSSING, time_s: 17, camera: threeQuarter },

  // The clouds: from the runway, from the side, from above, and while the aircraft goes through their layers.
  "clouds-below": { design: GATE1.design, place: (s, p) => ({ ...s, phase: "air", x: num(p, "x", 8000), h: num(p, "h", 900), vx: 200 }), camera: fixed([-3, 0.4, 0.8], [6, 1.6, 0], 60) },
  "clouds-level": { design: GATE1.design, place: (s, p) => ({ ...s, phase: "air", x: num(p, "x", 20000), h: num(p, "h", 3300), vx: 250 }), camera: fixed([-3, 0.5, 0.4], [6, 0.2, 0], 55) },
  "clouds-above": { design: GATE1.design, place: (s, p) => ({ ...s, phase: "air", x: num(p, "x", 25000), h: num(p, "h", 7000), vx: 250 }), camera: fixed([-3, 0.7, 0.4], [6, -1.5, 0], 55) },
  "clouds-wisps": { design: GATE1.design, place: (s, p) => ({ ...s, phase: "air", x: num(p, "x", 40000), h: num(p, "h", 10000), vx: 250 }), camera: fixed([-2.5, 0.5, 0], [6, 0.2, 0], 55) },
  "clouds-crossing": { design: GATE1.design, script: GATE1, time_s: 88, camera: "chase" },
  // The apron and its buildings, from above and from where a person stands.
  "apron-above": { design: CROSSING.design, place: (s) => ({ ...s, x: 410 }), camera: (): CameraPose => ({ position: [180, 120, 60], target: [470, 0, -230], fovDeg: 50 }) },
  "apron-eye": { design: CROSSING.design, place: (s) => ({ ...s, x: 410 }), camera: (): CameraPose => ({ position: [330, 1.8, -215], target: [600, 8, -240], fovDeg: 50 }) },
  "tower-close": { design: CROSSING.design, place: (s) => ({ ...s, x: 640 }), camera: (): CameraPose => ({ position: [655, 1.8, -130], target: [702, 9, -168], fovDeg: 42 }) },
  "debug-side": { design: GATE1.design, place: (s, p) => ({ ...s, phase: "air", x: num(p, "x", 30000), h: num(p, "h", 10000), vx: 250 }), camera: fixed([0, 0.5, -3], [0, -0.6, 30], 60) },
  // Risk test: the same views as with the box, kept to check the floating origin and the depth buffer.
  "risk-far": { design: GATE1.design, place: (s, p) => ({ ...s, x: num(p, "x", 60100) + num(p, "dx", 0) }), camera: lowAlong, probes: true },
  "risk-low": { design: GATE1.design, place: (s, p) => ({ ...s, x: num(p, "x", 150) }), camera: lowAlong, probes: true },
  "risk-high": { design: GATE1.design, place: (s, p) => ({ ...s, phase: "air", x: num(p, "x", 1500), h: num(p, "h", 12000), vx: 250 }), camera: fixed([-1.5, 3, 0], [0.5, -4, 0], 22), probes: true },
  "risk-horizon": { design: GATE1.design, place: (s, p) => ({ ...s, phase: "air", x: num(p, "x", 20000), h: num(p, "h", 3000), vx: 250 }), camera: fixed([-3, 1, 1.5], [30, -1.5, -4], 40), probes: true },
};

/** Flies a script from the start to an instant, with the view following. The model's own steps, nothing else. */
export function fly(ac: Aircraft, fuel_kg: number, script: FlightScript | undefined, time_s: number): { state: FlightState; view: ViewState; throttle: number } {
  let state = initialState(ac, fuel_kg, SCENARIO);
  let view = viewStart;
  // The throttle the readouts show: the one last commanded, as in the page.
  let throttle = 0;
  if (!script) return { state, view, throttle };
  const steps = Math.round(time_s / DT);
  for (let i = 0; i < steps && !state.outcome; i++) {
    const controls = script.controls(i, state, ac);
    throttle = Math.min(1, Math.max(0, controls.throttle));
    state = step(state, controls, ac, DT);
    view = viewStep(view, state, ac, DT);
  }
  return { state, view, throttle };
}

/** The frame of a shot. */
export function shotFrame(shot: Shot, ctx: ShotContext, fuel_kg: number): { frame: SceneFrame; state: FlightState | null; camera: CameraKind | null; throttle: number; view: ViewState | null; held: boolean } {
  if (shot.hangar) return { frame: hangarFrame(ctx.layout, shot.hangar.yawDeg, shot.hangar.elevationDeg ?? HANGAR.elevationDeg, shot.modelLayer === true), state: null, camera: null, throttle: 0, view: null, held: false };
  // `t` in the address moves the instant: the motion strips are the same shot at five times.
  const flown = fly(ctx.aircraft, fuel_kg, shot.script, num(ctx.params, "t", shot.time_s ?? 0));
  const state = shot.place ? shot.place(flown.state, ctx.params) : flown.state;
  const after = num(ctx.params, "after", shot.after_s ?? 0);
  // After a failure, the held picture the page shows: the camera has let go of the aircraft.
  const failure = after > 0 ? failureOf(state, ctx.aircraft) : null;
  if (failure) return { frame: failureSceneFrame(failure, failureCamera(failure), after, flown.view, state.t + after), state, camera: null, throttle: flown.throttle, view: flown.view, held: true };
  const camera = typeof shot.camera === "function" ? shot.camera(ctx, state) : flightCamera(state, flown.view, ctx.layout, ctx.runways, { camera: shot.camera ?? "chase" });
  const cone = machCone(observe(state, ctx.aircraft), ctx.aircraft, state, ctx.layout.axisHeight_m, shot.forces === true);
  return { frame: flightFrame(state, camera, shot.modelLayer === true, flown.view, state.t + after, cone), state, camera: typeof shot.camera === "function" ? null : (shot.camera ?? "chase"), throttle: flown.throttle, view: flown.view, held: state.outcome !== null && state.outcome.kind !== "landed" };
}
