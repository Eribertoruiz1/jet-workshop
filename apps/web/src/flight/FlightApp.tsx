import { useCallback, useMemo, useState } from "react";
import type { TestedWingId } from "@jet-workshop/physics";
import { initialState, makeAircraft, makePlaceholderEngine, type Aircraft, type FlightState } from "@jet-workshop/physics/flight";
import { loadTables } from "./data.ts";
import { Flight } from "./Flight.tsx";
import { Hangar, defaultDesign, fuelLoad, type Design } from "./Hangar.tsx";
import { Report } from "./Report.tsx";
import { LANDING_RUNWAY_START_M, SCENARIO } from "./scenario.ts";
import { initialLang, t, type Lang } from "./strings.ts";
import { wingBody } from "./tables.ts";
import { devParam } from "./view3d/dev.ts";
import { Photo } from "./view3d/Photo.tsx";
import { useStage } from "./view3d/useStage.ts";
import { scripts } from "./view3d/scripts.ts";

const TABLES = loadTables();
/** Development only: a named photo (`?photo=`) or a scripted flight (`?script=`). */
const PHOTO = devParam("photo");
const SCRIPT = scripts(LANDING_RUNWAY_START_M)[devParam("script") ?? ""];

type Phase = { kind: "hangar" } | { kind: "flight"; start: FlightState; run: number } | { kind: "report"; end: FlightState };

export function buildAircraft(design: Design, tables: Record<TestedWingId, Aircraft["aero"]>): Aircraft {
  return makeAircraft({
    wing: wingBody(design.wing),
    aero: tables[design.wing],
    wingArea_m2: design.area_m2,
    engine: makePlaceholderEngine({ staticThrust_N: design.thrust_N }),
  });
}

export function FlightApp() {
  if (PHOTO) return <PhotoApp name={PHOTO} />;
  return <FlightPage />;
}

/** Photo mode (development only): one frame of a named shot, and nothing else of the page. */
function PhotoApp({ name }: { name: string }) {
  const tables = TABLES.ok ? TABLES.tables : null;
  const build = useCallback((d: Design) => (tables ? buildAircraft(d, tables) : null), [tables]);
  return <Photo name={name} build={build} />;
}

function FlightPage() {
  const scene = useStage(SCENARIO);
  const [lang, setLang] = useState<Lang>(() => initialLang(typeof navigator === "undefined" ? undefined : navigator.language));
  const tables = TABLES.ok ? TABLES.tables : null;
  const [design, setDesign] = useState<Design>(SCRIPT?.design ?? defaultDesign);
  const [phase, setPhase] = useState<Phase>(() => {
    if (!SCRIPT || !tables) return { kind: "hangar" };
    const ac = buildAircraft(SCRIPT.design, tables);
    return { kind: "flight", start: initialState(ac, fuelLoad(SCRIPT.design, ac), SCENARIO), run: 0 };
  });
  const aircraft = useMemo(() => (tables ? buildAircraft(design, tables) : null), [design, tables]);

  const board = (): void => {
    if (!aircraft) return;
    setPhase({ kind: "flight", start: initialState(aircraft, fuelLoad(design, aircraft), SCENARIO), run: Date.now() });
  };

  return (
    <div className="flight-page" lang={lang}>
      <header className="flight-bar">
        <h1>{t(lang, "title")}</h1>
        <nav className="flight-bar-right">
          <span className="flight-lang" role="group" aria-label={t(lang, "langLabel")}>
            <button type="button" aria-pressed={lang === "es"} onClick={() => setLang("es")}>
              ES
            </button>
            <span aria-hidden="true">|</span>
            <button type="button" aria-pressed={lang === "en"} onClick={() => setLang("en")}>
              EN
            </button>
          </span>
          <a href="./index.html">{t(lang, "back")}</a>
        </nav>
      </header>
      {!TABLES.ok && <p className="flight-error">{t(lang, "dataError", { error: TABLES.error })}</p>}
      {aircraft && phase.kind === "hangar" && <Hangar lang={lang} design={design} aircraft={aircraft} onChange={setDesign} onBoard={board} scene={scene} />}
      {aircraft && phase.kind === "flight" && (
        <Flight key={phase.run} lang={lang} aircraft={aircraft} start={phase.start} onEnd={(end) => setPhase({ kind: "report", end })} onHangar={() => setPhase({ kind: "hangar" })} scene={scene} {...(SCRIPT ? { script: SCRIPT } : {})} />
      )}
      {aircraft && phase.kind === "report" && <Report lang={lang} aircraft={aircraft} end={phase.end} onAgain={board} onHangar={() => setPhase({ kind: "hangar" })} />}
    </div>
  );
}
