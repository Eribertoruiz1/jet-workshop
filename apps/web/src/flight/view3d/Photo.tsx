import { useEffect, useRef } from "react";
import { observe, type Aircraft } from "@jet-workshop/physics/flight";
import { fuelLoad, type Design } from "../Hangar.tsx";
import { OUTCOME_TITLE } from "../Report.tsx";
import { SCENARIO, toLandingRunway } from "../scenario.ts";
import { paintReady } from "./aircraft/paint.ts";
import { publish } from "./dev.ts";
import { Hud, type HudHandle } from "./Hud.tsx";
import { SHOTS, shotFrame } from "./photo.ts";
import type { DepthMode, ToneCurve } from "./renderer.ts";
import { createStage, type Stage } from "./stage.ts";
import { symbols } from "./symbols.ts";
import { runwayBoxes } from "./world/layout.ts";

/**
 * One frame of a named shot, filling the window. Development only. A flight
 * shot carries the page's readouts, drawn from the same state. When the
 * frame is on screen, the page says so (`data-scene="ready"` on the root
 * element), so a capture never fires on a blank page.
 */
export function Photo({ name, build }: { name: string; build: (design: Design) => Aircraft | null }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hudRef = useRef<HudHandle>(null);
  const shot = SHOTS[name];
  const readouts = shot !== undefined && !shot.hangar && typeof window !== "undefined" && !new URLSearchParams(window.location.search).has("bare");
  useEffect(() => {
    const canvas = canvasRef.current;
    const params = new URLSearchParams(window.location.search);
    let stage: Stage | null = null;
    let cancelled = false;
    const fail = (error: string): void => {
      publish({ error });
      document.documentElement.dataset.scene = "error";
    };
    if (!canvas || !shot) {
      fail(`no shot named ${name}`);
      return;
    }
    const aircraft = build(shot.design);
    if (!aircraft) {
      fail("no aircraft");
      return;
    }
    void paintReady().then(() => {
      if (cancelled) return;
      try {
        const depth: DepthMode = params.get("depth") === "standard" ? "standard" : "reversed";
        const tone = params.get("tone") as ToneCurve | null;
        const exposure = Number(params.get("exposure"));
        const look = params.get("look")?.split(",").map(Number);
        const began = performance.now();
        stage = createStage(canvas, SCENARIO, {
          depth,
          preserve: true,
          probes: shot.probes === true && !params.has("plain"),
          plain: params.has("plain"),
          clear: params.has("clear"),
          ...(tone ? { tone } : {}),
          ...(exposure > 0 ? { exposure } : {}),
          ...(look && look.length === 2 && look.every((x) => x > 0) ? { look: [look[0]!, look[1]!] as const } : {}),
        });
        const [width, height] = [window.innerWidth, window.innerHeight];
        stage.resize(width, height, 1);
        stage.setAircraft(aircraft);
        const layout = stage.layout();
        if (!layout) throw new Error("no layout");
        const { frame, state, camera, throttle, view, held } = shotFrame(shot, { aircraft, layout, runways: runwayBoxes(SCENARIO), params }, fuelLoad(shot.design, aircraft));
        const built = performance.now();
        stage.draw(frame);
        publish({ ms: { stage: Math.round(built - began), firstFrame: Math.round(performance.now() - built) } });
        const o = state ? observe(state, aircraft) : null;
        if (state && o && hudRef.current) {
          const marks = symbols(stage.project, state, o, aircraft, state, layout.axisHeight_m, width, height, { camera: camera ?? "tower", forces: shot.forces === true && !held });
          hudRef.current.update({ obs: o, ended: held && state.outcome ? OUTCOME_TITLE[state.outcome.kind] : null, throttle, toRunway_m: toLandingRunway(state.x), width, height, ...marks });
        }
        // Where the middle of the aircraft fell on the picture, and where the fly-by camera stands: the capture script measures the pass with them.
        const centre = state ? stage.project([state.x, state.h + layout.axisHeight_m, 0]) : null;
        publish({ shot: name, centre, flyby: view?.flyby ?? null, velocity: state ? [state.vx, state.vz] : null, info: stage.info, stats: stage.stats(), state: state && o ? { t: state.t, x: state.x, h: state.h, theta: state.theta, mach: o.mach, speed_m_s: o.speed_m_s, phase: state.phase, outcome: state.outcome?.kind ?? null } : null });
        document.documentElement.dataset.scene = "ready";
      } catch (e) {
        fail(e instanceof Error ? `${e.message}\n${e.stack ?? ""}` : String(e));
      }
    });
    return () => {
      cancelled = true;
      stage?.dispose();
      delete document.documentElement.dataset.scene;
    };
  }, [name, build, shot]);
  return (
    <div className="flight-page flight-photo" lang="es">
      <div className="flight-scene3d">
        <canvas ref={canvasRef} />
        {readouts && <Hud ref={hudRef} lang="es" />}
      </div>
    </div>
  );
}
