import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { TESTED_SWEEPS, type TestedWingId } from "@jet-workshop/physics";
import { hangarFigures, type Aircraft } from "@jet-workshop/physics/flight";
import * as fmt from "./format.ts";
import { halfPlanform, profile, type Point } from "./profile.ts";
import { t, type Lang } from "./strings.ts";
import { REPORT_YEAR, TESTED_WINGS, wingBody } from "./tables.ts";
import { HANGAR } from "./view3d/camera.ts";
import { SceneSlot } from "./view3d/SceneSlot.tsx";
import type { SceneState } from "./view3d/useStage.ts";
import { hangarFrame } from "./view3d/view.ts";

export interface Design {
  readonly wing: TestedWingId;
  readonly area_m2: number;
  readonly fuel_kg: number;
  readonly thrust_N: number;
}

/** Ranges of the hangar controls. Not physics: what the player may choose. */
export const AREA_RANGE = { min: 10, max: 60, step: 1 } as const;
export const THRUST_RANGE = { min: 5000, max: 120000, step: 1000 } as const;
export const FUEL_STEP = 10;

/**
 * Starting values of the hangar. The thrust starts low (PM, gate 1): with it
 * the first flight takes off but stays below Mach 1, so the player has to
 * raise it to go supersonic (apps/web/test/flight/defaults.test.ts).
 */
export const defaultDesign: Design = { wing: "35", area_m2: 25, fuel_kg: 700, thrust_N: 15000 };

/** Turning the aircraft by dragging: degrees per pixel, across and up. */
const DRAG = { yawPerPx: 0.4, elevationPerPx: 0.12 } as const;

/** The fuel slider's top: the capacity, down to a whole step. */
export function fuelSliderMax(ac: Aircraft): number {
  return Math.floor(ac.fuelCapacity_kg / FUEL_STEP) * FUEL_STEP;
}

/** The fuel the hangar shows and the flight carries: the chosen fuel, no more than the slider's top. */
export function fuelLoad(design: Design, ac: Aircraft): number {
  return Math.min(design.fuel_kg, fuelSliderMax(ac));
}

function WingButton({ id, active, lang, onPick }: { id: TestedWingId; active: boolean; lang: Lang; onPick: () => void }) {
  const half = halfPlanform(wingBody(id));
  // Every tested wing has the same area and aspect ratio: one scale for the three,
  // set by the span and by the longest planform (the 47 deg wing's tip trailing edge).
  const span = 2 * Math.max(...half.map(([y]) => y));
  const longest = Math.max(...TESTED_WINGS.flatMap((w) => halfPlanform(wingBody(w)).map(([, x]) => x)));
  const scale = Math.min(60 / span, 34 / longest);
  const cx = 34;
  const top = 5;
  const pts = [...half, ...half.slice().reverse().map(([y, x]): Point => [-y, x])].map(([y, x]) => `${(cx + y * scale).toFixed(2)},${(top + x * scale).toFixed(2)}`).join(" ");
  const sweep = fmt.sweep(TESTED_SWEEPS[id]);
  return (
    <button type="button" className="flight-wing" aria-pressed={active} aria-label={t(lang, "wingButtonLabel", { sweep })} onClick={onPick}>
      <svg viewBox="0 0 68 44" width="68" height="44" aria-hidden="true">
        <polygon points={pts} fill="none" stroke="currentColor" strokeWidth={1.2} />
      </svg>
      <span className="flight-num">{t(lang, "wingButton", { sweep })}</span>
    </button>
  );
}

function SideView({ aircraft, lang }: { aircraft: Aircraft; lang: Lang }) {
  const p = profile(aircraft);
  const W = 360;
  const H = 110;
  const margin = 16;
  // One scale for every size, so a bigger wing draws a bigger aircraft: the largest aircraft fills the width.
  const k = (W - 2 * margin) / Math.max(p.length_m, 18);
  const ox = margin;
  const oy = 52;
  const path = (pts: readonly Point[]): string => pts.map(([x, z], i) => `${i ? "L" : "M"}${(ox + x * k).toFixed(2)},${(oy - z * k).toFixed(2)}`).join(" ") + " Z";
  const len = fmt.fixed(p.length_m, 1);
  const span = fmt.fixed(p.span_m, 1);
  return (
    <svg className="flight-side" viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={t(lang, "profileLabel", { length: len, span })}>
      <path d={path(p.body)} fill="var(--surface)" stroke="var(--ink)" strokeWidth={1.3} />
      <path d={path(p.root)} fill="none" stroke="var(--ink)" strokeWidth={0.8} />
      <path d={path(p.tip)} fill="var(--ink)" stroke="var(--ink)" strokeWidth={0.8} />
      <line x1={ox} x2={ox + p.length_m * k} y1={oy + 34} y2={oy + 34} stroke="var(--ink-2)" strokeWidth={0.8} />
      <line x1={ox} x2={ox} y1={oy + 29} y2={oy + 39} stroke="var(--ink-2)" strokeWidth={0.8} />
      <line x1={ox + p.length_m * k} x2={ox + p.length_m * k} y1={oy + 29} y2={oy + 39} stroke="var(--ink-2)" strokeWidth={0.8} />
      <text x={ox + (p.length_m * k) / 2} y={oy + 50} textAnchor="middle" className="flight-svg-num">
        {t(lang, "scaleBar", { d: len })}
      </text>
    </svg>
  );
}

/** The aircraft on the apron, in 3D: turned by dragging, drawn again only when something changes. */
function ApronView({ scene, aircraft, lang, modelLayer }: { scene: Extract<SceneState, { kind: "ready" }>; aircraft: Aircraft; lang: Lang; modelLayer: boolean }) {
  const [turn, setTurn] = useState<{ yawDeg: number; elevationDeg: number }>({ yawDeg: HANGAR.startYawDeg, elevationDeg: HANGAR.elevationDeg });
  const [sized, setSized] = useState(0);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const { stage, canvas } = scene;

  useEffect(() => {
    stage.setAircraft(aircraft);
    const frame = requestAnimationFrame(() => {
      const layout = stage.layout();
      if (layout) stage.draw(hangarFrame(layout, turn.yawDeg, turn.elevationDeg, modelLayer));
    });
    return () => cancelAnimationFrame(frame);
  }, [stage, aircraft, turn, modelLayer, sized]);

  const down = (e: ReactPointerEvent<HTMLDivElement>): void => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY };
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    drag.current = { x: e.clientX, y: e.clientY };
    setTurn((v) => ({ yawDeg: v.yawDeg - dx * DRAG.yawPerPx, elevationDeg: Math.min(HANGAR.maxElevationDeg, Math.max(HANGAR.minElevationDeg, v.elevationDeg + dy * DRAG.elevationPerPx)) }));
  };
  const up = (): void => {
    drag.current = null;
  };
  return (
    <SceneSlot
      stage={stage}
      canvas={canvas}
      label={t(lang, "hangarSceneLabel", { length: fmt.fixed(aircraft.bodyLength_m, 1), span: fmt.fixed(aircraft.span_m, 1) })}
      className="flight-hangar-scene"
      onSize={(w, h) => setSized(Math.round(w) * 10000 + Math.round(h))}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    />
  );
}

export function Hangar({ lang, design, aircraft, onChange, onBoard, scene }: { lang: Lang; design: Design; aircraft: Aircraft; onChange: (d: Design) => void; onBoard: () => void; scene: SceneState }) {
  const [modelLayer, setModelLayer] = useState(false);
  const capacity = fuelSliderMax(aircraft);
  const fuel = fuelLoad(design, aircraft);
  const figures = hangarFigures(aircraft, fuel);
  const set = (patch: Partial<Design>): void => {
    const next = { ...design, ...patch };
    onChange(next);
  };
  return (
    <main className={scene.kind === "none" ? "flight-hangar" : "flight-hangar flight-hangar-wide"}>
      {scene.kind !== "none" && (
        <section className="flight-hangar-view">
          {scene.kind === "ready" ? <ApronView scene={scene} aircraft={aircraft} lang={lang} modelLayer={modelLayer} /> : <p className="flight-hangar-scene flight-hangar-loading">{t(lang, "loading")}</p>}
          <div className="flight-hangar-under">
            <p className="flight-note">{t(lang, "dragHint")}</p>
            <button type="button" aria-pressed={modelLayer} onClick={() => setModelLayer((v) => !v)}>
              {t(lang, "modelLayer")}
            </button>
          </div>
          {modelLayer && <p className="flight-note">{t(lang, "modelLegend")}</p>}
        </section>
      )}
      <section className="flight-hangar-controls">
        <h2>{t(lang, "hangarTitle")}</h2>
        {scene.kind === "none" && <SideView aircraft={aircraft} lang={lang} />}
        <div className="flight-wings">
          {TESTED_WINGS.map((id) => (
            <WingButton key={id} id={id} lang={lang} active={design.wing === id} onPick={() => set({ wing: id })} />
          ))}
        </div>
        <p className="flight-note">{t(lang, "wingsNote", { year: String(REPORT_YEAR) })}</p>

        <label className="flight-control">
          <span>{t(lang, "wingSize", { S: fmt.fixed(design.area_m2, 0) })}</span>
          <input type="range" min={AREA_RANGE.min} max={AREA_RANGE.max} step={AREA_RANGE.step} value={design.area_m2} onChange={(e) => set({ area_m2: Number(e.target.value) })} />
        </label>
        <label className="flight-control">
          <span>{t(lang, "fuel", { f: fmt.kg(fuel) })}</span>
          <input type="range" min={0} max={capacity} step={FUEL_STEP} value={fuel} onChange={(e) => set({ fuel_kg: Number(e.target.value) })} />
        </label>
        <label className="flight-control">
          <span>{t(lang, "thrust", { T: fmt.kN(design.thrust_N) })}</span>
          <input type="range" min={THRUST_RANGE.min} max={THRUST_RANGE.max} step={THRUST_RANGE.step} value={design.thrust_N} onChange={(e) => set({ thrust_N: Number(e.target.value) })} />
        </label>

        <div className="flight-readings" aria-live="polite">
          <p>{t(lang, "takeoffWeight", { W: fmt.kg(figures.mass_kg) })}</p>
          <p>{t(lang, "thrustToWeight", { tw: fmt.ratio(figures.thrustToWeight) })}</p>
          <p>{t(lang, "takeoffSpeed", { v: fmt.kmh(figures.takeoffSpeed_m_s) })}</p>
        </div>
        <p className="flight-note">{t(lang, "hangarNote")}</p>
        <p className="flight-note">{t(lang, "rangeNote")}</p>
        <p className="flight-note">{t(lang, "provisionalEngine")}</p>
        <button type="button" className="flight-primary" onClick={() => onBoard()}>
          {t(lang, "board")}
        </button>
      </section>
    </main>
  );
}
