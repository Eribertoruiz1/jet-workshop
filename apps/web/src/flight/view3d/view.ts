/**
 * From the flight to a frame of the scene. Pure, no GPU.
 *
 * The view keeps a little state of its own between steps of the model: the
 * chase camera's lag, where the fly-by camera stands, the dust raised on the
 * runway and the contrail left behind. It is advanced in the same fixed steps as the model, so it depends
 * on the flight and not on the frame rate, and a photo of an instant can be
 * made again exactly. It never feeds back into the model.
 */

import { observe, type Aircraft, type FlightState } from "@jet-workshop/physics/flight";
import { aircraftLayout, gearExtension, type AircraftLayout } from "./aircraft/parts.ts";
import { HANGAR, chaseBlend, chasePose, chaseStart, chaseStep, flightElevation, flybyPose, flybyStart, flybyStep, hangarPose, lookAhead, towerPose, type CameraPose, type ChaseRig, type Flyby, type Look, type Subject } from "./camera.ts";
import { contrailStrength, dustStrength } from "./effects.ts";
import { failureFrame, type Failure } from "./failure.ts";
import { poseOf, velocityOf, type PlanarState, type Quat, type V3 } from "./pose.ts";
import type { SceneFrame } from "./stage.ts";
import { nearestRunway, type RunwayBox } from "./world/layout.ts";
import type { ConeFrame } from "./world/machCone.ts";
import { towerEye } from "./world/site.ts";
import { skylineFrom } from "./world/terrain.ts";
import { CONTRAIL_LIFE_S, DUST_LIFE_S, MAX_PUFFS, MAX_TRAIL, type Puff, type TrailPoint } from "./world/trails.ts";

const DEG = Math.PI / 180;
/** Steps of the model between two puffs of dust, and between two points of the contrail. */
export const DUST_EVERY = 5;
export const CONTRAIL_EVERY = 6;

export interface ViewState {
  readonly rig: ChaseRig;
  readonly flyby: Flyby;
  readonly dust: readonly Puff[];
  readonly contrail: readonly TrailPoint[];
  /** Steps of the model taken */
  readonly steps: number;
}

export const viewStart: ViewState = { rig: chaseStart, flyby: flybyStart, dust: [], contrail: [], steps: 0 };

const layouts = new WeakMap<Aircraft, AircraftLayout>();
function layoutOf(ac: Aircraft): AircraftLayout {
  let l = layouts.get(ac);
  if (!l) {
    l = aircraftLayout(ac);
    layouts.set(ac, l);
  }
  return l;
}

/** A number in 0..1 that depends only on its argument: the same step always gives the same puff. */
export function scatter(n: number): number {
  const s = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** Advances the view by one step of the model, from the state the model has just reached. */
export function viewStep(view: ViewState, state: FlightState, aircraft: Aircraft, dt: number): ViewState {
  const rig = chaseStep(view.rig, flightElevation(state.vx, state.vz, state.phase === "ground"), dt);
  const steps = view.steps + 1;
  const body = layoutOf(aircraft);
  const flyby = flybyStep(view.flyby, { position: poseOf(state).position, velocity: velocityOf(state), length_m: body.length_m, axisHeight_m: body.axisHeight_m });
  let dust = view.dust;
  let contrail = view.contrail;
  const puffNow = steps % DUST_EVERY === 0;
  const trailNow = steps % CONTRAIL_EVERY === 0;
  if (puffNow || trailNow) {
    const o = observe(state, aircraft);
    const L = body.length_m;
    if (puffNow) {
      const fresh: Puff[] = [];
      const strength = dustStrength(state.phase === "ground", o.speed_m_s, o.thrust_N, o.weight_N);
      if (strength > 0.03) {
        const seed = scatter(steps);
        fresh.push({ position: [state.x - (0.35 + 0.5 * seed) * L, 0, (scatter(steps * 3 + 1) - 0.5) * 0.5 * L], born: state.t, strength, seed });
      }
      if (fresh.length || dust.length) dust = [...dust.filter((p) => state.t - p.born < DUST_LIFE_S), ...fresh].slice(-MAX_PUFFS);
    }
    if (trailNow) {
      const strength = contrailStrength(o.air.temperature_K, o.thrust_N);
      const last = contrail[contrail.length - 1];
      // The trail is laid while it forms, and closed with one faint point when it stops.
      // A trail that forms again after it stopped is a new one: the ribbon must not bridge the warm air between the two.
      if (strength > 0 && last && last.strength === 0) contrail = [];
      if (strength > 0 || (last && last.strength > 0)) {
        const pose = poseOf(state);
        const n = body.nozzleExit;
        const exit: V3 = [pose.position[0] + pose.forward[0] * n[0] + pose.up[0] * n[1], pose.position[1] + pose.forward[1] * n[0] + pose.up[1] * n[1], 0];
        contrail = [...contrail.filter((p) => state.t - p.born < CONTRAIL_LIFE_S), { position: exit, born: state.t, strength }].slice(-MAX_TRAIL);
      } else if (contrail.length && state.t - contrail[contrail.length - 1]!.born >= CONTRAIL_LIFE_S) {
        contrail = [];
      }
    }
  }
  return { rig, flyby, dust, contrail, steps };
}

/** The view between two steps: the chase camera is blended; where the fly-by camera stands, the dust and the trail are those of the later step. */
export function viewBlend(a: ViewState, b: ViewState, k: number): ViewState {
  return { ...b, rig: chaseBlend(a.rig, b.rig, k) };
}

export function subjectOf(state: PlanarState, layout: Pick<AircraftLayout, "length_m" | "axisHeight_m">): Subject {
  return { position: poseOf(state).position, length_m: layout.length_m, axisHeight_m: layout.axisHeight_m };
}

/** The page's cameras, in the order the C key goes through them. */
export const CAMERAS = ["chase", "flyby", "tower"] as const;
export type CameraKind = (typeof CAMERAS)[number];

export function nextCamera(camera: CameraKind): CameraKind {
  return CAMERAS[(CAMERAS.indexOf(camera) + 1) % CAMERAS.length]!;
}

export interface FlightView {
  readonly camera: CameraKind;
  readonly look?: Look;
  readonly fovDeg?: number;
  readonly shake?: V3;
  readonly modelLayer?: boolean;
}

const skylines = new Map<number, (dx: number, dz: number) => number>();
/** The skyline from a runway's control tower, worked out the first time it is asked for. */
export function towerSkyline(runway: RunwayBox): (dx: number, dz: number) => number {
  let s = skylines.get(runway.start_m);
  if (!s) {
    const eye = towerEye(runway);
    s = skylineFrom(eye[0], eye[1]);
    skylines.set(runway.start_m, s);
  }
  return s;
}

/** The camera of a flight frame. */
export function flightCamera(state: PlanarState, view: ViewState, layout: Pick<AircraftLayout, "length_m" | "axisHeight_m">, runways: readonly RunwayBox[], options: FlightView): CameraPose {
  const subject = subjectOf(state, layout);
  if (options.camera === "flyby") return flybyPose(view.flyby, subject);
  if (options.camera === "tower") {
    const runway = nearestRunway(runways, state.x);
    return towerPose(runway, subject, towerSkyline(runway));
  }
  return chasePose(view.rig, subject, options.look ?? lookAhead, options.fovDeg, options.shake);
}

/** A frame of the flight: the aircraft where the model says, a camera, and what the flight has left in the air at a time of the flight. */
export function flightFrame(state: PlanarState, camera: CameraPose, modelLayer = false, view: ViewState = viewStart, time_s = 0, cone: ConeFrame | null = null): SceneFrame {
  const pose = poseOf(state);
  return { aircraft: { position: pose.position, quaternion: pose.quaternion }, camera, gear: gearExtension(state.h), crew: true, modelLayer, effects: { time_s, dust: view.dust, contrail: view.contrail }, cone };
}

/** The held picture after a failure, `t` seconds after the model stopped. The state is read, never changed. */
export function failureSceneFrame(f: Failure, camera: CameraPose, t: number, view: ViewState, time_s: number): SceneFrame {
  const frame = failureFrame(f, t);
  const pose = poseOf(f.state);
  return {
    aircraft: { position: frame.hull?.position ?? pose.position, quaternion: frame.hull?.quaternion ?? pose.quaternion },
    camera,
    gear: gearExtension(f.state.h),
    crew: false,
    modelLayer: false,
    effects: { time_s, dust: view.dust, contrail: view.contrail },
    failure: frame,
  };
}

/** The aircraft's attitude on the apron: level, turned `yawDeg` to the left of the route's direction. */
export function apronAttitude(yawDeg: number): Quat {
  const half = (yawDeg * DEG) / 2;
  return [0, Math.sin(half), 0, Math.cos(half)];
}

/** A frame of the hangar: the aircraft on the apron, turned by dragging, and the fixed camera. */
export function hangarFrame(layout: AircraftLayout, yawDeg: number, elevationDeg: number, modelLayer: boolean): SceneFrame {
  const position: V3 = [HANGAR.spot[0], 0, HANGAR.spot[1]];
  const yaw = yawDeg * DEG;
  // The centre of the aircraft's bulk, turned with it.
  const c = layout.centre;
  const centre: V3 = [position[0] + c[0] * Math.cos(yaw) + c[2] * Math.sin(yaw), c[1] * 0.92, position[2] - c[0] * Math.sin(yaw) + c[2] * Math.cos(yaw)];
  return { aircraft: { position, quaternion: apronAttitude(yawDeg) }, camera: hangarPose(centre, layout.radius_m, elevationDeg), gear: 1, crew: false, modelLayer };
}
