/**
 * Brief 008, checks 4, 5 and 6, and the pure parts of the 3D view: the pose
 * adapter and the floating origin, the runways of the scene, the cameras and
 * every effect the model drives. No GPU here.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bielatWing } from "@jet-workshop/physics";
import { DT, initialState, makeAircraft, makePlaceholderEngine, step, type Aircraft, type FlightState } from "@jet-workshop/physics/flight";
import { loadDataset } from "@jet-workshop/validation";
import { defaultDesign, fuelLoad } from "../../src/flight/Hangar.tsx";
import { LANDING_RUNWAY_START_M, SCENARIO } from "../../src/flight/scenario.ts";
import { allWingTables } from "../../src/flight/tables.ts";
import { aircraftLayout } from "../../src/flight/view3d/aircraft/parts.ts";
import { CHASE, TOWER, chasePose, chaseStart, chaseStep, flightElevation, hangarPose, towerPose, towerPosition } from "../../src/flight/view3d/camera.ts";
import { CONTRAIL_BELOW_K, FOV, contrailStrength, dustStrength, forceArrow, fovFor, machConeAngle, machConeSurface, shakeAmplitude, shakeOffset } from "../../src/flight/view3d/effects.ts";
import { blend, directionAt, floatingOrigin, poseOf, toRender, velocityOf, wrap, type V3 } from "../../src/flight/view3d/pose.ts";
import { CRUISE, crossing } from "../../src/flight/view3d/scripts.ts";
import { sunDirection } from "../../src/flight/view3d/stage.ts";
import { machCone } from "../../src/flight/view3d/symbols.ts";
import { flightFrame, hangarFrame, viewStart, viewStep, type ViewState } from "../../src/flight/view3d/view.ts";
import { BETA_MIE_EXTINCTION, BETA_RAYLEIGH, KOSCHMIEDER, VISIBILITY_M, scatter, reach, skyIrradiance, skyRadiance, sunTransmittance, transmittance } from "../../src/flight/view3d/world/atmosphere.ts";
import { APRON, RUNWAY_WIDTH_M, TAXIWAYS, VALLEY_HALF_WIDTH_M, nearestRunway, runwayBoxes } from "../../src/flight/view3d/world/layout.ts";

const DEG = Math.PI / 180;
const tables = allWingTables(loadDataset(readFileSync(new URL("../../../../packages/validation/data/bielat-l52b08.csv", import.meta.url), "utf8")));
const make = (d = defaultDesign): Aircraft => makeAircraft({ wing: bielatWing(d.wing), aero: tables[d.wing], wingArea_m2: d.area_m2, engine: makePlaceholderEngine({ staticThrust_N: d.thrust_N }) });
const len = (v: V3): number => Math.hypot(v[0], v[1], v[2]);

describe("check 4: the pose adapter", () => {
  it("takes x to the route's axis, h to the height and theta to a pitch with the nose up", () => {
    const p = poseOf({ x: 1234.5, h: 678.9, theta: 10 * DEG });
    expect(p.position).toEqual([1234.5, 678.9, 0]);
    // Nose up is nose up: the body axis rises ahead, and the canopy leans back.
    expect(p.forward[0]).toBeCloseTo(Math.cos(10 * DEG), 15);
    expect(p.forward[1]).toBeCloseTo(Math.sin(10 * DEG), 15);
    expect(p.forward[1]).toBeGreaterThan(0);
    expect(p.up[0]).toBeLessThan(0);
    expect(p.up[1]).toBeGreaterThan(0);
    expect(p.right).toEqual([0, 0, 1]);
    // The quaternion is the same turn: about +Z, by +theta.
    const [qx, qy, qz, qw] = p.quaternion;
    expect([qx, qy]).toEqual([0, 0]);
    expect(2 * Math.atan2(qz, qw)).toBeCloseTo(10 * DEG, 15);
    // Turning the body axis (1, 0, 0) by it gives `forward`.
    expect(1 - 2 * qz * qz).toBeCloseTo(p.forward[0], 15);
    expect(2 * qz * qw).toBeCloseTo(p.forward[1], 15);
    expect(poseOf({ x: 0, h: 0, theta: -5 * DEG }).forward[1]).toBeLessThan(0);
  });

  it("draws the aircraft at the origin of the frame, less than 2 km from it, for any x from 0 to 80 km", () => {
    let farthest = 0;
    for (let x = 0; x <= 80000; x += 137.31) {
      for (const h of [0, 3.2, 950, 12000, 15000]) {
        const world = poseOf({ x, h, theta: 0.1 }).position;
        const origin = floatingOrigin(world);
        const drawn = toRender(world, origin);
        farthest = Math.max(farthest, len(drawn));
        // Shifting back gives the world position again, exactly.
        expect([drawn[0] + origin[0], drawn[1] + origin[1], drawn[2] + origin[2]]).toEqual([...world]);
      }
    }
    console.log(`check 4: farthest the aircraft is drawn from the origin of the frame, for x from 0 to 80 km: ${farthest} m`);
    expect(farthest).toBeLessThan(2000);
  });

  it("keeps what is near the aircraft small in the frame, 60 km out, to the precision of 32-bit numbers", () => {
    const origin = floatingOrigin([60000.123456789, 2.5, 0]);
    const wheel = toRender([60000.123456789 + 3.2, 0, 1.39], origin);
    // A 32-bit number holds this to a fraction of a micrometre; the world coordinate itself only to millimetres.
    expect(Math.abs(Math.fround(wheel[0]) - wheel[0])).toBeLessThan(1e-6);
    expect(Math.abs(Math.fround(60003.323456789) - 60003.323456789)).toBeGreaterThan(1e-4);
  });

  it("blends two states in a straight line and no further", () => {
    const a = { x: 10, h: 2, theta: 0.1 };
    const b = { x: 12, h: 3, theta: 0.3 };
    expect(blend(a, b, 0)).toEqual(a);
    expect(blend(a, b, 1)).toEqual(b);
    expect(blend(a, b, 0.5)).toEqual({ x: 11, h: 2.5, theta: 0.2 });
    expect(blend(a, b, 1.7)).toEqual(b);
    expect(velocityOf({ vx: 200, vz: -3 })).toEqual([200, -3, 0]);
    expect(directionAt(0)).toEqual([1, 0, 0]);
    expect(wrap(-1, 64)).toBe(63);
    expect(wrap(130, 64)).toBe(2);
  });
});

describe("check 5: the runways of the scene", () => {
  const boxes = runwayBoxes(SCENARIO);
  it("start and end where SCENARIO says", () => {
    expect(boxes.length).toBe(SCENARIO.runways.length);
    SCENARIO.runways.forEach((r, i) => {
      expect(boxes[i]!.start_m).toBe(r.start_m);
      expect(boxes[i]!.end_m).toBe(r.start_m + r.length_m);
      expect(boxes[i]!.length_m).toBe(r.length_m);
      expect(boxes[i]!.halfWidth_m).toBe(RUNWAY_WIDTH_M / 2);
    });
    console.log(`check 5: runways of the scene ${JSON.stringify(boxes.map((b) => [b.start_m, b.end_m]))}; SCENARIO ${JSON.stringify(SCENARIO.runways.map((r) => [r.start_m, r.start_m + r.length_m]))}`);
    expect(boxes[1]!.start_m).toBe(LANDING_RUNWAY_START_M);
  });

  it("gives the nearest runway to the tower camera", () => {
    expect(nearestRunway(boxes, 1500)).toBe(boxes[0]);
    expect(nearestRunway(boxes, 20000)).toBe(boxes[0]);
    expect(nearestRunway(boxes, 45000)).toBe(boxes[1]);
    expect(nearestRunway(boxes, 61000)).toBe(boxes[1]);
  });

  it("keeps the apron and its taxiways off the runway and on the valley floor", () => {
    for (const b of [APRON, ...TAXIWAYS]) {
      expect(Math.max(...b.z)).toBeLessThanOrEqual(-RUNWAY_WIDTH_M / 2);
      expect(Math.min(...b.z)).toBeGreaterThan(-VALLEY_HALF_WIDTH_M);
    }
  });
});

describe("check 6: the effects the model drives", () => {
  it("Mach cone: asin(1 / M) above Mach 1, nothing at or below it", () => {
    for (const m of [1.0001, 1.05, 1.18, 1.2885, 2, 3]) expect(machConeAngle(m)).toBe(Math.asin(1 / m));
    expect(machConeAngle(1)).toBeNull();
    expect(machConeAngle(0.96)).toBeNull();
    // It closes as the aircraft speeds up.
    expect(machConeAngle(1.3)!).toBeLessThan(machConeAngle(1.1)!);
    console.log(`check 6: Mach cone half-angle at M 1.05, 1.18 and 1.2885: ${[1.05, 1.18, 1.2885].map((m) => ((machConeAngle(m)! * 180) / Math.PI).toFixed(3)).join(", ")} deg`);
  });

  // Brief 009, piece 5: the cone is a surface, no longer a ring and twelve lines. What is checked is the surface that is drawn.
  it("Mach cone: every point of the surface lies at asin(1 / M) about the direction of flight, behind the apex", () => {
    const apex: V3 = [100, 50, 0];
    const dir = directionAt(0.2);
    for (const m of [1.02, 1.05, 1.3, 1.4, 2]) {
      const mu = machConeAngle(m)!;
      const { positions, normals, along } = machConeSurface(apex, dir, mu, 30);
      let widest = 0;
      for (let i = 0; i < positions.length; i += 3) {
        const v: V3 = [positions[i]! - apex[0], positions[i + 1]! - apex[1], positions[i + 2]! - apex[2]];
        const l = len(v);
        if (along[(2 * i) / 3]! === 0) {
          expect(l).toBeLessThan(1e-4);
          continue;
        }
        const back = -(v[0] * dir[0] + v[1] * dir[1] + v[2] * dir[2]);
        expect(back).toBeGreaterThan(0);
        expect(Math.acos(Math.min(1, back / l))).toBeCloseTo(mu, 3);
        // The normal is across the sheet.
        const across = (v[0] * normals[i]! + v[1] * normals[i + 1]! + v[2] * normals[i + 2]!) / l;
        expect(Math.abs(across)).toBeLessThan(1e-4);
        widest = Math.max(widest, l);
      }
      expect(widest).toBeCloseTo(30 / Math.cos(mu), 2);
    }
  });

  it("Mach cone: in the forces layer only, above Mach 1 only, from the nose, with the computed angle", () => {
    const ac = make();
    const layout = aircraftLayout(ac);
    const at = { x: 5000, h: 3000, theta: 0.1 };
    expect(machCone({ mach: 1.2, gamma: 0.05 }, ac, at, layout.axisHeight_m, false)).toBeNull();
    expect(machCone({ mach: 1, gamma: 0 }, ac, at, layout.axisHeight_m, true)).toBeNull();
    expect(machCone({ mach: 0.98, gamma: 0 }, ac, at, layout.axisHeight_m, true)).toBeNull();
    for (const mach of [1.001, 1.05, 1.3, 2.2]) {
      const c = machCone({ mach, gamma: 0.05 }, ac, at, layout.axisHeight_m, true)!;
      expect(c.halfAngle).toBe(Math.asin(1 / mach));
      expect(c.direction).toEqual(directionAt(0.05));
      expect(c.length_m).toBeGreaterThan(0);
      // The apex is the tip of the body's nose.
      const p = poseOf(at);
      const nose: V3 = [0, 1].map((k) => p.position[k]! + p.forward[k]! * layout.noseTip[0] + p.up[k]! * layout.noseTip[1]).concat(0) as unknown as V3;
      expect(len([c.apex[0] - nose[0], c.apex[1] - nose[1], c.apex[2] - nose[2]])).toBeLessThan(1e-9);
    }
  });

  it("field of view: opens with speed, between its two ends", () => {
    expect(fovFor(0)).toBe(FOV.atRest);
    expect(fovFor(FOV.to_m_s + 100)).toBe(FOV.atSpeed);
    let last = fovFor(0);
    for (let v = 0; v <= 700; v += 10) {
      expect(fovFor(v)).toBeGreaterThanOrEqual(last);
      last = fovFor(v);
    }
  });

  it("contrail: only in air colder than the threshold, and only with the engine giving thrust", () => {
    expect(contrailStrength(CONTRAIL_BELOW_K + 0.1, 20000)).toBe(0);
    expect(contrailStrength(288.15, 20000)).toBe(0);
    expect(contrailStrength(CONTRAIL_BELOW_K - 10, 20000)).toBe(1);
    expect(contrailStrength(CONTRAIL_BELOW_K - 10, 0)).toBe(0);
    expect(contrailStrength(CONTRAIL_BELOW_K - 2, 20000)).toBeCloseTo(0.5, 12);
  });

  it("dust: on the ground roll only, more with speed and with thrust", () => {
    expect(dustStrength(false, 80, 15000, 50000)).toBe(0);
    expect(dustStrength(true, 0, 0, 50000)).toBe(0);
    expect(dustStrength(true, 40, 15000, 50000)).toBeGreaterThan(dustStrength(true, 10, 15000, 50000));
    expect(dustStrength(true, 20, 15000, 50000)).toBeGreaterThan(dustStrength(true, 20, 0, 50000));
    for (const v of [0, 5, 30, 90]) {
      const d = dustStrength(true, v, 60000, 50000);
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeLessThanOrEqual(1);
    }
  });

  it("camera shake: the runway, the stall warning and hard pulls; still otherwise, and the same at the same time", () => {
    expect(shakeAmplitude({ onGround: false, groundSpeed_m_s: 200, nearStall: false, loadFactor: 1 })).toBe(0);
    expect(shakeAmplitude({ onGround: true, groundSpeed_m_s: 0, nearStall: false, loadFactor: 0 })).toBe(0);
    expect(shakeAmplitude({ onGround: true, groundSpeed_m_s: 60, nearStall: false, loadFactor: 0 })).toBeGreaterThan(0);
    expect(shakeAmplitude({ onGround: false, groundSpeed_m_s: 80, nearStall: true, loadFactor: 1 })).toBeGreaterThan(shakeAmplitude({ onGround: false, groundSpeed_m_s: 80, nearStall: false, loadFactor: 6 }));
    expect(shakeOffset(0, 12.3)).toEqual([0, 0, 0]);
    expect(shakeOffset(0.05, 12.3)).toEqual(shakeOffset(0.05, 12.3));
    for (let t = 0; t < 5; t += 0.013) expect(len(shakeOffset(0.05, t))).toBeLessThanOrEqual(0.05 * Math.SQRT2 + 1e-12);
    // The shake moves the camera across its view and up and down, never along the route: it cannot fake speed.
    expect(shakeOffset(0.05, 1.234)[0]).toBe(0);
  });

  it("force arrows: as long as the force over the weight, in the model's own directions", () => {
    expect(forceArrow([0, 50000], 50000, 5)).toEqual([0, 5, 0]);
    expect(forceArrow([-10000, 0], 50000, 5)).toEqual([-1, 0, 0]);
  });
});

describe("the cameras", () => {
  const ac = make();
  const layout = aircraftLayout(ac);
  const subject = { position: [5000, 300, 0] as V3, length_m: layout.length_m, axisHeight_m: layout.axisHeight_m };

  it("chase: behind and above the aircraft, about two and a half lengths back, looking past it", () => {
    const pose = chasePose(chaseStart, subject);
    expect(pose.position[0]).toBeCloseTo(subject.position[0] - CHASE.distance_L * layout.length_m, 9);
    expect(pose.position[1]).toBeGreaterThan(subject.position[1] + layout.axisHeight_m);
    expect(pose.position[2]).toBe(0);
    expect(pose.target[0]).toBeGreaterThan(subject.position[0]);
  });

  it("chase: follows the direction of flight with a lag, and never faster than that", () => {
    let rig = chaseStart;
    const target = 20 * DEG;
    const steps = Math.round(CHASE.lag_s / DT);
    for (let i = 0; i < steps; i++) rig = chaseStep(rig, target, DT);
    // After one lag time it has closed 1 - 1/e of the gap.
    expect(rig.elevation / target).toBeCloseTo(1 - Math.exp(-1), 2);
    for (let i = 0; i < 20 * steps; i++) rig = chaseStep(rig, target, DT);
    expect(rig.elevation).toBeCloseTo(target, 6);
    expect(rig.elevation).toBeLessThanOrEqual(target);
    expect(flightElevation(100, 10, true)).toBe(0);
    expect(flightElevation(100, 10, false)).toBeCloseTo(Math.atan2(10, 100), 15);
    expect(flightElevation(2, 1, false)).toBe(0);
  });

  it("chase: never below its floor above the ground, on the runway, in a dive or when looking around", () => {
    for (const elevation of [0, -30 * DEG, -80 * DEG, 40 * DEG]) {
      for (const h of [0, 1, 5, 40]) {
        for (const look of [
          { yaw: 0, pitch: 0 },
          { yaw: 2, pitch: -1 },
          { yaw: -3, pitch: 1.2 },
        ]) {
          const pose = chasePose({ elevation }, { ...subject, position: [100, h, 0] }, look);
          expect(pose.position[1]).toBeGreaterThanOrEqual(CHASE.floor_m);
          // Never inside the aircraft either: at least a length away from it.
          expect(Math.hypot(pose.position[0] - 100, pose.position[1] - h - layout.axisHeight_m, pose.position[2])).toBeGreaterThan(layout.length_m);
        }
      }
    }
  });

  // Brief 009, piece 4: the tower camera now stands in the cab of the control tower, and its lens no longer keeps the aircraft the same
  // size if that loses the horizon. Its rule is tested in site3d.test.ts; what does not change is here.
  it("tower: stands still by the nearest runway and looks towards the aircraft", () => {
    const [first, second] = runwayBoxes(SCENARIO);
    const near = towerPose(first!, { ...subject, position: [1200, 5, 0] });
    const far = towerPose(first!, { ...subject, position: [2800, 300, 0] });
    expect(near.position).toEqual(towerPosition(first!));
    expect(near.position).toEqual(far.position);
    expect(near.fovDeg).toBeLessThanOrEqual(TOWER.maxFovDeg);
    expect(far.target[0]).toBeGreaterThan(near.target[0]);
    expect(towerPose(second!, subject).position[0]).toBeGreaterThan(LANDING_RUNWAY_START_M);
  });

  it("hangar: the camera stays put while the aircraft turns, and looks at its middle", () => {
    const a = hangarFrame(layout, 0, 9, false);
    const b = hangarFrame(layout, 180, 9, false);
    expect(a.aircraft.position).toEqual(b.aircraft.position);
    expect(a.gear).toBe(1);
    expect(a.crew).toBe(false);
    expect(hangarPose([0, 1.5, 0], layout.radius_m, -40).position[1]).toBeGreaterThan(0);
    // On the apron.
    expect(a.aircraft.position[0]).toBeGreaterThan(APRON.x[0]);
    expect(a.aircraft.position[0]).toBeLessThan(APRON.x[1]);
    expect(a.aircraft.position[2]).toBeGreaterThan(APRON.z[0]);
    expect(a.aircraft.position[2]).toBeLessThan(APRON.z[1]);
  });
});

describe("the view follows the flight and nothing else", () => {
  function fly(script: ReturnType<typeof crossing>, seconds: number): { state: FlightState; view: ViewState; ac: Aircraft } {
    const ac = make(script.design);
    let state = initialState(ac, fuelLoad(script.design, ac), SCENARIO);
    let view = viewStart;
    for (let i = 0; i < seconds / DT && !state.outcome; i++) {
      state = step(state, script.controls(i, state, ac), ac, DT);
      view = viewStep(view, state, ac, DT);
    }
    return { state, view, ac };
  }

  it("gives the same view for the same flight, and draws the aircraft exactly where the model says", () => {
    const a = fly(crossing(LANDING_RUNWAY_START_M), 40);
    const b = fly(crossing(LANDING_RUNWAY_START_M), 40);
    expect(a.view).toEqual(b.view);
    const frame = flightFrame(a.state, chasePose(a.view.rig, { position: [a.state.x, a.state.h, 0], length_m: 10, axisHeight_m: 1.4 }), false, a.view, a.state.t);
    expect(frame.aircraft.position).toEqual([a.state.x, a.state.h, 0]);
    expect(frame.aircraft.quaternion).toEqual(poseOf(a.state).quaternion);
  });

  it("raises dust on the ground roll and none in the air", () => {
    const rolling = fly(crossing(LANDING_RUNWAY_START_M), 15);
    expect(rolling.state.phase).toBe("ground");
    expect(rolling.view.dust.length).toBeGreaterThan(10);
    for (const p of rolling.view.dust) {
      expect(p.position[1]).toBe(0);
      expect(p.position[0]).toBeLessThan(rolling.state.x);
    }
    const climbing = fly(crossing(LANDING_RUNWAY_START_M), 60);
    expect(climbing.state.phase).toBe("air");
    expect(climbing.view.dust.length).toBe(0);
    expect(climbing.view.contrail.length).toBe(0);
  });

  it("leaves a contrail in the cold air at 10 km, behind the aircraft", () => {
    const { state, view } = fly(CRUISE, 200);
    expect(state.h).toBeGreaterThan(9900);
    expect(view.contrail.length).toBeGreaterThan(100);
    const lastPoint = view.contrail[view.contrail.length - 1]!;
    expect(lastPoint.strength).toBe(1);
    expect(lastPoint.position[0]).toBeLessThan(state.x);
    expect(state.x - lastPoint.position[0]).toBeLessThan(120);
  });
});

describe("the atmosphere of the scene", () => {
  const sun = sunDirection();
  it("gives the visibility the brief asks for at the ground", () => {
    const extinction = BETA_RAYLEIGH[1] + BETA_MIE_EXTINCTION;
    expect(KOSCHMIEDER / extinction).toBeCloseTo(VISIBILITY_M, 6);
    // Contrast left after that distance, level, at the ground, in green: 2 percent.
    expect(transmittance(0, 0, VISIBILITY_M)[1]).toBeCloseTo(Math.exp(-KOSCHMIEDER), 9);
  });

  it("lets more sunlight through higher up, and reddens it lower down", () => {
    const low = sunTransmittance(0, 30 * DEG);
    const high = sunTransmittance(12000, 30 * DEG);
    for (let i = 0; i < 3; i++) {
      expect(low[i]!).toBeGreaterThan(0);
      expect(high[i]!).toBeLessThanOrEqual(1);
      expect(high[i]!).toBeGreaterThan(low[i]!);
    }
    expect(low[0]).toBeGreaterThan(low[2]);
  });

  it("makes a sky that is blue overhead, brighter towards the horizon and darker from 12 km", () => {
    const up = skyRadiance(2, [0, 1, 0], sun);
    const low = skyRadiance(2, [Math.cos(3 * DEG), Math.sin(3 * DEG), 0], sun);
    const upHigh = skyRadiance(12000, [0, 1, 0], sun);
    expect(up[2]).toBeGreaterThan(1.5 * up[0]);
    expect(low[1]).toBeGreaterThan(up[1]);
    expect(upHigh[2]).toBeLessThan(0.5 * up[2]);
    const light = skyIrradiance(0, sun);
    for (const c of light) expect(c).toBeGreaterThan(0);
  });

  it("integrates the same light with few steps as with many, to a few percent", () => {
    for (const [h, view, length] of [
      [2, [Math.cos(0.02), -Math.sin(0.02), 0] as V3, 90],
      [10000, [Math.cos(0.08), -Math.sin(0.08), 0] as V3, 120000],
      [10000, [0.6, -0.8, 0] as V3, 12500],
      [300, [Math.cos(0.01), Math.sin(0.01), 0] as V3, reach(300, Math.sin(0.01))],
    ] as const) {
      const coarse = scatter(h, view, sun, length, 10);
      const fine = scatter(h, view, sun, length, 400);
      for (let i = 0; i < 3; i++) {
        expect(coarse.through[i]!).toBeCloseTo(fine.through[i]!, 12);
        expect(Math.abs(coarse.light[i]! - fine.light[i]!) / fine.light[i]!).toBeLessThan(0.08);
      }
    }
  });
});
