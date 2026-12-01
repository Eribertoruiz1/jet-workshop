import { forwardRef, useImperativeHandle, useRef } from "react";
import type { FlightEvidence, Observation } from "@jet-workshop/physics/flight";
import * as fmt from "../format.ts";
import { RUNWAY_LENGTH_M } from "../scenario.ts";
import { t, type Lang, type StringKey } from "../strings.ts";

/**
 * The readouts over the 3D scene (brief 008, "Vuelo"). Text and symbols
 * straight on the picture, no panels. The figures change every frame, so
 * they are written to the page directly, not through React: the scene is
 * never rebuilt for a number.
 *
 * Every figure comes from `observe`, and each symbol from a variable of the
 * model: the horizon line and the path marker from where the level direction
 * and the direction of flight fall on the screen; the arrows from the four
 * forces and their sum; the cone from asin(1 / M).
 */

/** A point of the picture, in pixels from its top left. */
export interface Px {
  readonly x: number;
  readonly y: number;
}

export interface ArrowPx {
  readonly from: Px;
  readonly to: Px;
}

export interface HudFrame {
  readonly obs: Observation;
  /** The title of the failure the flight ended in; null while it flies (and after a landing). The figures then belong to that moment, and say so. */
  readonly ended: StringKey | null;
  readonly throttle: number;
  readonly toRunway_m: number;
  readonly width: number;
  readonly height: number;
  /** Where the level direction ahead falls; null when out of the picture */
  readonly horizon: Px | null;
  /** Where the direction of flight falls */
  readonly marker: Px | null;
  /** The forces layer: the four forces, their sum and, above Mach 1, the cone as lines */
  readonly forces: { readonly lift: ArrowPx; readonly drag: ArrowPx; readonly thrust: ArrowPx; readonly weight: ArrowPx; readonly sum: ArrowPx; readonly cone: readonly (readonly Px[])[] } | null;
}

export interface HudHandle {
  update(frame: HudFrame): void;
}

// After the name of a force and a colon: "Sustentación: valor estimado".
const EVIDENCE_KEY: Record<FlightEvidence, StringKey> = { validated: "hudValidated", estimated: "hudEstimated", "no-data": "hudNoData" };
const FORCES = ["lift", "drag", "thrust", "weight"] as const;
const STATUS_KEY = { lift: "statusLift", drag: "statusDrag", thrust: "statusThrust", weight: "statusWeight" } as const;
const FORCE_KEY = { lift: "forceLift", drag: "forceDrag", thrust: "forceThrust", weight: "forceWeight", sum: "forceSum" } as const;
const ARROWS = ["lift", "drag", "thrust", "weight", "sum"] as const;

const n = (x: number): string => x.toFixed(1);

/** An arrow as a path: its shaft and an open head. Empty when too short to read. */
function arrowPath(a: ArrowPx): string {
  const dx = a.to.x - a.from.x;
  const dy = a.to.y - a.from.y;
  const len = Math.hypot(dx, dy);
  if (len < 3) return "";
  const ux = dx / len;
  const uy = dy / len;
  const head = Math.min(11, 0.4 * len);
  const bx = a.to.x - ux * head;
  const by = a.to.y - uy * head;
  return `M${n(a.from.x)},${n(a.from.y)}L${n(a.to.x)},${n(a.to.y)}M${n(bx - uy * head * 0.5)},${n(by + ux * head * 0.5)}L${n(a.to.x)},${n(a.to.y)}L${n(bx + uy * head * 0.5)},${n(by - ux * head * 0.5)}`;
}

export const Hud = forwardRef<HudHandle, { lang: Lang }>(function Hud({ lang }, ref) {
  const langRef = useRef(lang);
  langRef.current = lang;
  const el = useRef<Record<string, Element | null>>({});
  const last = useRef<Record<string, string>>({});
  const keep =
    (name: string) =>
    (node: Element | null): void => {
      el.current[name] = node;
    };
  const text = (name: string, value: string): void => {
    if (last.current[name] === value) return;
    last.current[name] = value;
    const node = el.current[name];
    if (node) node.textContent = value;
  };
  const attr = (name: string, attribute: string, value: string): void => {
    const key = `${name}@${attribute}`;
    if (last.current[key] === value) return;
    last.current[key] = value;
    el.current[name]?.setAttribute(attribute, value);
  };

  useImperativeHandle(
    ref,
    () => ({
      update(f) {
        const L = langRef.current;
        const o = f.obs;
        attr("hud", "data-ended", f.ended ? "1" : "0");
        text("endedTitle", f.ended ? t(L, f.ended) : "");
        text("speed", t(L, "speedKmh", { v: fmt.kmh(o.speed_m_s) }));
        text("mach", t(L, "figureMach", { m: fmt.mach(o.mach) }));
        text("height", t(L, "heightValue", { h: fmt.metres(o.height_m) }));
        // Ahead of the landing runway, the distance to its threshold; over it, the runway that is left; past it, no figure.
        const past = -f.toRunway_m;
        text("runwayName", t(L, past >= 0 && past <= RUNWAY_LENGTH_M ? "runwayLeftLabel" : "runwayLabel"));
        text("runway", past > RUNWAY_LENGTH_M ? t(L, "runwayBehind") : t(L, "runwayValue", { d: fmt.km(past >= 0 ? RUNWAY_LENGTH_M - past : f.toRunway_m) }));
        text("throttle", t(L, "throttleValue", { p: fmt.percent(f.throttle) }));
        attr("throttleFill", "style", `height:${(Math.min(1, Math.max(0, f.throttle)) * 100).toFixed(1)}%`);
        text("fuel", t(L, "fuelValue", { f: fmt.percent(o.fuelFraction) }));
        text("load", t(L, "loadValue", { g: fmt.loadFactor(o.loadFactor) }));
        for (const k of FORCES) {
          text(`status-${k}`, t(L, EVIDENCE_KEY[o.evidence[k]]));
          attr(`status-${k}`, "data-evidence", o.evidence[k]);
        }
        attr("nearStall", "data-on", !f.ended && o.warnings.nearStall ? "1" : "0");
        attr("wingLimit", "data-on", !f.ended && o.warnings.wingLimit ? "1" : "0");
        text("engineLimit", o.warnings.engineLimits.map((l) => t(L, "engineLimit", { limit: l.id })).join(" · "));
        attr("engineLimit", "data-on", !f.ended && o.warnings.engineLimits.length ? "1" : "0");

        attr("symbols", "viewBox", `0 0 ${f.width.toFixed(0)} ${f.height.toFixed(0)}`);
        const half = Math.min(0.11 * f.width, 190);
        for (const layer of ["edge", "ink"]) {
          attr(`horizon-${layer}`, "d", f.horizon ? `M${n(f.horizon.x - half)},${n(f.horizon.y)}H${n(f.horizon.x - 26)}M${n(f.horizon.x + 26)},${n(f.horizon.y)}H${n(f.horizon.x + half)}` : "");
          attr(
            `marker-${layer}`,
            "d",
            f.marker ? `M${n(f.marker.x - 22)},${n(f.marker.y)}h14m16,0h14M${n(f.marker.x)},${n(f.marker.y - 8)}v-9M${n(f.marker.x + 8)},${n(f.marker.y)}a8,8 0 1,0 -16,0a8,8 0 1,0 16,0` : "",
          );
          for (const k of ARROWS) attr(`arrow-${k}-${layer}`, "d", f.forces ? arrowPath(f.forces[k]) : "");
          attr(`cone-${layer}`, "d", f.forces ? f.forces.cone.map((line) => line.map((p, i) => `${i ? "L" : "M"}${n(p.x)},${n(p.y)}`).join("")).join("") : "");
        }
        for (const k of ARROWS) {
          const a = f.forces?.[k];
          const long = a ? Math.hypot(a.to.x - a.from.x, a.to.y - a.from.y) : 0;
          attr(`label-${k}`, "visibility", a && long > 26 ? "visible" : "hidden");
          if (a && long > 26) {
            attr(`label-${k}`, "x", n(a.to.x + ((a.to.x - a.from.x) / long) * 10));
            attr(`label-${k}`, "y", n(a.to.y + ((a.to.y - a.from.y) / long) * 10 + 4));
            attr(`label-${k}`, "text-anchor", a.to.x - a.from.x < -6 ? "end" : a.to.x - a.from.x > 6 ? "start" : "middle");
          }
        }
      },
    }),
    [],
  );

  return (
    <div className="flight-hud" ref={keep("hud") as (e: HTMLDivElement | null) => void} data-ended="0">
      <svg ref={keep("symbols") as (e: SVGSVGElement | null) => void} className="flight-hud-symbols" aria-hidden="true" preserveAspectRatio="none">
        {(["edge", "ink"] as const).map((layer) => (
          <g key={layer} className={`flight-hud-${layer}`}>
            <path ref={keep(`cone-${layer}`)} className="flight-hud-cone" />
            <path ref={keep(`horizon-${layer}`)} />
            <path ref={keep(`marker-${layer}`)} />
            {ARROWS.map((k) => (
              <path key={k} ref={keep(`arrow-${k}-${layer}`)} className={k === "sum" ? "flight-hud-sum" : undefined} />
            ))}
          </g>
        ))}
        {ARROWS.map((k) => (
          <text key={k} ref={keep(`label-${k}`)} className={k === "sum" ? "flight-hud-label flight-hud-sum" : "flight-hud-label"} visibility="hidden">
            {t(lang, FORCE_KEY[k])}
          </text>
        ))}
      </svg>

      <p ref={keep("endedTitle") as (e: HTMLParagraphElement | null) => void} className="flight-hud-ended-title" role="status" />
      <div className="flight-hud-corner flight-hud-tl">
        <span className="flight-hud-ended">{t(lang, "atFailure")}</span>
        <span className="flight-hud-name">{t(lang, "speedLabel")}</span>
        <strong ref={keep("speed")} className="flight-hud-big flight-num" />
        <span ref={keep("mach")} className="flight-hud-value flight-num" />
      </div>
      <div className="flight-hud-corner flight-hud-tr">
        <span className="flight-hud-ended" aria-hidden="true">
          {t(lang, "atFailure")}
        </span>
        <span className="flight-hud-name">{t(lang, "heightLabel")}</span>
        <strong ref={keep("height")} className="flight-hud-big flight-num" />
        <span ref={keep("runwayName")} className="flight-hud-name" />
        <span ref={keep("runway")} className="flight-hud-value flight-num" />
      </div>
      <div className="flight-hud-corner flight-hud-bl">
        <div className="flight-hud-throttle" aria-hidden="true">
          <div ref={keep("throttleFill") as (e: HTMLDivElement | null) => void} />
        </div>
        <div className="flight-hud-stack">
          <span className="flight-hud-ended" aria-hidden="true">
            {t(lang, "atFailure")}
          </span>
          <span className="flight-hud-name">{t(lang, "throttle")}</span>
          <span ref={keep("throttle")} className="flight-hud-value flight-num" />
          <span className="flight-hud-name">{t(lang, "fuelLabel")}</span>
          <span ref={keep("fuel")} className="flight-hud-value flight-num" />
        </div>
      </div>
      <div className="flight-hud-corner flight-hud-br">
        <span className="flight-hud-ended" aria-hidden="true">
          {t(lang, "atFailure")}
        </span>
        <span className="flight-hud-name">{t(lang, "loadLabel")}</span>
        <strong ref={keep("load")} className="flight-hud-value flight-num" />
        <ul className="flight-hud-status" aria-label={t(lang, "statusLabel")}>
          {FORCES.map((k) => (
            <li key={k}>
              <span className="flight-hud-name">{t(lang, STATUS_KEY[k])}:</span> <span ref={keep(`status-${k}`)} />
            </li>
          ))}
        </ul>
        <span className="flight-hud-name">{t(lang, "reportEngine")}</span>
      </div>
      <p className="flight-hud-warnings" role="status">
        <span ref={keep("nearStall")} className="flight-hud-warn" data-on="0">
          {t(lang, "nearStall")}
        </span>
        <span ref={keep("wingLimit")} className="flight-hud-stop" data-on="0">
          {t(lang, "wingLimit")}
        </span>
        <span ref={keep("engineLimit")} className="flight-hud-warn" data-on="0" />
      </p>
    </div>
  );
});
