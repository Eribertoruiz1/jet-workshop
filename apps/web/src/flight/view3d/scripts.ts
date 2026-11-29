/**
 * Scripted flights: a design and a rule for the controls at each step of the
 * model. They fly the real model, step by step, exactly as a player would;
 * nothing here changes the physics. The capture script and the photo mode
 * use them, so the same inputs always give the same picture.
 */

import { DT, type Aircraft, type Controls, type FlightState } from "@jet-workshop/physics/flight";
import type { Design } from "../Hangar.tsx";

export interface FlightScript {
  readonly id: string;
  readonly design: Design;
  /** Controls for step number `step` (time `step * DT` at its start), given the state at its start. */
  controls(step: number, state: FlightState, aircraft: Aircraft): Controls;
}

const during = (t: number, a: number, b: number): boolean => t + 1e-9 >= a && t + 1e-9 < b;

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

export const SCRIPTS: Record<string, FlightScript> = { [GATE1.id]: GATE1 };
