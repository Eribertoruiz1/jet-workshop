/**
 * The cameras, as pure functions: where each one stands and what it looks
 * at, in world metres. No GPU (brief 008: the cameras are tested in Node).
 *
 * The camera may lag behind the aircraft; the aircraft never lags behind the
 * model (brief 008, "Honestidad"). Nothing here feeds back into the flight.
 */

import type { V3 } from "./pose.ts";
import type { RunwayBox } from "./world/layout.ts";

const DEG = Math.PI / 180;

export interface CameraPose {
  /** World position, m */
  readonly position: V3;
  /** World point looked at, m */
  readonly target: V3;
  /** Vertical field of view, degrees */
  readonly fovDeg: number;
}

/** What a camera needs to know about the aircraft it follows. */
export interface Subject {
  /** World position of the model's point (the main wheels' contact), m */
  readonly position: V3;
  /** Body length, m */
  readonly length_m: number;
  /** Height of the body axis above the model's point, m */
  readonly axisHeight_m: number;
}

/** The chase camera's proportions, in body lengths, and its lag. Drawing. */
export const CHASE = {
  /** Distance behind the aircraft (brief 008: "unos dos largos y medio") */
  distance_L: 2.5,
  /** Height above the line of flight */
  height_L: 0.5,
  /** The camera looks at a point this far ahead of the aircraft */
  lookAhead_L: 1.2,
  /** Time the camera takes to follow a change in the direction of flight, s */
  lag_s: 0.6,
  /** Field of view at rest, degrees */
  fovDeg: 50,
  /** The camera never goes lower than this above the ground, m */
  floor_m: 1.3,
  /** Below this speed the direction of flight is taken as level, m/s */
  slow_m_s: 8,
} as const;

/** The state of the chase camera between frames: the direction it has caught up with, as an angle above the horizon. */
export interface ChaseRig {
  readonly elevation: number;
}

export const chaseStart: ChaseRig = { elevation: 0 };

/** Angle of the direction of flight above the horizon, rad. Level on the ground and when nearly stopped. */
export function flightElevation(vx: number, vz: number, onGround: boolean): number {
  if (onGround || Math.hypot(vx, vz) < CHASE.slow_m_s) return 0;
  return Math.atan2(vz, vx);
}

const wrapPi = (a: number): number => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

/** One step of the chase camera: it closes a fixed share of the gap to the direction of flight, so it follows with a lag. */
export function chaseStep(rig: ChaseRig, elevation: number, dt: number): ChaseRig {
  const k = 1 - Math.exp(-dt / CHASE.lag_s);
  return { elevation: rig.elevation + wrapPi(elevation - rig.elevation) * k };
}

/** The rig between two steps. */
export function chaseBlend(a: ChaseRig, b: ChaseRig, k: number): ChaseRig {
  return { elevation: a.elevation + wrapPi(b.elevation - a.elevation) * Math.min(1, Math.max(0, k)) };
}

/** Looking around with the mouse: angles away from the camera's own view, rad. */
export interface Look {
  readonly yaw: number;
  readonly pitch: number;
}

export const lookAhead: Look = { yaw: 0, pitch: 0 };

/**
 * The chase camera: behind the aircraft along the direction it has caught up
 * with, a little above it, looking past it. Looking around turns the camera
 * about the aircraft. It never goes below its floor above the ground.
 */
export function chasePose(rig: ChaseRig, subject: Subject, look: Look = lookAhead, fovDeg: number = CHASE.fovDeg, shake: V3 = [0, 0, 0]): CameraPose {
  const L = subject.length_m;
  const e = rig.elevation;
  const centre: V3 = [subject.position[0], subject.position[1] + subject.axisHeight_m, subject.position[2]];
  // Offset from the aircraft in the plane of flight: back along the direction, up across it.
  const back = CHASE.distance_L * L;
  const up = CHASE.height_L * L;
  let ox = -Math.cos(e) * back - Math.sin(e) * up;
  let oy = -Math.sin(e) * back + Math.cos(e) * up;
  let oz = 0;
  // Looking around: raise or lower the offset, then swing it about the vertical.
  if (look.pitch !== 0) {
    const horizontal = Math.hypot(ox, oz);
    const angle = Math.atan2(oy, horizontal) + look.pitch;
    const r = Math.hypot(ox, oy, oz);
    const clamped = Math.min(85 * DEG, Math.max(-60 * DEG, angle));
    const scale = (r * Math.cos(clamped)) / (horizontal || 1);
    ox *= scale;
    oz *= scale;
    oy = r * Math.sin(clamped);
  }
  if (look.yaw !== 0) {
    const c = Math.cos(look.yaw);
    const s = Math.sin(look.yaw);
    [ox, oz] = [ox * c - oz * s, ox * s + oz * c];
  }
  const ahead = CHASE.lookAhead_L * L * Math.max(0, Math.cos(look.yaw)) * (look.pitch === 0 ? 1 : Math.max(0, Math.cos(look.pitch)));
  const position: V3 = [centre[0] + ox + shake[0], Math.max(centre[1] + oy + shake[1], CHASE.floor_m), centre[2] + oz + shake[2]];
  const target: V3 = [centre[0] + Math.cos(e) * ahead, centre[1] + Math.sin(e) * ahead, centre[2]];
  return { position, target, fovDeg };
}

/** The tower camera's place and lens. Drawing. */
export const TOWER = {
  /** Along the runway, from its threshold, as a fraction of its length */
  along: 0.3,
  /** To the left of the runway's axis, m: the side the sun lights */
  left_m: 330,
  /** Low enough for the horizon and the ranges to stay in the picture behind an aircraft on the runway */
  height_m: 9,
  /** The aircraft's length is about this share of the picture's height */
  fill: 0.34,
  minFovDeg: 0.6,
  maxFovDeg: 38,
} as const;

/** Where the tower camera stands for a runway, world metres. */
export function towerPosition(runway: RunwayBox): V3 {
  return [runway.start_m + TOWER.along * runway.length_m, TOWER.height_m, -TOWER.left_m];
}

/** The tower camera: fixed by the runway, following the aircraft with its lens. */
export function towerPose(runway: RunwayBox, subject: Subject): CameraPose {
  const position = towerPosition(runway);
  const target: V3 = [subject.position[0], subject.position[1] + subject.axisHeight_m, subject.position[2]];
  const distance = Math.hypot(target[0] - position[0], target[1] - position[1], target[2] - position[2]);
  const fov = (2 * Math.atan(subject.length_m / (2 * TOWER.fill * Math.max(distance, 1)))) / DEG;
  return { position, target, fovDeg: Math.min(TOWER.maxFovDeg, Math.max(TOWER.minFovDeg, fov)) };
}

/** The hangar's camera and the aircraft's place on the apron. Drawing. */
export const HANGAR = {
  /** The aircraft stands here on the apron, world metres from the first threshold: [along the route, to the right] */
  spot: [410, -190] as const,
  /** Camera distance, in radii of the sphere that holds the aircraft */
  distance: 0.95,
  /** Direction from the aircraft to the camera, degrees from the route's direction towards the right */
  azimuthDeg: -108,
  elevationDeg: 9,
  fovDeg: 30,
  /** The aircraft's heading on the apron when the page opens, degrees turned to the left from the route's direction */
  startYawDeg: 38,
  minElevationDeg: 2,
  maxElevationDeg: 40,
} as const;

/** The hangar's camera: fixed on the apron, looking at the aircraft, which is turned by dragging. */
export function hangarPose(centre: V3, radius_m: number, elevationDeg: number = HANGAR.elevationDeg): CameraPose {
  const el = Math.min(HANGAR.maxElevationDeg, Math.max(HANGAR.minElevationDeg, elevationDeg)) * DEG;
  const az = HANGAR.azimuthDeg * DEG;
  const d = (HANGAR.distance * radius_m) / Math.tan((HANGAR.fovDeg * DEG) / 2);
  const position: V3 = [centre[0] + d * Math.cos(el) * Math.cos(az), Math.max(centre[1] + d * Math.sin(el), 0.6), centre[2] + d * Math.cos(el) * Math.sin(az)];
  return { position, target: centre, fovDeg: HANGAR.fovDeg };
}
