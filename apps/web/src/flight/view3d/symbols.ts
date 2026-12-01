/**
 * The symbols of the readouts for one frame: where the model's directions
 * and forces fall on the picture. Pure, given the projection of the frame
 * just drawn. Every symbol comes from a variable of the model (brief 008):
 * the horizon line from the level direction, the path marker from the
 * direction of flight, the arrows from the four forces of `observe` and
 * their sum. The Mach cone, from asin(1 / M), is a surface of the scene: here
 * is only where it goes.
 */

import type { Aircraft, FlightState, Observation } from "@jet-workshop/physics/flight";
import { forceArrow, machConeAngle } from "./effects.ts";
import type { ArrowPx, HudFrame, Px } from "./Hud.tsx";
import { directionAt, poseOf, type PlanarState, type V3 } from "./pose.ts";
import type { CameraKind } from "./view.ts";
import type { ConeFrame } from "./world/machCone.ts";

/** A weight is drawn this long, in body lengths, in the forces layer. */
export const FORCE_UNIT_L = 0.55;
/** The Mach cone is drawn no longer and no wider than this, in body lengths; its apex is the nose. */
export const CONE = { length_L: 2.4, radius_L: 1.05, apexAhead_L: 0.7 } as const;

/** The Mach cone of a frame: none at Mach 1 or below, or with the forces layer off. Its half-angle is asin(1 / M). */
export function machCone(o: Pick<Observation, "mach" | "gamma">, aircraft: Pick<Aircraft, "bodyLength_m">, drawn: PlanarState, axisHeight_m: number, forces: boolean): ConeFrame | null {
  const mu = forces ? machConeAngle(o.mach) : null;
  if (mu === null) return null;
  const pose = poseOf(drawn);
  const ahead = CONE.apexAhead_L * aircraft.bodyLength_m;
  const apex: V3 = [pose.position[0] + pose.up[0] * axisHeight_m + pose.forward[0] * ahead, pose.position[1] + pose.up[1] * axisHeight_m + pose.forward[1] * ahead, pose.position[2]];
  // Just above Mach 1 the cone is nearly flat: it is drawn shorter, so it stays about the aircraft.
  return { apex, direction: directionAt(o.gamma), halfAngle: mu, length_m: Math.min(CONE.length_L, CONE.radius_L / Math.tan(mu)) * aircraft.bodyLength_m };
}

export interface SymbolOptions {
  readonly camera: CameraKind;
  readonly forces: boolean;
}

export type Project = (world: V3) => { x: number; y: number; front: boolean };

export function symbols(project: Project, s: FlightState, o: Observation, aircraft: Aircraft, drawn: PlanarState, axisHeight_m: number, width: number, height: number, options: SymbolOptions): Pick<HudFrame, "horizon" | "marker" | "forces"> {
  const px = (w: V3): Px | null => {
    const p = project(w);
    return p.front ? { x: p.x * width, y: p.y * height } : null;
  };
  const centre: V3 = [drawn.x, drawn.h + axisHeight_m, 0];
  const far = 1e6;
  const along = (elevation: number): V3 => {
    const d = directionAt(elevation);
    return [centre[0] + d[0] * far, centre[1] + d[1] * far, centre[2] + d[2] * far];
  };
  const inView = (p: Px | null): Px | null => (p && p.x > -50 && p.x < width + 50 && p.y > -50 && p.y < height + 50 ? p : null);
  // The two symbols are for flying: they belong to the camera that looks along the flight.
  const chase = options.camera === "chase";
  const horizon = chase ? inView(px(along(0))) : null;
  const marker = chase && s.phase === "air" ? inView(px(along(o.gamma))) : null;
  let forces: HudFrame["forces"] = null;
  if (options.forces) {
    const from = px(centre);
    const unit = FORCE_UNIT_L * aircraft.bodyLength_m;
    const arrow = (f: readonly [number, number]): ArrowPx | null => {
      const a = forceArrow(f, o.weight_N, unit);
      const to = px([centre[0] + a[0], centre[1] + a[1], centre[2] + a[2]]);
      return from && to ? { from, to } : null;
    };
    const v = o.vectors;
    const [lift, drag, thrust, weight, sum] = [arrow(v.lift), arrow(v.drag), arrow(v.thrust), arrow(v.weight), arrow(v.resultant)];
    if (lift && drag && thrust && weight && sum) {
      forces = { lift, drag, thrust, weight, sum };
    }
  }
  return { horizon, marker, forces };
}
