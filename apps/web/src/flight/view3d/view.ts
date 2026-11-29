/**
 * From the flight to a frame of the scene. Pure, no GPU.
 *
 * The view keeps a little state of its own between steps of the model (the
 * chase camera's lag, and later the trails): it is advanced in the same
 * fixed steps as the model, so it depends on the flight and not on the frame
 * rate, and a photo of an instant can be made again exactly. It never
 * feeds back into the model.
 */

import type { FlightState } from "@jet-workshop/physics/flight";
import { gearExtension, type AircraftLayout } from "./aircraft/parts.ts";
import { HANGAR, chaseBlend, chasePose, chaseStart, chaseStep, flightElevation, hangarPose, lookAhead, towerPose, type CameraPose, type ChaseRig, type Look, type Subject } from "./camera.ts";
import { poseOf, type PlanarState, type Quat, type V3 } from "./pose.ts";
import type { SceneFrame } from "./stage.ts";
import { nearestRunway, type RunwayBox } from "./world/layout.ts";

const DEG = Math.PI / 180;

export interface ViewState {
  readonly rig: ChaseRig;
}

export const viewStart: ViewState = { rig: chaseStart };

/** Advances the view by one step of the model, from the state the model has just reached. */
export function viewStep(view: ViewState, state: FlightState, dt: number): ViewState {
  return { rig: chaseStep(view.rig, flightElevation(state.vx, state.vz, state.phase === "ground"), dt) };
}

/** The view between two steps. */
export function viewBlend(a: ViewState, b: ViewState, k: number): ViewState {
  return { rig: chaseBlend(a.rig, b.rig, k) };
}

export function subjectOf(state: PlanarState, layout: Pick<AircraftLayout, "length_m" | "axisHeight_m">): Subject {
  return { position: poseOf(state).position, length_m: layout.length_m, axisHeight_m: layout.axisHeight_m };
}

export type CameraKind = "chase" | "tower";

export interface FlightView {
  readonly camera: CameraKind;
  readonly look?: Look;
  readonly fovDeg?: number;
  readonly shake?: V3;
  readonly modelLayer?: boolean;
}

/** The camera of a flight frame. */
export function flightCamera(state: PlanarState, view: ViewState, layout: Pick<AircraftLayout, "length_m" | "axisHeight_m">, runways: readonly RunwayBox[], options: FlightView): CameraPose {
  const subject = subjectOf(state, layout);
  if (options.camera === "tower") return towerPose(nearestRunway(runways, state.x), subject);
  return chasePose(view.rig, subject, options.look ?? lookAhead, options.fovDeg, options.shake);
}

/** A frame of the flight: the aircraft where the model says, and a camera. */
export function flightFrame(state: PlanarState, camera: CameraPose, modelLayer = false): SceneFrame {
  const pose = poseOf(state);
  return { aircraft: { position: pose.position, quaternion: pose.quaternion }, camera, gear: gearExtension(state.h), crew: true, modelLayer };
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
