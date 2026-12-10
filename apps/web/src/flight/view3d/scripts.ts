/**
 * Scripted flights: a design and a rule for the controls at each step of the
 * model. They fly the real model, step by step, exactly as a player would;
 * nothing here changes the physics. The capture script and the photo mode
 * use them, so the same inputs always give the same picture.
 *
 * The autopilot is a pilot, not a model: it reads the state the page reads
 * (`observe`) and moves the stick and the throttle within their limits.
 */

import { DT, G0, PITCH_RATE_LIMIT, estimatedTakeoffSpeed, observe, stallSpeed, type Aircraft, type Controls, type FlightState } from "@jet-workshop/physics/flight";
import { defaultDesign, type Design } from "../Hangar.tsx";

export interface FlightScript {
  readonly id: string;
  readonly design: Design;
  /** Controls for step number `step` (time `step * DT` at its start), given the state at its start. */
  controls(step: number, state: FlightState, aircraft: Aircraft): Controls;
}

const DEG = Math.PI / 180;
const during = (t: number, a: number, b: number): boolean => t + 1e-9 >= a && t + 1e-9 < b;
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

/**
 * The scripted flight of gate 1 of brief 006 (apps/web/test/flight/gate1-flight.test.ts,
 * `gate1Script`): the 47 deg wing at 25 m^2, 1000 kg of fuel, 60 kN; full
 * throttle, stick fully back for the first 0.4 s (8 deg of attitude on the
 * runway), then released.
 */
export const GATE1: FlightScript = {
  id: "gate1",
  design: { wing: "47", area_m2: 25, fuel_kg: 1000, thrust_N: 60000 },
  controls: (step) => ({ throttle: 1, pitch: during(step * DT, 0, 0.4) ? 1 : 0, afterburner: false }),
};

export interface Route {
  /** Height to climb to and hold, m */
  readonly cruiseHeight_m: number;
  /** Speed held in the climb and the cruise, m/s */
  readonly cruiseSpeed_m_s: number;
  /** Where the glide path meets the ground, m along the route; null flies on without landing */
  readonly aim_m: number | null;
  /** Slope of the glide path, rad */
  readonly glideSlope: number;
  /** Approach speed as a multiple of the stall speed */
  readonly approachFactor: number;
  /** Attitude held to lift off, rad */
  readonly rotation: number;
  /** Height at which the descent is rounded out, m */
  readonly flare_m: number;
}

/** Distance before the start of the descent over which the autopilot slows from the cruise speed to the approach, m. */
const SLOW_DOWN_OVER_M = 14000;

/** The stick that takes the attitude to a target as fast as the model's pitch-rate limit allows, without overshooting it. */
function stickTo(theta: number, target: number): number {
  return clamp((target - theta) / (PITCH_RATE_LIMIT * 0.15), -1, 1);
}

/**
 * A pilot for a whole flight along the route: take off, climb at a speed,
 * hold a height, come down a glide path and round out over the runway.
 */
export function autopilot(route: Route): FlightScript["controls"] {
  return (_step, s, ac) => {
    const o = observe(s, ac);
    const mass = o.mass_kg;
    if (s.phase === "ground") {
      const rotateAt = estimatedTakeoffSpeed(ac, mass);
      return { throttle: 1, pitch: s.vx >= rotateAt ? stickTo(s.theta, route.rotation) : 0, afterburner: false };
    }
    const V = Math.max(o.speed_m_s, 1);
    const glide = route.aim_m === null ? Number.POSITIVE_INFINITY : Math.max(0, route.aim_m - s.x) * Math.tan(route.glideSlope);
    const onGlide = glide < route.cruiseHeight_m && glide < s.h + 60;
    const approachSpeed = route.approachFactor * stallSpeed(ac, mass, 0);
    // The path angle wanted.
    let gammaCmd: number;
    let speedTarget: number;
    // The aircraft is clean and slippery: at idle it barely slows down on the glide path. So it slows down in level
    // flight, before the descent, and comes down the path close to its approach speed.
    const descentStart = route.aim_m === null ? Number.POSITIVE_INFINITY : route.aim_m - route.cruiseHeight_m / Math.tan(route.glideSlope);
    const slowDown = clamp((descentStart - s.x) / SLOW_DOWN_OVER_M, 0, 1);
    if (!onGlide) {
      speedTarget = 1.15 * approachSpeed + slowDown * Math.max(0, route.cruiseSpeed_m_s - 1.15 * approachSpeed);
      // Climb at the speed (pitch for speed, full throttle), and level off at the height. The path angle that holds the
      // speed is the one where the thrust left over after the drag carries the weight uphill; faster than the target, climb
      // more steeply; slower, less, but never back towards the ground unless the wing is close to its stall.
      const sustain = Math.asin(clamp((o.thrust_N * Math.cos(o.alpha) - o.drag_N) / o.weight_N, -0.3, 0.6));
      const floor = V > 1.15 * stallSpeed(ac, mass, s.h) ? 1.5 * DEG : -2 * DEG;
      const forSpeed = clamp(sustain + 0.004 * (V - speedTarget), floor, 30 * DEG);
      const forHeight = clamp((0.2 * (route.cruiseHeight_m - s.h)) / V, -6 * DEG, 30 * DEG);
      gammaCmd = Math.min(forSpeed, forHeight);
    } else {
      // Slow down to the approach speed along the last kilometres, and follow the path down.
      const toGo = Math.max(0, (route.aim_m ?? 0) - s.x);
      speedTarget = approachSpeed * (1 + 0.15 * clamp((toGo - 4000) / 10000, 0, 1));
      let sink = -V * Math.sin(route.glideSlope) + 0.3 * (glide - s.h);
      // Rounding out: the sink falls with the height, to a gentle touchdown.
      if (s.h < route.flare_m) sink = Math.max(sink, -(0.6 + ((-sink - 0.6) * s.h) / route.flare_m));
      gammaCmd = Math.asin(clamp(sink / V, -0.14, 0.05));
    }
    // The lift that turns the path towards that angle, and the attitude that gives it.
    const turn = (gammaCmd - o.gamma) / 1.2;
    const q = 0.5 * o.air.density_kg_m3 * V * V;
    const cl = clamp((mass * (G0 * Math.cos(o.gamma) + V * turn)) / (q * ac.wingArea_m2), -0.3, 0.8 * o.lift.clMax);
    let theta = o.gamma + o.lift.alpha0 + cl / o.lift.slope;
    if (onGlide && s.h < route.flare_m) theta = Math.max(theta, 1.5 * DEG);
    // Throttle: what holds the speed on this path, plus a correction.
    let throttle = 1;
    if (onGlide || Math.abs(route.cruiseHeight_m - s.h) < 150) {
      const full = ac.engine.step(s.engine, { throttle: 1, afterburner: false }, { ambient: { pressure_Pa: o.air.pressure_Pa, temperature_K: o.air.temperature_K }, mach: o.mach }, DT).output.thrust_N;
      const needed = o.drag_N + o.weight_N * Math.sin(gammaCmd);
      throttle = clamp(needed / Math.max(full, 1) + 0.03 * (speedTarget - V), 0, 1);
      if (onGlide && s.h < 0.4 * route.flare_m) throttle = 0;
    }
    return { throttle, pitch: stickTo(s.theta, theta), afterburner: false };
  };
}

/** Where the scripted landing aims: this far beyond the threshold of the landing runway, m. */
export const AIM_BEYOND_THRESHOLD_M = 400;

/**
 * The first flight a player makes, flown whole: the hangar's starting
 * aircraft takes off, climbs to 1500 m, crosses to the second runway and
 * lands on it.
 */
export function crossing(landingThreshold_m: number): FlightScript {
  return {
    id: "crossing",
    design: defaultDesign,
    controls: autopilot({ cruiseHeight_m: 1500, cruiseSpeed_m_s: 140, aim_m: landingThreshold_m + AIM_BEYOND_THRESHOLD_M, glideSlope: 3 * DEG, approachFactor: 1.25, rotation: 10 * DEG, flare_m: 14 }),
  };
}

/** The gate-1 aircraft climbed to 10 km and held there, to look at the cruise. */
export const CRUISE: FlightScript = {
  id: "cruise",
  design: GATE1.design,
  controls: autopilot({ cruiseHeight_m: 10000, cruiseSpeed_m_s: 240, aim_m: null, glideSlope: 3 * DEG, approachFactor: 1.25, rotation: 9 * DEG, flare_m: 14 }),
};

/** A flight that ends badly, to look at a failure: take-off, a climb, then the stick held forward into the ground beyond the runway. */
export const DIVE: FlightScript = {
  id: "dive",
  design: defaultDesign,
  controls: (step, s, ac) => {
    const t = step * DT;
    if (t < 46) return autopilot({ cruiseHeight_m: 260, cruiseSpeed_m_s: 110, aim_m: null, glideSlope: 3 * DEG, approachFactor: 1.25, rotation: 10 * DEG, flare_m: 14 })(step, s, ac);
    return { throttle: 0.6, pitch: stickTo(s.theta, -9 * DEG), afterburner: false };
  },
};

/** A hard landing: the gate-1 aircraft takes off, climbs to a couple of wing spans and is let down on the same runway, nose barely up, without rounding out. */
export const DROP: FlightScript = {
  id: "drop",
  design: GATE1.design,
  controls: (_step, s, ac) => {
    if (s.phase === "ground") return { throttle: 1, pitch: s.vx >= estimatedTakeoffSpeed(ac, observe(s, ac).mass_kg) ? stickTo(s.theta, 9 * DEG) : 0, afterburner: false };
    if (s.records.maxHeight_m < 24) return { throttle: 1, pitch: stickTo(s.theta, 11 * DEG), afterburner: false };
    return { throttle: 0, pitch: stickTo(s.theta, 1.2 * DEG), afterburner: false };
  },
};

/** A wing failure: the gate-1 script flies to just above Mach 1, and then the stick comes all the way back. */
export const SNAP: FlightScript = {
  id: "snap",
  design: GATE1.design,
  controls: (step, s, ac) => (step * DT < 58 ? GATE1.controls(step, s, ac) : { throttle: 1, pitch: 1, afterburner: false }),
};

/** The scripted flights by name, for a landing runway whose threshold is at a distance along the route. */
export function scripts(landingThreshold_m: number): Record<string, FlightScript> {
  const c = crossing(landingThreshold_m);
  return { [GATE1.id]: GATE1, [c.id]: c, [CRUISE.id]: CRUISE, [DIVE.id]: DIVE, [DROP.id]: DROP, [SNAP.id]: SNAP };
}
