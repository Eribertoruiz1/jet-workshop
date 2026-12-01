import { useEffect, useState } from "react";
import type { Scenario } from "@jet-workshop/physics/flight";
import { paintReady } from "./aircraft/paint.ts";
import { publish } from "./dev.ts";
import { webgl2Available } from "./renderer.ts";
import { createStage, type Stage } from "./stage.ts";

/** The 3D scene of the page: being prepared, ready on its canvas, or not available in this browser. */
export type SceneState = { readonly kind: "loading" } | { readonly kind: "ready"; readonly stage: Stage; readonly canvas: HTMLCanvasElement } | { readonly kind: "none" };

/**
 * One stage for the whole page: the hangar and every flight draw on it, so
 * going from one to the other builds nothing and leaves nothing behind
 * (brief 008, "Fugas").
 */
export function useStage(scenario: Scenario): SceneState {
  const [state, setState] = useState<SceneState>(() => (webgl2Available() ? { kind: "loading" } : { kind: "none" }));
  useEffect(() => {
    if (!webgl2Available()) return;
    let stage: Stage | null = null;
    let cancelled = false;
    // The scene takes a moment to prepare: let the page paint its "preparing" line first.
    const painted = new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    void Promise.all([paintReady(), painted]).then(() => {
      if (cancelled) return;
      try {
        const canvas = document.createElement("canvas");
        canvas.setAttribute("role", "img");
        stage = createStage(canvas, scenario);
        publish({ info: stage.info });
        setState({ kind: "ready", stage, canvas });
      } catch (e) {
        publish({ sceneError: e instanceof Error ? e.message : String(e) });
        setState({ kind: "none" });
      }
    });
    return () => {
      cancelled = true;
      stage?.dispose();
    };
  }, [scenario]);
  return state;
}
