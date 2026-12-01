import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { DT, observe, step, type Aircraft, type Controls, type FlightEvidence, type FlightState, type Observation } from "@jet-workshop/physics/flight";
import { drawScene, type Palette } from "./draw.ts";
import * as fmt from "./format.ts";
import { profile } from "./profile.ts";
import { OUTCOME_TITLE } from "./Report.tsx";
import { toLandingRunway } from "./scenario.ts";
import { VIEW_DIMENSIONS, t, type Lang, type StringKey } from "./strings.ts";
import { lookAhead, type CameraPose, type Look } from "./view3d/camera.ts";
import { DEV, publish } from "./view3d/dev.ts";
import { fovFor, shakeAmplitude, shakeOffset } from "./view3d/effects.ts";
import { HOLD_GRACE_S, failureCamera, failureOf, holdSeconds, type Failure } from "./view3d/failure.ts";
import { Hud, type HudHandle } from "./view3d/Hud.tsx";
import { blend } from "./view3d/pose.ts";
import { SceneSlot } from "./view3d/SceneSlot.tsx";
import type { FlightScript } from "./view3d/scripts.ts";
import { machCone, symbols } from "./view3d/symbols.ts";
import type { SceneState } from "./view3d/useStage.ts";
import { failureSceneFrame, flightCamera, flightFrame, nextCamera, viewBlend, viewStart, viewStep, type CameraKind } from "./view3d/view.ts";
import { runwayBoxes } from "./view3d/world/layout.ts";

/** Longest real time integrated in one frame, s; longer frames run the flight slower instead of jumping. */
export const MAX_FRAME_S = 0.1;
/** A gap longer than this between frames (the tab was hidden or the device slept) pauses the flight. */
export const PAUSE_GAP_S = 0.5;
/** Throttle travel per second while W or S is held. */
const KEY_THROTTLE_RATE = 0.5;
/** Stick from the arrow keys, as a fraction of the pitch-rate limit; with Shift, full stick. */
const KEY_PITCH = 0.4;
/** The key help leaves the screen after this long, s. */
export const HELP_S = 8;
/** Narrower than this, the page opens in the side view, which has the touch controls. */
export const WIDE_PX = 700;
/** Looking around with the right button: degrees per pixel, and the time the view takes to come back, s. */
const LOOK = { yawPerPx: 0.28, pitchPerPx: 0.2, back_s: 0.22 } as const;

const EVIDENCE_KEY: Record<FlightEvidence, StringKey> = { validated: "validated", estimated: "estimated", "no-data": "noData" };
const CAMERA_KEY: Record<CameraKind, StringKey> = { chase: "cameraChase", flyby: "cameraFlyby", tower: "cameraTower" };
const DEG = Math.PI / 180;

function cssVar(name: string, fallback: string): string {
  if (typeof document === "undefined") return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

function palette(): Palette {
  return {
    page: cssVar("--page", "#f5f6f8"),
    ink: cssVar("--ink", "#15181c"),
    ink2: cssVar("--ink-2", "#5b6470"),
    grid: cssVar("--grid", "#dde1e6"),
    accent: cssVar("--accent", "#1f5fbf"),
    font: cssVar("--text", "B612, system-ui, sans-serif"),
  };
}

/** Touch stick to command: a gentle centre, full rate at the ends (a control choice, not physics). */
export function stickCurve(d: number): number {
  const c = Math.max(-1, Math.min(1, d));
  return Math.sign(c) * c * c;
}

/** What a script that drives the page compares: the state when the model stopped, and the one the report is given. */
const figuresOf = (s: FlightState): Record<string, number> => ({ t: s.t, x: s.x, h: s.h, vx: s.vx, vz: s.vz, theta: s.theta, fuel_kg: s.fuel_kg });

type Mode = "3d" | "side";

interface Toggles {
  camera: CameraKind;
  forces: boolean;
  model: boolean;
}

export function Flight({
  lang,
  aircraft,
  start,
  onEnd,
  onHangar,
  script,
  scene,
}: {
  lang: Lang;
  aircraft: Aircraft;
  start: FlightState;
  onEnd: (end: FlightState) => void;
  onHangar: () => void;
  script?: FlightScript;
  scene: SceneState;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<HudHandle>(null);
  const sim = useRef({ prev: start, cur: start, acc: 0, last: null as number | null, steps: 0, viewPrev: viewStart, viewCur: viewStart, endedAt: null as number | null, failure: null as { readonly what: Failure; readonly camera: CameraPose } | null, skip: false });
  const input = useRef({ throttle: 0, touchPitch: 0, keys: new Set<string>() });
  const look = useRef({ yaw: 0, pitch: 0, held: false, x: 0, y: 0 });
  const pausedRef = useRef(false);
  const langRef = useRef(lang);
  const [paused, setPaused] = useState(false);
  const [mode, setMode] = useState<Mode>(() => (scene.kind !== "none" && (typeof window === "undefined" || window.innerWidth >= WIDE_PX) ? "3d" : "side"));
  const [toggles, setToggles] = useState<Toggles>({ camera: "chase", forces: false, model: false });
  const [help, setHelp] = useState(true);
  const [obs, setObs] = useState<Observation>(() => observe(start, aircraft));
  const [state, setState] = useState<FlightState>(start);
  const [throttle, setThrottle] = useState(0);
  const [stick, setStick] = useState(0);
  const prof = useMemo(() => profile(aircraft), [aircraft]);
  const runways = useMemo(() => runwayBoxes(start.scenario), [start.scenario]);
  const size = useRef({ w: 360, h: 300, dpr: 1 });
  const sceneSize = useRef({ w: 1280, h: 720 });
  const onEndRef = useRef(onEnd);
  const modeRef = useRef(mode);
  const togglesRef = useRef(toggles);
  langRef.current = lang;
  onEndRef.current = onEnd;
  modeRef.current = mode;
  togglesRef.current = toggles;
  const stage = scene.kind === "ready" ? scene.stage : null;
  const show3d = mode === "3d" && scene.kind === "ready";
  const preparing = scene.kind === "loading" && mode === "3d";

  const setPause = useCallback((p: boolean) => {
    pausedRef.current = p;
    setPaused(p);
    sim.current.last = null;
  }, []);

  const controls = (): Controls => {
    const k = input.current.keys;
    const full = k.has("Shift") ? 1 : KEY_PITCH;
    const keyPitch = (k.has("ArrowDown") ? full : 0) - (k.has("ArrowUp") ? full : 0);
    return { throttle: input.current.throttle, pitch: keyPitch !== 0 ? keyPitch : input.current.touchPitch, afterburner: false };
  };

  // The aircraft on the stage.
  useEffect(() => {
    stage?.setAircraft(aircraft);
  }, [stage, aircraft]);

  // The side view's canvas follows its box, at the device's pixel density.
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const fit = (): void => {
      const r = wrap.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      size.current = { w: r.width, h: r.height, dpr };
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [show3d]);

  // The key help leaves after a while.
  useEffect(() => {
    if (!help) return;
    const timer = window.setTimeout(() => setHelp(false), HELP_S * 1000);
    return () => window.clearTimeout(timer);
  }, [help]);

  // Keyboard.
  useEffect(() => {
    const down = (e: KeyboardEvent): void => {
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      // Once the model has stopped, any key goes on to the report: a key pressed now, not one held since before.
      if (sim.current.endedAt !== null) {
        if (!e.repeat && performance.now() - sim.current.endedAt > HOLD_GRACE_S * 1000) sim.current.skip = true;
        return;
      }
      if (e.repeat && ["p", "c", "f", "m", "v", "h"].includes(key)) return;
      if (key === "p") {
        setPause(!pausedRef.current);
        return;
      }
      if (key === "c") setToggles((x) => ({ ...x, camera: nextCamera(x.camera) }));
      if (key === "f") setToggles((x) => ({ ...x, forces: !x.forces }));
      if (key === "m") setToggles((x) => ({ ...x, model: !x.model }));
      if (key === "v") setMode((x) => (x === "3d" ? "side" : "3d"));
      if (key === "h") setHelp((x) => !x);
      if (["w", "s", "ArrowUp", "ArrowDown", "Shift"].includes(key)) {
        input.current.keys.add(key);
        if (key.startsWith("Arrow")) e.preventDefault();
      }
    };
    const up = (e: KeyboardEvent): void => {
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      input.current.keys.delete(key);
    };
    const hidden = (): void => {
      if (document.hidden) setPause(true);
    };
    // A key released while the window had no focus never sends keyup: forget every key.
    const blur = (): void => input.current.keys.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [setPause]);

  // The loop: fixed physics steps of DT, drawing interpolated between the last two states.
  useEffect(() => {
    // The flight does not start while the scene is being prepared.
    if (preparing) return;
    let raf = 0;
    const frameTimes: number[] = [];
    const frameHeights: number[] = [];
    const frameAlong: number[] = [];
    const pal = palette();
    const frame = (now: number): void => {
      const s = sim.current;
      const last = s.last ?? now;
      const elapsed = (now - last) / 1000;
      s.last = now;
      // A scripted flight (development only) is not paused by a slow frame: it has to reach its marks.
      if (elapsed > PAUSE_GAP_S && !pausedRef.current && !s.cur.outcome && !script) setPause(true);
      const in3d = modeRef.current === "3d" && stage !== null;
      const dt = Math.min(elapsed, MAX_FRAME_S);
      if (!pausedRef.current) {
        const k = input.current.keys;
        if (k.has("w") || k.has("s")) {
          const d = ((k.has("w") ? 1 : 0) - (k.has("s") ? 1 : 0)) * KEY_THROTTLE_RATE * dt;
          input.current.throttle = Math.min(1, Math.max(0, input.current.throttle + d));
          if (!in3d) setThrottle(input.current.throttle);
        }
        if (!s.cur.outcome) s.acc += dt;
        let c = controls();
        while (s.acc >= DT && !s.cur.outcome) {
          if (script) c = script.controls(s.steps, s.cur, aircraft);
          s.prev = s.cur;
          s.cur = step(s.cur, c, aircraft, DT);
          s.viewPrev = s.viewCur;
          s.viewCur = viewStep(s.viewCur, s.cur, aircraft, DT);
          s.acc -= DT;
          s.steps++;
          if (script && s.steps % 120 === 0) {
            const at = observe(s.cur, aircraft);
            publish({ [`t${s.steps / 120}`]: { t: s.cur.t, x: s.cur.x, h: s.cur.h, mach: at.mach, maxMach: s.cur.records.maxMach, fuel_kg: s.cur.fuel_kg, liftoff: s.cur.records.liftoff } });
          }
        }
        if (script) input.current.throttle = c.throttle;
        if (!in3d) setStick(c.pitch);
      }
      // Once the flight has ended the model stands still: the picture is the last state, not a blend towards a step that will not come.
      const a = s.cur.outcome ? 1 : Math.min(1, s.acc / DT);
      const o = observe(s.cur, aircraft);
      const layout = stage?.layout() ?? null;
      if (in3d && stage && layout) {
        const drawn = blend(s.prev, s.cur, a);
        const lk = look.current;
        if (!lk.held && (lk.yaw !== 0 || lk.pitch !== 0)) {
          const keepShare = Math.exp(-Math.max(elapsed, 0) / LOOK.back_s);
          lk.yaw = Math.abs(lk.yaw) < 1e-4 ? 0 : lk.yaw * keepShare;
          lk.pitch = Math.abs(lk.pitch) < 1e-4 ? 0 : lk.pitch * keepShare;
        }
        const looking: Look = lk.yaw === 0 && lk.pitch === 0 ? lookAhead : { yaw: lk.yaw, pitch: lk.pitch };
        const tg = togglesRef.current;
        const shake = pausedRef.current || s.cur.outcome ? 0 : shakeAmplitude({ onGround: s.cur.phase === "ground", groundSpeed_m_s: o.speed_m_s, nearStall: o.warnings.nearStall, loadFactor: o.loadFactor });
        const view = viewBlend(s.viewPrev, s.viewCur, a);
        const held = s.cur.outcome !== null && s.cur.outcome.kind !== "landed";
        const camera = s.failure?.camera ?? flightCamera(drawn, view, layout, runways, { camera: tg.camera, look: looking, fovDeg: fovFor(o.speed_m_s), shake: shakeOffset(shake, s.cur.t + s.acc) });
        // After the end the model's clock stands still; the dust it left goes on settling in the held picture.
        const clock = s.cur.t + (s.endedAt !== null ? (now - s.endedAt) / 1000 : s.acc);
        // After a failure the picture is drawing: the pieces, the dust and the smoke, from the last state of the model and the time since.
        stage.draw(s.failure ? failureSceneFrame(s.failure.what, camera, (now - (s.endedAt ?? now)) / 1000, view, clock) : flightFrame(drawn, camera, tg.model, view, clock, machCone(o, aircraft, drawn, layout.axisHeight_m, tg.forces && !held)));
        const { w, h } = sceneSize.current;
        hudRef.current?.update({ obs: o, ended: held && s.cur.outcome ? OUTCOME_TITLE[s.cur.outcome.kind] : null, throttle: input.current.throttle, toRunway_m: toLandingRunway(s.cur.x), width: w, height: h, ...symbols(stage.project, s.cur, o, aircraft, drawn, layout.axisHeight_m, w, h, held ? { camera: "tower", forces: false } : tg) });
        if (DEV) {
          // For the capture script: what the last frame cost, and the time between frames of a scripted flight.
          if (script && elapsed > 0 && frameTimes.length < 200000) {
            frameTimes.push(Math.round(elapsed * 1e5) / 100);
            frameHeights.push(Math.round(s.cur.h));
            frameAlong.push(Math.round(s.cur.x));
          }
          publish({ frame: { now, steps: s.steps, stats: stage.stats() }, frameTimes, frameHeights, frameAlong });
        }
      } else {
        const ctx = canvasRef.current?.getContext("2d");
        if (ctx) {
          const { w, h, dpr } = size.current;
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          const lerp = (p: number, q: number): number => p + (q - p) * a;
          const L = langRef.current;
          drawScene(ctx, w, h, pal, { x: lerp(s.prev.x, s.cur.x), h: lerp(s.prev.h, s.cur.h), theta: lerp(s.prev.theta, s.cur.theta), obs: o }, prof, s.cur.scenario, {
            lift: t(L, "forceLift"),
            weight: t(L, "forceWeight"),
            thrust: t(L, "forceThrust"),
            drag: t(L, "forceDrag"),
            sum: t(L, "forceSum"),
            height: (m) => t(L, "heightValue", { h: fmt.metres(m) }),
            scale: (m) => t(L, "scaleBar", { d: fmt.metres(m) }),
            paused: pausedRef.current ? t(L, "paused") : null,
          });
        }
        setObs(o);
        setState(s.cur);
      }
      if (s.cur.outcome) {
        // The model has stopped. The 3D view holds its last picture a moment; the side view goes straight to the report, as before.
        if (s.endedAt === null) {
          s.endedAt = now;
          const what = in3d ? failureOf(s.cur, aircraft) : null;
          s.failure = what ? { what, camera: failureCamera(what) } : null;
          publish({ stoppedAt: figuresOf(s.cur), outcome: s.cur.outcome.kind });
        }
        const hold = in3d ? holdSeconds(s.cur) : 0;
        if (s.skip || now - s.endedAt >= hold * 1000) {
          publish({ reportedAt: figuresOf(s.cur), heldFor_s: (now - s.endedAt) / 1000 });
          onEndRef.current(s.cur);
          return;
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // The loop is built once per flight; inputs, language, toggles and the end callback are read from refs.
  }, [aircraft, prof, setPause, script, runways, stage, preparing]);

  // Touch: throttle lever on the left, pitch zone on the right (side view).
  const lever = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.type === "pointerdown") e.currentTarget.setPointerCapture(e.pointerId);
    else if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const r = e.currentTarget.getBoundingClientRect();
    const v = Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height));
    input.current.throttle = v;
    setThrottle(v);
  };
  const pitchStart = useRef<number | null>(null);
  const pitchMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const r = e.currentTarget.getBoundingClientRect();
    if (e.type === "pointerdown") {
      e.currentTarget.setPointerCapture(e.pointerId);
      pitchStart.current = e.clientY;
    }
    if (pitchStart.current === null) return;
    input.current.touchPitch = stickCurve((e.clientY - pitchStart.current) / (r.height / 2));
  };
  const pitchEnd = (): void => {
    pitchStart.current = null;
    input.current.touchPitch = 0;
  };

  // Looking around with the right button (3D view).
  const lookDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.button !== 2) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    look.current = { ...look.current, held: true, x: e.clientX, y: e.clientY };
  };
  const lookMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const lk = look.current;
    if (!lk.held) return;
    lk.yaw = Math.max(-Math.PI, Math.min(Math.PI, lk.yaw + (e.clientX - lk.x) * LOOK.yawPerPx * DEG));
    lk.pitch = Math.max(-70 * DEG, Math.min(70 * DEG, lk.pitch + (e.clientY - lk.y) * LOOK.pitchPerPx * DEG));
    lk.x = e.clientX;
    lk.y = e.clientY;
  };
  const lookUp = (): void => {
    look.current.held = false;
  };

  const dims = { n: String(VIEW_DIMENSIONS) };

  if (preparing) {
    return (
      <main className="flight-flight3d">
        <p className="flight-scene3d flight-hangar-loading">{t(lang, "loading")}</p>
      </main>
    );
  }

  if (show3d && scene.kind === "ready") {
    return (
      <main className="flight-flight3d">
        <SceneSlot
          stage={scene.stage}
          canvas={scene.canvas}
          label={t(lang, "scene3dLabel", dims)}
          className="flight-scene3d"
          data-paused={paused ? "1" : "0"}
          onSize={(w, h) => {
            sceneSize.current = { w, h };
          }}
          onPointerDown={lookDown}
          onPointerMove={lookMove}
          onPointerUp={lookUp}
          onPointerCancel={lookUp}
          onContextMenu={(e) => e.preventDefault()}
        >
          <Hud ref={hudRef} lang={lang} />
          <div className="flight-hud-switches">
            <button type="button" onClick={() => setToggles((x) => ({ ...x, camera: nextCamera(x.camera) }))}>
              {t(lang, CAMERA_KEY[toggles.camera])}
            </button>
            <button type="button" aria-pressed={toggles.forces} onClick={() => setToggles((x) => ({ ...x, forces: !x.forces }))}>
              {t(lang, "forcesLayer")}
            </button>
            <button type="button" aria-pressed={toggles.model} onClick={() => setToggles((x) => ({ ...x, model: !x.model }))}>
              {t(lang, "modelLayer")}
            </button>
            <button type="button" onClick={() => setMode("side")}>
              {t(lang, "sideView")}
            </button>
            <button type="button" aria-pressed={paused} onClick={() => setPause(!paused)}>
              {t(lang, "pause")}
            </button>
          </div>
          {help && !paused && (
            <dl className="flight-hud-keys" aria-label={t(lang, "keysLabel")}>
              {(
                [
                  ["throttle", ["W", "S"]],
                  ["pitch", ["↑", "↓"]],
                  ["keyCamera", ["C"]],
                  ["forcesLayer", ["F"]],
                  ["keyModel", ["M"]],
                  ["keySide", ["V"]],
                  ["pause", ["P"]],
                  ["keyHelp", ["H"]],
                ] as const
              ).map(([key, caps]) => (
                <div key={key}>
                  <dt>{t(lang, key)}</dt>
                  <dd>
                    {caps.map((c) => (
                      <kbd key={c}>{c}</kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {paused && (
            <div className="flight-hud-pause">
              <h2>{t(lang, "paused")}</h2>
              <div className="flight-hud-pause-buttons">
                <button type="button" className="flight-primary" onClick={() => setPause(false)}>
                  {t(lang, "resume")}
                </button>
                <button type="button" onClick={onHangar}>
                  {t(lang, "toHangar")}
                </button>
              </div>
              <p>{t(lang, "pauseNote")}</p>
            </div>
          )}
        </SceneSlot>
      </main>
    );
  }

  const ev = (e: FlightEvidence): string => t(lang, EVIDENCE_KEY[e]);
  const engineWarnings = obs.warnings.engineLimits;
  const toRunway = toLandingRunway(state.x);

  return (
    <main className="flight-flight">
      {scene.kind === "none" && <p className="flight-note">{t(lang, "noWebgl", dims)}</p>}
      {scene.kind === "ready" && (
        <button type="button" className="flight-leave" onClick={() => setMode("3d")}>
          {t(lang, "view3d", dims)}
        </button>
      )}
      <div className="flight-scene" ref={wrapRef}>
        <canvas ref={canvasRef} role="img" aria-label={t(lang, "sceneLabel")} />
      </div>
      <section className="flight-readouts" aria-live="off">
        <div>
          <span>{t(lang, "speedLabel")}</span>
          <strong className="flight-num">{t(lang, "speedValue", { v: fmt.kmh(obs.speed_m_s), m: fmt.mach(obs.mach) })}</strong>
        </div>
        <div>
          <span>{t(lang, "heightLabel")}</span>
          <strong className="flight-num">{t(lang, "heightValue", { h: fmt.metres(obs.height_m) })}</strong>
        </div>
        <div>
          <span>{t(lang, "fuelLabel")}</span>
          <strong className="flight-num">{t(lang, "fuelValue", { f: fmt.percent(obs.fuelFraction) })}</strong>
        </div>
        <div>
          <span>{t(lang, "loadLabel")}</span>
          <strong className="flight-num">{t(lang, "loadValue", { g: fmt.loadFactor(obs.loadFactor) })}</strong>
        </div>
        <div>
          <span>{t(lang, "runwayLabel")}</span>
          <strong className="flight-num">{t(lang, "runwayValue", { d: fmt.km(toRunway) })}</strong>
        </div>
      </section>
      <section className="flight-status" aria-label={t(lang, "statusLabel")}>
        <h3>{t(lang, "statusLabel")}</h3>
        <ul>
          {(
            [
              ["statusLift", obs.evidence.lift],
              ["statusDrag", obs.evidence.drag],
              ["statusThrust", obs.evidence.thrust],
              ["statusWeight", obs.evidence.weight],
            ] as const
          ).map(([key, e]) => (
            <li key={key} data-evidence={e}>
              <span>{t(lang, key)}</span> {ev(e)}
            </li>
          ))}
          <li>{t(lang, "reportEngine")}</li>
        </ul>
      </section>
      <p className="flight-warnings" role="status">
        {obs.warnings.nearStall && <span className="flight-warn">{t(lang, "nearStall")}</span>}
        {obs.warnings.wingLimit && <span className="flight-stop">{t(lang, "wingLimit")}</span>}
        {engineWarnings.map((l) => (
          <span key={l.id} className="flight-warn">
            {t(lang, "engineLimit", { limit: l.id })}
          </span>
        ))}
      </p>
      <section className="flight-controls">
        <div
          className="flight-lever"
          role="slider"
          aria-label={t(lang, "throttle")}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(throttle * 100)}
          onPointerDown={lever}
          onPointerMove={lever}
        >
          <span className="flight-lever-label">{t(lang, "throttle")}</span>
          <div className="flight-lever-fill" style={{ height: `${throttle * 100}%` }} />
          <span className="flight-lever-value flight-num">{fmt.percent(throttle)}</span>
        </div>
        <div className="flight-pitch" onPointerDown={pitchMove} onPointerMove={pitchMove} onPointerUp={pitchEnd} onPointerCancel={pitchEnd}>
          <span className="flight-pitch-label">{t(lang, "pitch")}</span>
          <span className="flight-pitch-hint">{t(lang, "pitchHint")}</span>
          <div className="flight-pitch-mark" style={{ top: `${50 + stick * 45}%` }} />
        </div>
        <button type="button" className="flight-pause" aria-pressed={paused} onClick={() => setPause(!paused)}>
          {paused ? t(lang, "resume") : t(lang, "pause")}
        </button>
      </section>
      {paused && (
        <button type="button" className="flight-leave" onClick={onHangar}>
          {t(lang, "toHangar")}
        </button>
      )}
      <p className="flight-keys">{t(lang, "keys")}</p>
    </main>
  );
}
