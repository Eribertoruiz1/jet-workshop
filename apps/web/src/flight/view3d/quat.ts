/** Unit quaternions as [x, y, z, w]. Pure, for poses that are worked out outside the scene and tested in Node. */

import type { Quat, V3 } from "./pose.ts";

export const IDENTITY: Quat = [0, 0, 0, 1];

/** A turn by `angle` (rad) about a unit axis. */
export function turnAbout(axis: V3, angle: number): Quat {
  const s = Math.sin(angle / 2);
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)];
}

/** First `b`, then `a`. */
export function multiply(a: Quat, b: Quat): Quat {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

export function rotate(q: Quat, v: V3): V3 {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
}

/** The attitude of a body in the scene's axes: turned about the vertical, then pitched nose up, then rolled right wing down, each in rad. */
export function attitude(yaw: number, pitch: number, roll: number): Quat {
  return multiply(multiply(turnAbout([0, 1, 0], yaw), turnAbout([0, 0, 1], pitch)), turnAbout([1, 0, 0], roll));
}

/** The shortest way from one attitude to another, a fraction `k` of it done. */
export function slerp(a: Quat, b: Quat, k: number): Quat {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const sign = d < 0 ? -1 : 1;
  d = Math.min(1, d * sign);
  const angle = Math.acos(d);
  const s = Math.sin(angle);
  const wa = s < 1e-6 ? 1 - k : Math.sin((1 - k) * angle) / s;
  const wb = (s < 1e-6 ? k : Math.sin(k * angle) / s) * sign;
  const q: [number, number, number, number] = [a[0] * wa + b[0] * wb, a[1] * wa + b[1] * wb, a[2] * wa + b[2] * wb, a[3] * wa + b[3] * wb];
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}
