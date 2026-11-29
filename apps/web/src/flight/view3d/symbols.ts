/**
 * The symbols of the readouts for one frame: where the model's directions
 * and forces fall on the picture. Pure, given the projection of the frame
 * just drawn. Every symbol comes from a variable of the model (brief 008):
 * the horizon line from the level direction, the path marker from the
 * direction of flight, the arrows from the four forces of `observe` and
 * their sum, the cone from asin(1 / M).
 */

import type { Aircraft, FlightState, Observation } from "@jet-workshop/physics/flight";
import { forceArrow, machConeAngle, machConeLines } from "./effects.ts";
import type { ArrowPx, HudFrame, Px } from "./Hud.tsx";
import { directionAt, poseOf, type PlanarState, type V3 } from "./pose.ts";
import type { CameraKind } from "./view.ts";

/** A weight is drawn this long, in body lengths, in the forces layer. */
export const FORCE_UNIT_L = 0.55;
/** The Mach cone is drawn this long, in body lengths, with this many lines. */
export const CONE = { length_L: 2.6, radius_L: 0.95, lines: 12, apexAhead_L: 0.7 } as const;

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
      const cone: Px[][] = [];
      const mu = machConeAngle(o.mach);
      if (mu !== null) {
        const pose = poseOf(drawn);
        const ahead = CONE.apexAhead_L * aircraft.bodyLength_m;
        const nose: V3 = [centre[0] + pose.forward[0] * ahead, centre[1] + pose.forward[1] * ahead, 0];
        // Just above Mach 1 the cone is nearly flat: it is drawn shorter, so it stays about the aircraft.
        const reach = Math.min(CONE.length_L, CONE.radius_L / Math.tan(mu)) * aircraft.bodyLength_m;
        const lines = machConeLines(nose, directionAt(o.gamma), mu, reach, CONE.lines);
        const apex = px(nose);
        // The ring, in the stretches of it that are in front of the camera.
        let run: Px[] = [];
        for (const point of lines.ring) {
          const q = px(point);
          if (q) run.push(q);
          else {
            if (run.length > 1) cone.push(run);
            run = [];
          }
        }
        if (run.length > 1) cone.push(run);
        if (apex) {
          for (const r of lines.rays) {
            const end = px(r);
            if (end) cone.push([apex, end]);
          }
        }
      }
      forces = { lift, drag, thrust, weight, sum, cone };
    }
  }
  return { horizon, marker, forces };
}
