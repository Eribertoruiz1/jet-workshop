/**
 * The stage: the scene of the flight page, assembled once and drawn every
 * frame from the state of the flight model.
 *
 * It reads the state and never changes it (brief 008, decision 1). The
 * aircraft is drawn at the origin of the frame the GPU works in, and the
 * world is shifted around it (pose.ts).
 */

import { AmbientLight, BoxGeometry, Color, DirectionalLight, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, Scene, Vector3 } from "three";
import type { Aircraft, Scenario } from "@jet-workshop/physics/flight";
import { floatingOrigin, poseOf, toRender, type PlanarState, type V3 } from "./pose.ts";
import { createGfx, type DepthMode, type FrameStats, type Gfx, type GfxInfo } from "./renderer.ts";
import { createGround, type Ground } from "./world/ground.ts";
import { runwayBoxes } from "./world/layout.ts";

const DEG = Math.PI / 180;

/** Scene colours of brief 008 ("Dirección de arte"). The starting point; a final value that differs is noted in the checkpoint. */
export const SCENE_COLOURS = {
  aluminium: "#F5F6F6",
  antiglare: "#1B1D1F",
  testOrange: "#FF4F00",
  asphalt: "#3A3C3F",
  marking: "#ECECE6",
  desert: "#B8A58A",
  scrub: "#7D7A5C",
  rock: "#8C7B6B",
} as const;

/** Sun elevation above the horizon, rad (brief 008: "unos 30°"). */
export const SUN_ELEVATION = 30 * DEG;
/** Sun azimuth measured from the route's direction towards the right, rad: behind and to the left of the route. */
export const SUN_AZIMUTH = -135 * DEG;

/** Unit vector from the scene towards the sun. */
export function sunDirection(elevation = SUN_ELEVATION, azimuth = SUN_AZIMUTH): V3 {
  const c = Math.cos(elevation);
  return [c * Math.cos(azimuth), Math.sin(elevation), c * Math.sin(azimuth)];
}

export interface CameraShot {
  /** Camera position relative to the aircraft's point, m, in scene axes */
  readonly offset: V3;
  /** Point looked at, relative to the aircraft's point, m */
  readonly target: V3;
  /** Vertical field of view, degrees */
  readonly fovDeg: number;
}

export interface StageOptions {
  readonly depth?: DepthMode;
  readonly preserve?: boolean;
  /** Draws the stand-in probes of the risk test (far ridges and the pair of sheets that tests the depth buffer). */
  readonly probes?: boolean;
  /** Switches the ground's procedural detail off (risk test: the same view at two places must be the same picture). */
  readonly plain?: boolean;
}

export interface Stage {
  readonly info: GfxInfo;
  resize(width: number, height: number, pixelRatio: number): void;
  setAircraft(aircraft: Aircraft): void;
  /** Draws a frame of the flight: the aircraft at a state of the model, seen by a camera. */
  drawFlight(state: PlanarState, shot: CameraShot): void;
  stats(): FrameStats;
  dispose(): void;
}

/** A rigid camera behind and above the aircraft, about two and a half lengths back. Stand-in until the chase rig. */
export function rigidChase(length_m: number): CameraShot {
  return { offset: [-2.5 * length_m, 0.6 * length_m, 0], target: [0.2 * length_m, 0.12 * length_m, 0], fovDeg: 50 };
}

export function createStage(canvas: HTMLCanvasElement, scenario: Scenario, options: StageOptions = {}): Stage {
  const gfx: Gfx = createGfx(canvas, { ...(options.depth ? { depth: options.depth } : {}), preserve: options.preserve === true });
  const scene = new Scene();
  scene.background = new Color(0.36, 0.55, 0.85);
  const sun = sunDirection();

  const camera = new PerspectiveCamera(50, 16 / 9, 0.5, 1.2e6);
  const light = new DirectionalLight(0xffffff, 3);
  light.position.set(sun[0], sun[1], sun[2]);
  scene.add(light, light.target, new AmbientLight(0xbfd4ff, 0.9));

  const runways = runwayBoxes(scenario);
  const ground: Ground = createGround(runways, SCENE_COLOURS, sun, options.plain === true);
  scene.add(ground.object);

  // The world: everything with a fixed place on the range. Shifted every frame by the floating origin.
  const world = new Group();
  scene.add(world);
  const disposables: { dispose(): void }[] = [];

  if (options.probes) {
    const rock = new MeshStandardMaterial({ color: SCENE_COLOURS.rock, roughness: 1 });
    const box = new BoxGeometry(1, 1, 1);
    disposables.push(rock, box);
    // Stand-in ridges: 20 km and 60 km to each side, and a far wall 150 km ahead of the first runway.
    for (const side of [-1, 1]) {
      for (let i = -4; i <= 12; i++) {
        const near = new Mesh(box, rock);
        near.scale.set(9000, 1500 + 400 * ((i * 7 + 13) % 3), 6000);
        near.position.set(i * 10000, near.scale.y / 2, side * 22000);
        const far = new Mesh(box, rock);
        far.scale.set(18000, 2500, 9000);
        far.position.set(i * 20000, 1250, side * 60000);
        world.add(near, far);
      }
    }
    const wall = new Mesh(box, rock);
    wall.scale.set(4000, 3000, 80000);
    wall.position.set(150000, 1500, 0);
    world.add(wall);
    // Depth probe: two sheets 60 m apart, 80 km from the first threshold. A depth buffer that cannot tell them apart shows the far one through the near one.
    const white = new MeshBasicMaterial({ color: 0xffffff });
    const red = new MeshBasicMaterial({ color: 0xff2020 });
    disposables.push(white, red);
    const frontSheet = new Mesh(box, white);
    frontSheet.scale.set(1, 1800, 6000);
    frontSheet.position.set(80000, 900, -9000);
    const backSheet = new Mesh(box, red);
    backSheet.scale.set(1, 1800, 6000);
    backSheet.position.set(80060, 900, -9000);
    world.add(frontSheet, backSheet);
    // Contact probe: a slab resting on the runway 400 m ahead, its underside 5 cm above the asphalt.
    const slab = new Mesh(box, red);
    slab.scale.set(6, 0.4, 6);
    slab.position.set(400, 0.25, 12);
    world.add(slab);
  }

  // The aircraft, at the origin of the frame. A box until the real geometry.
  const craft = new Group();
  scene.add(craft);
  const skin = new MeshStandardMaterial({ color: SCENE_COLOURS.aluminium, metalness: 0.2, roughness: 0.5 });
  const unit = new BoxGeometry(1, 1, 1);
  disposables.push(skin, unit);
  const body = new Mesh(unit, skin);
  const wing = new Mesh(unit, skin);
  craft.add(body, wing);

  const lookAt = new Vector3();
  let aspect = 16 / 9;

  return {
    info: gfx.info,
    resize(width, height, pixelRatio) {
      gfx.resize(width, height, pixelRatio);
      aspect = width / Math.max(1, height);
    },
    setAircraft(ac) {
      const d = ac.bodyDiameter_m;
      const axis = 1.5 * d; // height of the body axis above the wheels' contact point; stand-in
      body.scale.set(ac.bodyLength_m, d, d);
      body.position.set(0.5 * ac.bodyLength_m - 0.6 * ac.bodyLength_m, axis, 0);
      wing.scale.set(ac.rootChord_m * 0.6, 0.04 * ac.rootChord_m, ac.span_m);
      wing.position.set(-0.1 * ac.bodyLength_m, axis, 0);
    },
    drawFlight(state, shot) {
      const pose = poseOf(state);
      const origin = floatingOrigin(pose.position);
      const at = toRender(pose.position, origin);
      craft.position.set(at[0], at[1], at[2]);
      craft.quaternion.set(pose.quaternion[0], pose.quaternion[1], pose.quaternion[2], pose.quaternion[3]);
      world.position.set(-origin[0], -origin[1], -origin[2]);
      ground.update(origin);
      camera.fov = shot.fovDeg;
      camera.aspect = aspect;
      camera.position.set(at[0] + shot.offset[0], Math.max(at[1] + shot.offset[1], 1.2 - origin[1]), at[2] + shot.offset[2]);
      lookAt.set(at[0] + shot.target[0], at[1] + shot.target[1], at[2] + shot.target[2]);
      camera.up.set(0, 1, 0);
      camera.lookAt(lookAt);
      camera.updateProjectionMatrix();
      gfx.draw(scene, camera);
    },
    stats: () => gfx.stats(),
    dispose() {
      ground.dispose();
      for (const d of disposables) d.dispose();
      gfx.dispose();
    },
  };
}
