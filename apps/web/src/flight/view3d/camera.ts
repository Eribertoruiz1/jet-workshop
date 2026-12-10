/**
 * The cameras, as pure functions: where each one stands and what it looks
 * at, in world metres. No GPU (brief 008: the cameras are tested in Node).
 *
 * The camera may lag behind the aircraft; the aircraft never lags behind the
 * model (brief 008, "Honestidad"). Nothing here feeds back into the flight.
 */

import type { V3 } from "./pose.ts";
import type { RunwayBox } from "./world/layout.ts";
import { towerEye } from "./world/site.ts";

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

/** What the fly-by camera needs to know about the aircraft: where it is and how it moves. */
export interface Mover extends Subject {
  /** World velocity, m/s */
  readonly velocity: V3;
}

/** The fly-by camera's places, times and lens. Drawing. */
export const FLYBY = {
  /** The camera stands where the aircraft will be after this long at its present velocity, s; never nearer than `lead_L` */
  lead_s: 2,
  lead_L: 4,
  /** It stands again once the aircraft has passed and is this long away at its speed, s; never sooner than `trail_L` */
  trail_s: 1.6,
  trail_L: 4,
  /** To the left of the route, the side the sun lights */
  side: -1,
  /** Distances to one side of the path and above the body axis, in body lengths: each stand takes the next pair, so no two passes in a row look alike */
  places: [
    { side_L: 2.3, up_L: 0.22 },
    { side_L: 1.8, up_L: -0.4 },
    { side_L: 2.9, up_L: 0.6 },
    { side_L: 2, up_L: -0.1 },
  ] as const,
  /** Share of the aircraft's bearing the camera turns through: the rest is the aircraft crossing the picture */
  pan: 0.62,
  fovDeg: 46,
  /** Height of a person's eyes: it never stands lower than this above the ground, m */
  floor_m: 1.7,
} as const;

/** The fly-by camera between steps: where it stands in the world, which way the aircraft was going when it was put there, and how many times it has been. */
export interface Flyby {
  readonly position: V3;
  /** Unit vector of the flight over the ground when it was put there: [along the route, to its right] */
  readonly heading: readonly [number, number];
  /** -1 to the left of that heading, 1 to its right */
  readonly side: 1 | -1;
  readonly stands: number;
}

export const flybyStart: Flyby = { position: [0, FLYBY.floor_m, 0], heading: [1, 0], side: FLYBY.side, stands: 0 };

/** True once the aircraft has passed the camera: it is moving away from it and is already far. */
export function flybyPassed(rig: Flyby, m: Mover): boolean {
  const d: V3 = [m.position[0] - rig.position[0], m.position[1] + m.axisHeight_m - rig.position[1], m.position[2] - rig.position[2]];
  const away = d[0] * m.velocity[0] + d[1] * m.velocity[1] + d[2] * m.velocity[2];
  if (!(away > 0)) return false;
  return Math.hypot(d[0], d[1], d[2]) > Math.max(FLYBY.trail_s * Math.hypot(m.velocity[0], m.velocity[1], m.velocity[2]), FLYBY.trail_L * m.length_m);
}

/**
 * One step of the fly-by camera. It stands still in the world until the
 * aircraft has passed, and then stands ahead of it again. It never moves
 * towards the aircraft or with it: the speed it shows is the one there is.
 */
export function flybyStep(rig: Flyby, m: Mover): Flyby {
  if (rig.stands > 0 && !flybyPassed(rig, m)) return rig;
  const place = FLYBY.places[rig.stands % FLYBY.places.length]!;
  const speed = Math.hypot(m.velocity[0], m.velocity[1], m.velocity[2]);
  const flat = Math.hypot(m.velocity[0], m.velocity[2]);
  // Going straight up or standing still, the heading over the ground is the last one.
  const heading: readonly [number, number] = flat > 1 ? [m.velocity[0] / flat, m.velocity[2] / flat] : rig.heading;
  const lead = Math.max(FLYBY.lead_s * speed, FLYBY.lead_L * m.length_m);
  const along: V3 = speed > 1 ? [m.velocity[0] / speed, m.velocity[1] / speed, m.velocity[2] / speed] : [heading[0], 0, heading[1]];
  const off = FLYBY.side * place.side_L * m.length_m;
  const position: V3 = [
    m.position[0] + along[0] * lead - heading[1] * off,
    Math.max(m.position[1] + m.axisHeight_m + along[1] * lead + place.up_L * m.length_m, FLYBY.floor_m),
    m.position[2] + along[2] * lead + heading[0] * off,
  ];
  return { position, heading, side: FLYBY.side, stands: rig.stands + 1 };
}

/** The fly-by camera: it turns with the aircraft, but only part of the way, so the aircraft crosses the picture as it passes. */
export function flybyPose(rig: Flyby, subject: Subject): CameraPose {
  const [hx, hz] = rig.heading;
  const d: V3 = [subject.position[0] - rig.position[0], subject.position[1] + subject.axisHeight_m - rig.position[1], subject.position[2] - rig.position[2]];
  // The line of flight is abeam in this direction, over the ground.
  const tx = hz * rig.side;
  const tz = -hx * rig.side;
  const bearing = Math.atan2(d[0] * hx + d[2] * hz, d[0] * tx + d[2] * tz);
  const turned = FLYBY.pan * bearing;
  const flat = Math.hypot(d[0], d[2]);
  const target: V3 = [rig.position[0] + flat * (tx * Math.cos(turned) + hx * Math.sin(turned)), rig.position[1] + d[1], rig.position[2] + flat * (tz * Math.cos(turned) + hz * Math.sin(turned))];
  return { position: rig.position, target, fovDeg: FLYBY.fovDeg };
}

/** The tower camera's lens and framing. It stands in the cab of the runway's control tower (site.ts). Drawing. */
export const TOWER = {
  /** The aircraft's length is about this share of the picture's height, where the rule of the horizon leaves room for it */
  fill: 0.34,
  /** Share of the picture kept below what stands lowest in it, and of sky above what stands highest, under the rule of the horizon */
  below: 0.15,
  sky: 0.14,
  /** Under the first height the horizon always stays in the picture, with sky above it; over the second the lens follows the aircraft alone, m */
  horizonBelow_m: 300,
  freeAbove_m: 700,
  minFovDeg: 1.6,
  maxFovDeg: 92,
} as const;

/** Where the tower camera stands for a runway, world metres. */
export function towerPosition(runway: RunwayBox): V3 {
  return towerEye(runway);
}

/**
 * The tower camera: fixed in the cab of the control tower, following the
 * aircraft with its lens.
 *
 * The rule of the horizon (brief 009): with the aircraft below 300 m, the
 * horizon stays in the picture, and over it the ranges and some sky. The lens
 * opens as much as that takes, even if the aircraft is then smaller than it
 * would like. `skyline` is how high the ranges stand above the horizon in a
 * direction, rad (terrain.ts).
 */
export function towerPose(runway: RunwayBox, subject: Subject, skyline: (dx: number, dz: number) => number = () => 0): CameraPose {
  const position = towerPosition(runway);
  const d: V3 = [subject.position[0] - position[0], subject.position[1] + subject.axisHeight_m - position[1], subject.position[2] - position[2]];
  const flat = Math.max(Math.hypot(d[0], d[2]), 1e-3);
  const distance = Math.max(Math.hypot(flat, d[1]), 1);
  const elevation = Math.atan2(d[1], flat);
  const filling = 2 * Math.atan(subject.length_m / (2 * TOWER.fill * distance));
  // Under the rule: from the lower of the aircraft and the horizon, up to the higher of the aircraft and the ranges.
  const low = Math.min(elevation, 0);
  const high = Math.max(elevation, skyline(d[0] / flat, d[2] / flat));
  const ruled = Math.min(TOWER.maxFovDeg * DEG, Math.max(filling, (high - low) / (1 - TOWER.below - TOWER.sky), TOWER.minFovDeg * DEG));
  const ruledCentre = low + (0.5 - TOWER.below) * ruled;
  // Higher up, the aircraft alone.
  const t = Math.min(1, Math.max(0, (subject.position[1] - TOWER.horizonBelow_m) / (TOWER.freeAbove_m - TOWER.horizonBelow_m)));
  const free = t * t * (3 - 2 * t);
  const fov = Math.min(TOWER.maxFovDeg * DEG, Math.max(TOWER.minFovDeg * DEG, ruled + (filling - ruled) * free));
  const centre = ruledCentre + (elevation - ruledCentre) * free;
  const target: V3 = [position[0] + d[0], position[1] + flat * Math.tan(centre), position[2] + d[2]];
  return { position, target, fovDeg: fov / DEG };
}

/** The hangar's camera and the aircraft's place on the apron. Drawing. */
export const HANGAR = {
  /** The aircraft stands here on the apron, world metres from the first threshold: [along the route, to the right] */
  spot: [410, -190] as const,
  /** Camera distance, in radii of the sphere that holds the aircraft */
  distance: 0.95,
  /** Direction from the aircraft to the camera, degrees from the route's direction towards the right: the camera looks along the apron, to the hangar and the tower at its end */
  azimuthDeg: 171,
  elevationDeg: 9,
  fovDeg: 30,
  /** The aircraft's heading on the apron when the page opens, degrees turned to the left from the route's direction */
  startYawDeg: 119,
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
