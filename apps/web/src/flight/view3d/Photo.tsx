import { useEffect, useRef } from "react";
import { observe, type Aircraft } from "@jet-workshop/physics/flight";
import { fuelLoad, type Design } from "../Hangar.tsx";
import { SCENARIO } from "../scenario.ts";
import { paintReady } from "./aircraft/paint.ts";
import { publish } from "./dev.ts";
import { SHOTS, shotFrame } from "./photo.ts";
import type { DepthMode, ToneCurve } from "./renderer.ts";
import { createStage, type Stage } from "./stage.ts";
import { runwayBoxes } from "./world/layout.ts";

/**
 * One frame of a named shot, filling the window. Development only. When the
 * frame is on screen, the page says so (`data-scene="ready"` on the root
 * element), so a capture never fires on a blank page.
 */
export function Photo({ name, build }: { name: string; build: (design: Design) => Aircraft | null }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const shot = SHOTS[name];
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
        stage = createStage(canvas, SCENARIO, {
          depth,
          preserve: true,
          probes: shot.probes === true && !params.has("plain"),
          plain: params.has("plain"),
          ...(tone ? { tone } : {}),
          ...(exposure > 0 ? { exposure } : {}),
          ...(look && look.length === 2 && look.every((x) => x > 0) ? { look: [look[0]!, look[1]!] as const } : {}),
        });
        stage.resize(window.innerWidth, window.innerHeight, 1);
        stage.setAircraft(aircraft);
        const layout = stage.layout();
        if (!layout) throw new Error("no layout");
        const { frame, state } = shotFrame(shot, { aircraft, layout, runways: runwayBoxes(SCENARIO), params }, fuelLoad(shot.design, aircraft));
        stage.draw(frame);
        const o = state ? observe(state, aircraft) : null;
        publish({ shot: name, info: stage.info, stats: stage.stats(), state: state && o ? { t: state.t, x: state.x, h: state.h, theta: state.theta, mach: o.mach, speed_m_s: o.speed_m_s, phase: state.phase } : null });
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
  }, [name, build]);
  return <canvas ref={canvasRef} style={{ position: "fixed", inset: 0, width: "100vw", height: "100vh", display: "block" }} />;
}
