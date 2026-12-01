/**
 * From the state of the flight model to a pose in three dimensions.
 *
 * This is the only file that knows the flight is planar (brief 008): the
 * model flies in a vertical plane, with `x` the distance along the route,
 * `h` the height and `theta` the pitch attitude. When turns arrive, this file
 * changes and nothing else does.
 *
 * Scene axes, right-handed, in metres: +X along the route, +Y up, +Z to the
 * right of the route (starboard of an aircraft flying it). A positive
 * `theta` raises the nose: a rotation by +theta about +Z.
 *
 * The point of the model is drawn at the main wheels' contact point: with
 * h = 0 the wheels touch the runway, and that offset is the same for the
 * whole flight.
 *
 * Floating origin: the GPU works in 32-bit numbers, which lose millimetres
 * 60 km from the origin. So the scene is drawn in a frame whose origin is the
 * aircraft itself: the aircraft sits at zero and the world is shifted. The
 * shift is done here, in 64-bit numbers.
 */

export type V3 = readonly [number, number, number];
/** Unit quaternion, [x, y, z, w]. */
export type Quat = readonly [number, number, number, number];

/** What the view reads from a state of the flight model. */
export interface PlanarState {
  readonly x: number;
  readonly h: number;
  readonly theta: number;
}

export interface PlanarVelocity {
  readonly vx: number;
  readonly vz: number;
}

export interface Pose3 {
  /** World position of the model's point, m: [route distance, height, 0] */
  readonly position: V3;
  /** Attitude: pitch about +Z */
  readonly quaternion: Quat;
  /** Unit vector of the body axis, towards the nose */
  readonly forward: V3;
  /** Unit vector up through the canopy */
  readonly up: V3;
  /** Unit vector along the right wing */
  readonly right: V3;
}

export function poseOf(s: PlanarState): Pose3 {
  const c = Math.cos(s.theta);
  const sn = Math.sin(s.theta);
  return {
    position: [s.x, s.h, 0],
    quaternion: [0, 0, Math.sin(s.theta / 2), Math.cos(s.theta / 2)],
    forward: [c, sn, 0],
    up: [-sn, c, 0],
    right: [0, 0, 1],
  };
}

/** The velocity of the model as a vector of the scene, m/s. */
export function velocityOf(s: PlanarVelocity): V3 {
  return [s.vx, s.vz, 0];
}

/** A direction at an elevation above the horizon, along the route (the path marker and the horizon line use it). */
export function directionAt(elevation: number): V3 {
  return [Math.cos(elevation), Math.sin(elevation), 0];
}

/**
 * The state drawn between two steps of the model: a straight blend of the
 * last two states, and nothing else (brief 008, "Honestidad"). `a` is the
 * fraction of a step already elapsed, 0 to 1.
 */
export function blend<T extends PlanarState>(prev: T, cur: T, a: number): PlanarState {
  const k = Math.min(1, Math.max(0, a));
  return { x: prev.x + (cur.x - prev.x) * k, h: prev.h + (cur.h - prev.h) * k, theta: prev.theta + (cur.theta - prev.theta) * k };
}

/** The origin of the frame the GPU draws in, for an aircraft at a world position: the aircraft itself. */
export function floatingOrigin(aircraft: V3): V3 {
  return aircraft;
}

/** A world position in the frame the GPU draws in. Done in 64-bit numbers, before anything reaches the GPU. */
export function toRender(world: V3, origin: V3): V3 {
  return [world[0] - origin[0], world[1] - origin[1], world[2] - origin[2]];
}

/** `value` modulo `period`, always in [0, period): for texture coordinates that must stay small far from the origin. */
export function wrap(value: number, period: number): number {
  return value - Math.floor(value / period) * period;
}
