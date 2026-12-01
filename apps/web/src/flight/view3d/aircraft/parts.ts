/**
 * The aircraft as a list of parts, each a mesh of plain arrays. Pure, no GPU.
 *
 * Two kinds of part, and the difference matters (brief 008):
 * - `model`: the body and the wing, the only things the flight model
 *   computes. Their geometry comes from `Aircraft`, exact and at full scale:
 *   the tested body of revolution (tangent-ogive nose and cylinder) and the
 *   chosen wing, at mid height, with no dihedral. The wing's section is drawn
 *   with the NACA four-digit thickness form at the wing's thickness ratio
 *   (4 percent), as `profile.ts` does: a drawing, not the tested 65A section.
 * - `dressing`: canopy, fin, stabilizer, intakes, nozzle, nose probe, gear
 *   and lights. Drawing, sized from the body by the table in
 *   `proportions.ts`. No weight, no drag, no lift.
 *
 * Axes of the aircraft, in metres: +X towards the nose, +Y up, +Z along the
 * right wing. The origin is the model's point: the main wheels' contact with
 * the ground, on the centre line. So with the model at height zero and level,
 * the wheels touch the runway.
 */

import { NOSE_OGIVE_RADIUS_IN, ogiveRadius, type Aircraft } from "@jet-workshop/physics/flight";
import type { V3 } from "../pose.ts";
import { DRESSING } from "./proportions.ts";
import { MeshBuilder, box, liftingPanel, loftVertices, merge, revolve, sphere, type Frame, type MeshData, type Trapezoid, type Vertex } from "./surfaces.ts";

const DEG = Math.PI / 180;

export type MaterialKey = "skinBody" | "skinWing" | "skinFin" | "skin" | "antiglare" | "glass" | "dark" | "nozzle" | "soot" | "strut" | "piston" | "tyre" | "helmet" | "lightRed" | "lightGreen";

export interface Hinge {
  /** Parts with the same id turn together */
  readonly id: "nose" | "mainLeft" | "mainRight";
  /** The hinge point, in the aircraft's axes, m */
  readonly origin: V3;
  /** Axis the leg turns about */
  readonly axis: V3;
  /** Angle turned when the gear is up, rad */
  readonly stowed: number;
}

export interface Part {
  readonly name: string;
  readonly kind: "model" | "dressing";
  readonly material: MaterialKey;
  /** In the aircraft's axes; for a hinged part, relative to its hinge */
  readonly mesh: MeshData;
  readonly hinge?: Hinge;
  /** The pilot: drawn in flight, not in the hangar */
  readonly crew?: boolean;
}

export interface AircraftLayout {
  readonly diameter_m: number;
  readonly length_m: number;
  /** Station of the model's point (the main wheels), m aft of the nose tip */
  readonly mainStation_m: number;
  /** Height of the body axis above the model's point, m */
  readonly axisHeight_m: number;
  /** The body axis frame: origin at the nose tip, `along` aft, `up` up, `side` to the right */
  readonly stations: Frame;
  /** Points in the aircraft's axes, m */
  readonly noseTip: V3;
  readonly nozzleExit: V3;
  readonly wingTipRight: V3;
  readonly wingTipLeft: V3;
  /** Centre of the aircraft's bulk, for cameras and lights */
  readonly centre: V3;
  /** Radius of a sphere about `centre` that holds the whole aircraft, m */
  readonly radius_m: number;
  /** Top of the fin above the model's point, m */
  readonly height_m: number;
}

export function aircraftLayout(ac: Aircraft): AircraftLayout {
  const D = ac.bodyDiameter_m;
  const L = ac.bodyLength_m;
  const mainStation = DRESSING.gear.mainStation_L * L;
  const axisHeight = DRESSING.axisHeight_D * D;
  const stations: Frame = { origin: [mainStation, axisHeight, 0], along: [-1, 0, 0], up: [0, 1, 0], side: [0, 0, 1] };
  const tan = Math.tan(ac.leadingEdgeSweepDeg * DEG);
  const tipStation = ac.apexStation_m + (ac.span_m / 2) * tan + 0.5 * ac.tipChord_m;
  const finTop = axisHeight + (DRESSING.fin.root_D + DRESSING.fin.height_D) * D;
  const aft = Math.max(L * (1 + DRESSING.nozzle.length_L), ac.apexStation_m + (ac.span_m / 2) * tan + ac.tipChord_m);
  const fore = -DRESSING.probe.length_L * L;
  const centreStation = (fore + aft) / 2;
  const centre: V3 = [mainStation - centreStation, finTop / 2, 0];
  return {
    diameter_m: D,
    length_m: L,
    mainStation_m: mainStation,
    axisHeight_m: axisHeight,
    stations,
    noseTip: [mainStation, axisHeight, 0],
    nozzleExit: [mainStation - L * (1 + DRESSING.nozzle.length_L), axisHeight, 0],
    wingTipRight: [mainStation - tipStation, axisHeight, ac.span_m / 2],
    wingTipLeft: [mainStation - tipStation, axisHeight, -ac.span_m / 2],
    centre,
    radius_m: Math.hypot((aft - fore) / 2, ac.span_m / 2, finTop / 2),
    height_m: finTop,
  };
}

/** Radius of the tested body at a station, m (tangent-ogive nose, then a cylinder). */
export function bodyRadius(ac: Aircraft, station_m: number): number {
  const k = ac.bodyLength_m / ac.wing.body.lengthIn;
  const s = Math.min(Math.max(station_m, 0), ac.bodyLength_m) / k;
  return ogiveRadius(s, ac.wing.body.noseLengthIn, ac.wing.body.diameterIn / 2, NOSE_OGIVE_RADIUS_IN) * k;
}

/** The body the model computes: the tested body of revolution, from the nose tip to its flat base. */
export function bodyMesh(ac: Aircraft, layout = aircraftLayout(ac)): MeshData {
  const L = ac.bodyLength_m;
  const profile: [number, number][] = [];
  const nose = 44;
  for (let i = 0; i <= nose; i++) {
    // Closer together towards the tip, where the radius changes fastest.
    const s = ac.noseLength_m * (i / nose) ** 1.6;
    profile.push([s, bodyRadius(ac, s)]);
  }
  const tube = 14;
  for (let i = 1; i <= tube; i++) profile.push([ac.noseLength_m + ((L - ac.noseLength_m) * i) / tube, ac.bodyDiameter_m / 2]);
  const skin = revolve(profile, 72, layout.stations, { uOf: (a) => a / L });
  // The flat base. The nozzle (dressing) covers it.
  const ring: V3[] = [];
  for (let j = 0; j <= 72; j++) {
    const phi = (2 * Math.PI * j) / 72;
    ring.push([layout.stations.origin[0] - L, layout.stations.origin[1] - (ac.bodyDiameter_m / 2) * Math.cos(phi), (ac.bodyDiameter_m / 2) * Math.sin(phi)]);
  }
  const base = new MeshBuilder().fan([layout.stations.origin[0] - L, layout.stations.origin[1], 0], ring, [-1, 0, 0], () => [1, 0]).build();
  return merge([skin, base]);
}

/** The wing the model computes: the reference trapezoid carried to the centre line, both halves, at mid height. */
export function wingMesh(ac: Aircraft, layout = aircraftLayout(ac)): MeshData {
  const t: Trapezoid = { rootChord: ac.rootChord_m, tipChord: ac.tipChord_m, span: ac.span_m / 2, tanSweep: Math.tan(ac.leadingEdgeSweepDeg * DEG), thickness: ac.wing.planform.thicknessRatio };
  const origin: V3 = [layout.stations.origin[0] - ac.apexStation_m, layout.stations.origin[1], 0];
  const right = liftingPanel(t, { origin, along: [-1, 0, 0], up: [0, 1, 0], side: [0, 0, 1] }, { chordwise: 32, spanwise: 10, vRoot: 0.5, vTip: 1 });
  const left = liftingPanel(t, { origin, along: [-1, 0, 0], up: [0, 1, 0], side: [0, 0, -1] }, { chordwise: 32, spanwise: 10, vRoot: 0.5, vTip: 0 });
  return merge([right, left]);
}

function tube(frame: Frame, from: number, to: number, radius: number, segments = 14): MeshData {
  return revolve(
    [
      [from, radius],
      [to, radius],
    ],
    segments,
    frame,
  );
}

function disc(centre: V3, normal: V3, a: V3, b: V3, radius: number, segments = 20): MeshData {
  const ring: V3[] = [];
  for (let j = 0; j <= segments; j++) {
    const phi = (2 * Math.PI * j) / segments;
    ring.push([centre[0] + radius * (a[0] * Math.cos(phi) + b[0] * Math.sin(phi)), centre[1] + radius * (a[1] * Math.cos(phi) + b[1] * Math.sin(phi)), centre[2] + radius * (a[2] * Math.cos(phi) + b[2] * Math.sin(phi))]);
  }
  return new MeshBuilder().fan(centre, ring, normal).build();
}

/** A wheel about a lateral axis: a tyre and its hub, centred at the origin of `frame` (whose `along` is the axle). */
function wheel(frame: Frame, radius: number, width: number): { tyre: MeshData; hub: MeshData } {
  const w = width / 2;
  const hub = DRESSING.gear.hub * radius;
  const tyreProfile: [number, number][] = [
    [-w, hub],
    [-w, DRESSING.gear.shoulder * radius],
    [-0.8 * w, DRESSING.gear.crownEdge * radius],
    [-0.5 * w, radius],
    [0.5 * w, radius],
    [0.8 * w, DRESSING.gear.crownEdge * radius],
    [w, DRESSING.gear.shoulder * radius],
    [w, hub],
  ];
  const hubProfile: [number, number][] = [
    [-0.75 * w, 0.001],
    [-0.9 * w, 0.3 * hub],
    [-0.8 * w, hub],
    [0.8 * w, hub],
    [0.9 * w, 0.3 * hub],
    [0.75 * w, 0.001],
  ];
  return { tyre: revolve(tyreProfile, 28, frame), hub: revolve(hubProfile, 28, frame) };
}

/** Height and half width of the canopy along its length, each 0 to 1: a quick rise at the windscreen and a long taper behind. */
function canopyShape(xi: number): { h: number; w: number } {
  const rise = (x: number): number => Math.max(0, Math.sin((Math.PI / 2) * Math.min(1, Math.max(0, x))));
  const fall = (x: number): number => Math.max(0, Math.cos((Math.PI / 2) * Math.min(1, Math.max(0, x))));
  const peak = DRESSING.canopy.tallestAt;
  const h = xi <= peak ? rise(xi / peak) ** 0.85 : fall((xi - peak) / (1 - peak)) ** 1.3;
  const wide = DRESSING.canopy.widestAt;
  const w = xi <= wide ? rise(xi / wide) ** 0.6 : fall((xi - wide) / (1 - wide)) ** 0.8;
  return { h, w };
}

/** Every part of the dressed aircraft. */
export function aircraftParts(ac: Aircraft): Part[] {
  const layout = aircraftLayout(ac);
  const D = layout.diameter_m;
  const L = layout.length_m;
  const R = D / 2;
  const F = layout.stations;
  const at = (station: number, up: number, side: number): V3 => [F.origin[0] - station, F.origin[1] + up, side];
  const parts: Part[] = [];
  const dressing = (name: string, material: MaterialKey, mesh: MeshData, extra: Partial<Part> = {}): void => {
    parts.push({ name, kind: "dressing", material, mesh, ...extra });
  };

  parts.push({ name: "body", kind: "model", material: "skinBody", mesh: bodyMesh(ac, layout) });
  parts.push({ name: "wing", kind: "model", material: "skinWing", mesh: wingMesh(ac, layout) });

  // Nose probe.
  {
    const p = DRESSING.probe;
    dressing(
      "probe",
      "antiglare",
      revolve(
        [
          [-p.length_L * L, 0.0005],
          [-p.length_L * L + 0.004 * L, p.tipRadius_D * D],
          [0, p.baseRadius_D * D],
          [0.012 * L, p.baseRadius_D * D * 1.1],
        ],
        12,
        F,
      ),
    );
  }

  // Canopy: one skin, split between the glass and its frame; the dark floor under it; the seat and the pilot.
  {
    const c = DRESSING.canopy;
    const s0 = c.start_L * L;
    const len = (c.end_L - c.start_L) * L;
    const ni = 44;
    const nj = 26;
    const sections: V3[][] = [];
    const floor: Vertex[][] = [];
    for (let i = 0; i <= ni; i++) {
      const xi = i / ni;
      const s = s0 + xi * len;
      const rb = bodyRadius(ac, s);
      const shape = canopyShape(xi);
      const w = Math.min(c.halfWidth_D * D * shape.w, 0.98 * rb);
      const top = rb + c.height_D * D * shape.h;
      const base = Math.sqrt(Math.max(rb * rb - w * w, 0)) * 0.94;
      const row: V3[] = [];
      for (let j = 0; j <= nj; j++) {
        const t = (Math.PI * j) / nj;
        row.push(at(s, base + (top - base) * Math.max(0, Math.sin(t)) ** 0.9, w * Math.cos(t)));
      }
      sections.push(row);
      const fl: Vertex[] = [];
      for (let j = 0; j <= 8; j++) {
        const z = w * 0.97 * (1 - (2 * j) / 8);
        fl.push({ p: at(s, Math.sqrt(Math.max(rb * rb - z * z, 0)) + c.floorLift_D * D, z), n: [0, 1, 0], uv: [xi, j / 8] });
      }
      floor.push(fl);
    }
    const grid = loftVertices(sections, (i) => at(s0 + (i / ni) * len, 0, 0));
    const glass = new MeshBuilder();
    const frame = new MeshBuilder();
    const proud = c.frameProud_D * D;
    const lift = (v: Vertex): Vertex => ({ p: [v.p[0] + v.n[0] * proud, v.p[1] + v.n[1] * proud, v.p[2] + v.n[2] * proud], n: v.n, uv: v.uv });
    for (let i = 0; i < ni; i++) {
      for (let j = 0; j < nj; j++) {
        const xi = (i + 0.5) / ni;
        const arc = (j + 0.5) / nj;
        const framed = xi < 0.05 || xi >= c.fairingFrom || Math.abs(xi - c.windscreenEnd) < c.frameWidth / 2 || Math.abs(xi - c.bowAt) < c.frameWidth / 2 || arc < c.sill || arc > 1 - c.sill;
        const [a, b, cc, d] = [grid[i]![j]!, grid[i + 1]![j]!, grid[i]![j + 1]!, grid[i + 1]![j + 1]!];
        if (framed) frame.quad(lift(a), lift(cc), lift(b), lift(d));
        else glass.quad(a, cc, b, d);
      }
    }
    dressing("canopy-glass", "glass", glass.build());
    dressing("canopy-frame", "skin", frame.build());
    dressing("cockpit", "dark", new MeshBuilder().grid(floor).build());
    const seatStation = s0 + c.seat.at * len;
    dressing("seat", "dark", box(F, [seatStation, bodyRadius(ac, seatStation) + (c.seat.height_D / 2 - 0.01) * D, 0], [c.seat.length_D * D, c.seat.height_D * D, c.seat.width_D * D]));
    const pilotStation = s0 + c.pilot.at * len;
    const rbPilot = bodyRadius(ac, pilotStation);
    dressing("pilot-helmet", "helmet", sphere({ origin: at(pilotStation, rbPilot + c.pilot.helmetHeight_D * D, 0), along: [0, 1, 0], up: [1, 0, 0], side: [0, 0, 1] }, c.pilot.helmetRadius_D * D), { crew: true });
    dressing("pilot-shoulders", "dark", box(F, [pilotStation, rbPilot + (c.pilot.shouldersHeight_D / 2 - 0.02) * D, 0], [c.pilot.shouldersLength_D * D, c.pilot.shouldersHeight_D * D, c.pilot.shouldersWidth_D * D]), { crew: true });
  }

  // Side intakes: a duct that stands proud of the body behind the canopy and sinks back into it, with a half cone in its mouth.
  {
    const k = DRESSING.intake;
    const s0 = k.lip_L * L;
    const s1 = k.end_L * L;
    const ni = 30;
    const nj = 22;
    const shape = (xi: number): { a: number; b: number } => {
      const g = xi < 0.25 ? 1 : 0.5 * (1 + Math.cos((Math.PI * (xi - 0.25)) / 0.75));
      return { a: (k.endHalfWidth_D + (k.halfWidth_D - k.endHalfWidth_D) * g) * D, b: k.halfHeight_D * D * (0.75 + 0.25 * g) };
    };
    for (const side of [1, -1]) {
      const name = side > 0 ? "right" : "left";
      const zc = k.centre_D * D;
      const section = (station: number, a: number, b: number): V3[] => {
        const row: V3[] = [];
        for (let j = 0; j <= nj; j++) {
          const psi = -Math.PI / 2 + (Math.PI * j) / nj;
          row.push(at(station, b * Math.sin(psi), side * (zc + a * Math.cos(psi))));
        }
        return row;
      };
      const lip = shape(0);
      const sections: V3[][] = [section(s0 + k.mouthDepth_L * L, lip.a * k.mouthScale, lip.b * k.mouthScale)];
      for (let i = 0; i <= ni; i++) {
        const xi = i / ni;
        const sh = shape(xi);
        sections.push(section(s0 + xi * (s1 - s0), sh.a, sh.b));
      }
      const skin = new MeshBuilder().grid(loftVertices(sections, (i) => at(i === 0 ? s0 + k.mouthDepth_L * L : s0 + ((i - 1) / ni) * (s1 - s0), 0, side * zc * 0.5)));
      // Section 0 sits just inside the mouth, so the skin turns in at the lip instead of ending in a knife edge.
      dressing(`intake-${name}`, "skin", skin.build());
      const mouthRing = section(s0 + k.mouthDepth_L * L, lip.a * k.mouthScale, lip.b * k.mouthScale);
      dressing(`intake-${name}-mouth`, "soot", new MeshBuilder().fan(at(s0 + k.mouthDepth_L * L, 0, side * (zc + 0.3 * lip.a)), mouthRing, [1, 0, 0]).build());
      dressing(
        `intake-${name}-cone`,
        "skin",
        revolve(
          [
            [-k.coneAhead_L * L, 0.0005],
            [k.coneBehind_L * L, k.coneRadius_D * D],
          ],
          24,
          { origin: at(s0, 0, side * k.coneCentre_D * D), along: [-1, 0, 0], up: [0, 1, 0], side: [0, 0, 1] },
        ),
      );
    }
  }

  // Nozzle, at the end of the body.
  {
    const n = DRESSING.nozzle;
    const exit = L * (1 + n.length_L);
    dressing(
      "nozzle",
      "nozzle",
      revolve(
        [
          [L * (1 - n.overlap_L), R * n.sleeve],
          [L, R * n.sleeve],
          [L + 0.5 * n.length_L * L, R * n.waist],
          [exit, n.exitRadius_D * D],
        ],
        48,
        F,
      ),
    );
    // From the bottom of the pipe to the exit: `revolve` takes the sense of the profile for its normals, and the inside of a tube
    // has to run the way the station grows. Run the other way, this wall faced outwards and was not drawn from behind.
    const inner = revolve(
      [
        [exit - n.depth_L * L, n.insideRadius_D * D],
        [exit, n.exitRadius_D * D * n.lip],
      ],
      48,
      F,
      { outward: false },
    );
    const back = disc(at(exit - n.depth_L * L, 0, 0), [-1, 0, 0], [0, 1, 0], [0, 0, 1], n.insideRadius_D * D, 32);
    const rim = revolve(
      [
        [exit, n.exitRadius_D * D],
        [exit + 0.0005 * L, n.exitRadius_D * D * 0.985],
        [exit, n.exitRadius_D * D * n.lip],
      ],
      48,
      F,
    );
    dressing("nozzle-inside", "soot", merge([inner, back]));
    dressing("nozzle-rim", "nozzle", rim);
  }

  // Fin, with the horizontal stabilizer on it.
  {
    const f = DRESSING.fin;
    const height = f.height_D * D;
    const tanFin = Math.tan(f.sweepDeg * DEG);
    const fin: Trapezoid = { rootChord: f.rootChord_L * L, tipChord: f.tipChord_L * L, span: height, tanSweep: tanFin, thickness: f.thickness };
    // Thickness runs along Z: the first face is the right side of the fin, the second its left side. Each side has its own half of the texture.
    dressing(
      "fin",
      "skinFin",
      liftingPanel(fin, { origin: at(f.rootStart_L * L, f.root_D * D, 0), along: [-1, 0, 0], up: [0, 0, 1], side: [0, 1, 0] }, { chordwise: 24, spanwise: 10, uOfFace: (face) => (face > 0 ? [1, 0.5] : [0, 0.5]) }),
    );
    const st = DRESSING.stabilizer;
    const y = f.root_D * D + st.atFinHeight * height;
    const tail: Trapezoid = { rootChord: st.rootChord_L * L, tipChord: st.tipChord_L * L, span: st.semiSpan_D * D, tanSweep: Math.tan(st.sweepDeg * DEG), thickness: st.thickness };
    const origin = at(st.rootStart_L * L, y, 0);
    // The same sheets as the wing, short of its orange tips.
    dressing(
      "stabilizer",
      "skinWing",
      merge([
        liftingPanel(tail, { origin, along: [-1, 0, 0], up: [0, 1, 0], side: [0, 0, 1] }, { chordwise: 20, spanwise: 6, vRoot: 0.58, vTip: 0.94 }),
        liftingPanel(tail, { origin, along: [-1, 0, 0], up: [0, 1, 0], side: [0, 0, -1] }, { chordwise: 20, spanwise: 6, vRoot: 0.42, vTip: 0.06 }),
      ]),
    );
  }

  // Landing gear. Each leg is built about its hinge, hanging straight down.
  {
    const g = DRESSING.gear;
    const down: Frame = { origin: [0, 0, 0], along: [0, -1, 0], up: [1, 0, 0], side: [0, 0, 1] };
    // Main legs: hinged in the wing's plane, turning inwards.
    for (const side of [1, -1]) {
      const rw = g.mainWheelRadius_D * D;
      const hingeZ = (g.mainHalfTrack_D - g.mainWheelOffset_D) * D;
      const hinge: Hinge = { id: side > 0 ? "mainRight" : "mainLeft", origin: [0, layout.axisHeight_m, side * hingeZ], axis: [1, 0, 0], stowed: side * g.mainStowDeg * DEG };
      const leg = layout.axisHeight_m - rw;
      const axle: Frame = { origin: [0, -leg, side * g.mainWheelOffset_D * D], along: [0, 0, 1], up: [0, 1, 0], side: [1, 0, 0] };
      const w = wheel(axle, rw, g.mainWheelWidth_D * D);
      const name = side > 0 ? "right" : "left";
      dressing(`main-${name}-strut`, "strut", merge([tube(down, 0, 0.62 * leg, g.strutRadius_D * D), tube({ origin: [0, -leg, 0], along: [0, 0, side], up: [0, 1, 0], side: [1, 0, 0] }, -0.03 * D, g.mainWheelOffset_D * D, g.pistonRadius_D * D)]), { hinge });
      dressing(`main-${name}-piston`, "piston", tube(down, 0.6 * leg, leg + g.pistonRadius_D * D, g.pistonRadius_D * D), { hinge });
      dressing(`main-${name}-tyre`, "tyre", w.tyre, { hinge });
      dressing(`main-${name}-hub`, "strut", w.hub, { hinge });
    }
    // Nose leg: hinged inside the belly, turning aft.
    {
      const rn = g.noseWheelRadius_D * D;
      const hingeY = layout.axisHeight_m - g.noseHinge_D * D;
      const hinge: Hinge = { id: "nose", origin: [layout.mainStation_m - g.noseStation_L * L, hingeY, 0], axis: [0, 0, 1], stowed: -g.noseStowDeg * DEG };
      const leg = hingeY - rn;
      const axle: Frame = { origin: [0, -leg, 0], along: [0, 0, 1], up: [0, 1, 0], side: [1, 0, 0] };
      const w = wheel(axle, rn, g.noseWheelWidth_D * D);
      const forkGap = (g.noseWheelWidth_D / 2 + g.fork.gap_D) * D;
      const fork = merge([
        box({ origin: [0, 0, 0], along: [1, 0, 0], up: [0, 1, 0], side: [0, 0, 1] }, [0, -leg + 0.55 * rn, forkGap], [g.fork.depth_D * D, 1.1 * rn, g.fork.plate_D * D]),
        box({ origin: [0, 0, 0], along: [1, 0, 0], up: [0, 1, 0], side: [0, 0, 1] }, [0, -leg + 0.55 * rn, -forkGap], [g.fork.depth_D * D, 1.1 * rn, g.fork.plate_D * D]),
        box({ origin: [0, 0, 0], along: [1, 0, 0], up: [0, 1, 0], side: [0, 0, 1] }, [0, -leg + 1.1 * rn + 0.01 * D, 0], [g.fork.depth_D * D, g.fork.bridge_D * D, 2 * forkGap + g.fork.plate_D * D]),
        tube({ origin: [0, -leg, 0], along: [0, 0, 1], up: [0, 1, 0], side: [1, 0, 0] }, -forkGap, forkGap, g.fork.axleRadius_D * D, 10),
      ]);
      dressing("nose-strut", "strut", merge([tube(down, 0, 0.55 * (leg - 1.1 * rn), g.strutRadius_D * D), fork]), { hinge });
      dressing("nose-piston", "piston", tube(down, 0.5 * (leg - 1.1 * rn), leg - 1.1 * rn, g.pistonRadius_D * D), { hinge });
      dressing("nose-tyre", "tyre", w.tyre, { hinge });
      dressing("nose-hub", "strut", w.hub, { hinge });
    }
  }

  // Navigation lights at the wing tips: red on the left, green on the right.
  {
    const l = DRESSING.lights;
    const station = ac.apexStation_m + (ac.span_m / 2) * Math.tan(ac.leadingEdgeSweepDeg * DEG) + l.atChord * ac.tipChord_m;
    for (const side of [1, -1]) {
      dressing(side > 0 ? "light-green" : "light-red", side > 0 ? "lightGreen" : "lightRed", sphere({ origin: at(station, 0, (side * ac.span_m) / 2), along: [0, 0, side], up: [0, 1, 0], side: [1, 0, 0] }, l.radius_D * D, 10));
    }
  }

  return parts;
}

/** How far the gear is out, 0 (up) to 1 (down), from the height of the model. Drawing: the model has no gear. */
export function gearExtension(height_m: number): number {
  const { downBelow_m, upAbove_m } = DRESSING.gear;
  const k = Math.min(1, Math.max(0, (upAbove_m - height_m) / (upAbove_m - downBelow_m)));
  return k * k * (3 - 2 * k);
}
