import { useEffect, useRef } from "react";
import type { TestedWingId } from "@jet-workshop/physics";
import { observe, type Aircraft } from "@jet-workshop/physics/flight";
import { fuelLoad } from "../Hangar.tsx";
import { SCENARIO } from "../scenario.ts";
import { publish } from "./dev.ts";
import { SHOTS, flyTo } from "./photo.ts";
import { createStage } from "./stage.ts";
import type { DepthMode } from "./renderer.ts";

/**
 * One frame of a named shot, filling the window. Development only. When the
 * frame is on screen, the page says so (`data-scene="ready"` on the root
 * element), so a capture never fires on a blank page.
 */
export function Photo({ name, build }: { name: string; build: (design: { wing: TestedWingId; area_m2: number; fuel_kg: number; thrust_N: number }) => Aircraft | null }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const shot = SHOTS[name];
    const params = new URLSearchParams(window.location.search);
    if (!canvas || !shot) {
      publish({ error: `no shot named ${name}` });
      document.documentElement.dataset.scene = "error";
      return;
    }
    const aircraft = build(shot.design);
    if (!aircraft) {
      publish({ error: "no aircraft" });
      document.documentElement.dataset.scene = "error";
      return;
    }
    const depth = params.get("depth") === "standard" ? ("standard" as DepthMode) : ("reversed" as DepthMode);
    const stage = createStage(canvas, SCENARIO, { depth, preserve: true, probes: shot.probes === true && !params.has("plain"), plain: params.has("plain") });
    stage.resize(window.innerWidth, window.innerHeight, 1);
    stage.setAircraft(aircraft);
    let state = flyTo(aircraft, fuelLoad(shot.design, aircraft), shot.script, shot.time_s ?? 0);
    if (shot.place) state = shot.place(state, params);
    stage.drawFlight(state, shot.camera(aircraft));
    const o = observe(state, aircraft);
    publish({ shot: name, info: stage.info, stats: stage.stats(), state: { t: state.t, x: state.x, h: state.h, theta: state.theta, mach: o.mach, speed_m_s: o.speed_m_s } });
    document.documentElement.dataset.scene = "ready";
    return () => {
      stage.dispose();
      delete document.documentElement.dataset.scene;
    };
  }, [name, build]);
  return <canvas ref={canvasRef} style={{ position: "fixed", inset: 0, width: "100vw", height: "100vh", display: "block" }} />;
}
