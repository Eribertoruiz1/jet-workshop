/**
 * The stage: the scene of the flight page, assembled once and drawn every
 * frame from a description of that frame (where the aircraft is, where the
 * camera is). The same stage serves the hangar and the flight.
 *
 * It reads and never writes back: nothing here reaches the flight model
 * (brief 008, decision 1). The aircraft is drawn at the origin of the frame
 * the GPU works in, and the world is shifted around it (pose.ts).
 */

import {
  BoxGeometry,
  Color,
  DirectionalLight,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OrthographicCamera,
  PCFShadowMap,
  PerspectiveCamera,
  Quaternion,
  RGBAFormat,
  Scene,
  UnsignedByteType,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
} from "three";
import { BIELAT_BODY } from "@jet-workshop/physics";
import type { Aircraft, Scenario } from "@jet-workshop/physics/flight";
import { SHADOW_LAYER, buildAircraftModel, createAircraftMaterials, disposeAircraftMaterials, type AircraftMaterials, type AircraftModel } from "./aircraft/model.ts";
import { createPaint, type Paint } from "./aircraft/paint.ts";
import type { AircraftLayout } from "./aircraft/parts.ts";
import { buildWreckModel, createWreckMaterials, type WreckMaterials, type WreckModel } from "./aircraft/wreckModel.ts";
import type { CameraPose } from "./camera.ts";
import { piecesOf, type FailureFrame } from "./failure.ts";
import { floatingOrigin, toRender, type Quat, type V3 } from "./pose.ts";
import { OVER_LAYER, createGfx, type Between, type DepthMode, type FrameStats, type Gfx, type GfxInfo, type ToneCurve } from "./renderer.ts";
import { skyIrradiance, sunlight } from "./world/atmosphere.ts";
import { createBillows, type Billows } from "./world/billows.ts";
import { createBuildings, updateSite, type Buildings, type SiteUniforms } from "./world/buildings.ts";
import { SHADOW_MASK_SIZE, createGround, type Ground, type GroundShadow } from "./world/ground.ts";
import { runwayBoxes } from "./world/layout.ts";
import { cloudShadow } from "./world/cloudField.ts";
import { createCloudTextures, createClouds, type CloudTextures, type Clouds } from "./world/clouds.ts";
import { createMachCone, type ConeFrame, type MachCone } from "./world/machCone.ts";
import { MAX_SITE_BOXES } from "./world/site.ts";
import { createSky, type Sky } from "./world/sky.ts";
import { createTrails, type Puff, type TrailPoint, type Trails } from "./world/trails.ts";

const DEG = Math.PI / 180;

/** Scene colours of brief 008 ("Dirección de arte"). The starting point; a final value that differs is noted in the checkpoint. */
export const SCENE_COLOURS = {
  aluminium: "#F5F6F6",
  antiglare: "#1B1D1F",
  testOrange: "#FF4F00",
  asphalt: "#56585B",
  marking: "#ECECE6",
  desert: "#B9AB93",
  scrub: "#7D7A5C",
  rock: "#8C7B6B",
  smoke: "#2A2826",
  concrete: "#9C9A94",
  sheetMetal: "#A9ADB0",
} as const;

/** Sun elevation above the horizon, rad (brief 008: "unos 30°"). */
export const SUN_ELEVATION = 30 * DEG;
/** Sun azimuth measured from the route's direction towards the right, rad: behind and to the left of the route. */
export const SUN_AZIMUTH = -135 * DEG;
/** Exposure of the tone curve: places the sunlit desert on screen. Set by eye. */
export const EXPOSURE = 0.42;
/** How much of the sun the aircraft's shadow on itself takes away, 0 to 1. Set by eye; see where it is used. */
export const SELF_SHADOW = 0.7;

/** Unit vector from the scene towards the sun. */
export function sunDirection(elevation = SUN_ELEVATION, azimuth = SUN_AZIMUTH): V3 {
  const c = Math.cos(elevation);
  return [c * Math.cos(azimuth), Math.sin(elevation), c * Math.sin(azimuth)];
}

/** One frame, in world metres. */
export interface SceneFrame {
  readonly aircraft: { readonly position: V3; readonly quaternion: Quat };
  readonly camera: CameraPose;
  /** Gear: 0 up, 1 down */
  readonly gear: number;
  /** The pilot is aboard */
  readonly crew: boolean;
  /** The "what the model computes" layer */
  readonly modelLayer: boolean;
  /** What the flight has left in the air, at a time of the flight: dust and contrail (drawing driven by the model) */
  readonly effects?: { readonly time_s: number; readonly dust: readonly Puff[]; readonly contrail: readonly TrailPoint[] };
  /** The Mach cone of the forces layer; none at Mach 1 or below */
  readonly cone?: ConeFrame | null;
  /** The held picture after a failure (drawing): the pieces, what they raise and the mark they leave */
  readonly failure?: FailureFrame;
}

export interface StageOptions {
  readonly depth?: DepthMode;
  readonly preserve?: boolean;
  readonly tone?: ToneCurve;
  readonly look?: readonly [number, number];
  readonly exposure?: number;
  /** Draws the stand-in probes of the risk test (far ridges and the pair of sheets that tests the depth buffer). */
  readonly probes?: boolean;
  /** Switches the ground's procedural detail off (risk test: the same view at two places must be the same picture). */
  readonly plain?: boolean;
  /** Leaves the clouds out (to compare). */
  readonly clear?: boolean;
}

export interface Stage {
  readonly info: GfxInfo;
  resize(width: number, height: number, pixelRatio: number): void;
  /** Builds the aircraft; the one before it is released. */
  setAircraft(aircraft: Aircraft): void;
  /** The aircraft's measures for cameras, or null before the first aircraft. */
  layout(): AircraftLayout | null;
  draw(frame: SceneFrame): void;
  /** Where a world point fell in the last frame drawn: fractions of the picture's width and height from its top left, and whether it is in front of the camera. */
  project(world: V3): { x: number; y: number; front: boolean };
  stats(): FrameStats;
  dispose(): void;
}

export function createStage(canvas: HTMLCanvasElement, scenario: Scenario, options: StageOptions = {}): Stage {
  const gfx: Gfx = createGfx(canvas, { ...(options.depth ? { depth: options.depth } : {}), ...(options.tone ? { tone: options.tone } : {}), ...(options.look ? { look: options.look } : {}), preserve: options.preserve === true });
  gfx.exposure = options.exposure ?? EXPOSURE;
  const renderer = gfx.renderer;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const scene = new Scene();
  const sun = sunDirection();
  const sunVector = new Vector3(sun[0], sun[1], sun[2]);
  const camera = new PerspectiveCamera(50, 16 / 9, 0.5, 1.2e6);

  const sky: Sky = createSky(renderer, sun);
  scene.add(sky.background);

  const runways = runwayBoxes(scenario);
  const site: SiteUniforms = {
    uBoxCentre: { value: Array.from({ length: MAX_SITE_BOXES }, () => new Vector3()) },
    uBoxHalf: { value: Array.from({ length: MAX_SITE_BOXES }, () => new Vector3(1, 1, 1)) },
    uBoxCount: { value: 0 },
    uSite: { value: new Vector4() },
  };
  const cloudy = options.plain !== true && options.clear !== true;
  const cloudTextures: CloudTextures | null = cloudy ? createCloudTextures() : null;
  const clouds: Clouds | null = cloudTextures ? createClouds(sun, cloudTextures) : null;
  const ground: Ground = createGround(runways, SCENE_COLOURS, sun, { plain: options.plain === true, site, ...(cloudTextures ? { clouds: cloudTextures.field } : {}) });
  scene.add(ground.object);
  const buildings: Buildings | null = options.plain ? null : createBuildings(runways, SCENE_COLOURS, sun, site);
  if (buildings) scene.add(buildings.object);

  const trails: Trails = createTrails();
  scene.add(trails.dust, trails.contrail);
  const skyE = skyIrradiance(0, sun);
  const desertColour = new Color(SCENE_COLOURS.desert);
  const desert: V3 = [desertColour.r, desertColour.g, desertColour.b];
  const smokeColour = new Color(SCENE_COLOURS.smoke);
  const billows: Billows = createBillows(sun, SUN_ELEVATION, skyE, desert, [smokeColour.r, smokeColour.g, smokeColour.b]);
  scene.add(billows.object);
  const cone: MachCone = createMachCone();
  scene.add(cone.object);
  // What can be seen through is drawn after the clouds, so that it is in front of those behind it.
  for (const o of [trails.dust, trails.contrail, billows.object, cone.object]) o.layers.set(OVER_LAYER);
  if (clouds) {
    clouds.overlay.layers.set(OVER_LAYER);
    scene.add(clouds.overlay);
  }
  const bufferSize = new Vector2();

  // The sun: the scene's one light. It follows the aircraft, and its shadow map covers the aircraft only (the aircraft's shadow on itself).
  const light = new DirectionalLight(0xffffff, 1);
  light.castShadow = true;
  light.shadow.mapSize.set(2048, 2048);
  light.shadow.bias = -0.0004;
  light.shadow.normalBias = 0.012;
  // Drawing, not physics: a part in the shadow of another keeps some of the sun. It stands for the light the lit parts next to it
  // throw back, which the scene does not compute; without it the metal in shadow mirrors the sky alone and reads as a blue patch.
  light.shadow.intensity = SELF_SHADOW;
  light.layers.enable(OVER_LAYER);
  scene.add(light, light.target);

  // The aircraft's shadow on the ground: its outline seen from the sun, which the ground shader reads.
  const mask = new WebGLRenderTarget(SHADOW_MASK_SIZE, SHADOW_MASK_SIZE, {
    format: RGBAFormat,
    type: UnsignedByteType,
    depthBuffer: false,
    stencilBuffer: false,
    samples: 4,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
  });
  const maskCamera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  maskCamera.layers.set(SHADOW_LAYER);
  const maskMaterial = new MeshBasicMaterial({ color: 0xffffff });
  const black = new Color(0, 0, 0);
  const saved = new Color();
  const maskRight = new Vector3();
  const maskUp = new Vector3();

  // The world: everything with a fixed place on the range. Shifted every frame by the floating origin.
  const world = new Group();
  scene.add(world);
  const disposables: { dispose(): void }[] = [maskMaterial];

  if (options.probes) {
    const rock = new MeshStandardMaterial({ color: SCENE_COLOURS.rock, roughness: 1 });
    const box = new BoxGeometry(1, 1, 1);
    disposables.push(rock, box);
    // Stand-in ridges: 22 km and 60 km to each side, and a far wall 150 km ahead of the first runway.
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
  }

  // The aircraft, at the origin of the frame.
  const fineness = BIELAT_BODY.lengthIn / BIELAT_BODY.diameterIn;
  const paint: Paint = createPaint(SCENE_COLOURS, fineness, gfx.info.maxAnisotropy);
  const materials: AircraftMaterials = createAircraftMaterials(paint, SCENE_COLOURS);
  const craft = new Group();
  scene.add(craft);
  const wreckMaterials: WreckMaterials = createWreckMaterials(materials);
  let model: AircraftModel | null = null;
  let wreck: WreckModel | null = null;
  let compiled = false;
  let built: { wingId: string; area: number } | null = null;

  const lookAt = new Vector3();
  const centre = new Vector3();
  const attitude = new Quaternion();
  const projected = new Vector3();
  let lastOrigin: V3 = [0, 0, 0];
  let aspect = 16 / 9;
  const between: Between | null = clouds ? { run: (r, depth, reversed) => clouds.march(r, camera, depth, reversed) } : null;

  return {
    info: gfx.info,
    resize(width, height, pixelRatio) {
      gfx.resize(width, height, pixelRatio);
      aspect = width / Math.max(1, height);
      renderer.getDrawingBufferSize(bufferSize);
      clouds?.resize(bufferSize.x, bufferSize.y);
    },
    setAircraft(ac) {
      // The shape depends on the wing and on its size only: a change of engine or fuel builds nothing.
      if (built && built.wingId === ac.wingId && built.area === ac.wingArea_m2) return;
      built = { wingId: ac.wingId, area: ac.wingArea_m2 };
      if (model) {
        craft.remove(model.object);
        model.dispose();
      }
      if (wreck) {
        scene.remove(wreck.object);
        wreck.dispose();
      }
      model = buildAircraftModel(ac, materials);
      const l = model.layout;
      materials.bodyMirror.value.set(l.axisHeight_m, l.diameter_m / 2, l.nozzleExit[0], l.noseTip[0]);
      craft.add(model.object);
      wreck = buildWreckModel(piecesOf(ac), materials, wreckMaterials);
      scene.add(wreck.object);
    },
    layout: () => model?.layout ?? null,
    draw(frame) {
      const origin = floatingOrigin(frame.aircraft.position);
      lastOrigin = origin;
      const at = toRender(frame.aircraft.position, origin);
      const q = frame.aircraft.quaternion;
      attitude.set(q[0], q[1], q[2], q[3]);
      craft.position.set(at[0], at[1], at[2]);
      craft.quaternion.copy(attitude);
      world.position.set(-origin[0], -origin[1], -origin[2]);
      const eye = toRender(frame.camera.position, origin);
      const target = toRender(frame.camera.target, origin);

      let shadow: GroundShadow | null = null;
      if (model) {
        model.setCrew(frame.crew);
        model.setModelLayer(frame.modelLayer && !frame.failure);
        const lay = model.layout;
        const fail = frame.failure ?? null;
        craft.visible = !fail || fail.hull !== null;
        // The legs are in pieces after a hard landing, and not after a wing has failed: they are where they were.
        model.setLost({ wing: fail?.hull?.wing === false, gear: fail?.kind === "hard-landing" });
        model.setGear(frame.gear);
        if (fail && wreck) wreck.show(fail.pieces, fail.scraps, fail.kind === "ground-crash" ? "burnt" : "torn", origin);
        else wreck?.hide();
        if (fail) centre.set(fail.centre[0] - origin[0], fail.centre[1] - origin[1], fail.centre[2] - origin[2]);
        else centre.set(lay.centre[0], lay.centre[1], lay.centre[2]).applyQuaternion(attitude).add(craft.position);
        const radius = fail ? fail.radius_m : lay.radius_m * 1.15;
        // The sun's light, with the colour the air leaves it at this height.
        const e = sunlight(frame.aircraft.position[1], SUN_ELEVATION);
        const peak = Math.max(e[0], e[1], e[2]);
        light.color.setRGB(e[0] / peak, e[1] / peak, e[2] / peak);
        // Under a cloud there is less of it.
        light.intensity = peak * (1 - (cloudy ? cloudShadow(frame.aircraft.position, sun) : 0));
        light.target.position.copy(centre);
        light.position.copy(centre).addScaledVector(sunVector, radius + 10);
        const sc = light.shadow.camera;
        sc.left = -radius;
        sc.right = radius;
        sc.top = radius;
        sc.bottom = -radius;
        sc.near = 1;
        sc.far = 2 * radius + 20;
        sc.updateProjectionMatrix();
        // The outline seen from the sun.
        const reach = radius * 1.5;
        maskCamera.left = -reach;
        maskCamera.right = reach;
        maskCamera.top = reach;
        maskCamera.bottom = -reach;
        maskCamera.near = 1;
        maskCamera.far = 2 * radius + 20;
        maskCamera.position.copy(light.position);
        maskCamera.up.set(0, 1, 0);
        maskCamera.lookAt(centre);
        maskCamera.updateProjectionMatrix();
        maskCamera.updateMatrixWorld(true);
        maskRight.setFromMatrixColumn(maskCamera.matrixWorld, 0);
        maskUp.setFromMatrixColumn(maskCamera.matrixWorld, 1);
        scene.updateMatrixWorld(true);
        renderer.getClearColor(saved);
        const alpha = renderer.getClearAlpha();
        renderer.setClearColor(black, 1);
        renderer.setRenderTarget(mask);
        renderer.clear(true, false, false);
        scene.overrideMaterial = maskMaterial;
        const shadows = renderer.shadowMap.enabled;
        renderer.shadowMap.enabled = false;
        renderer.render(scene, maskCamera);
        renderer.shadowMap.enabled = shadows;
        scene.overrideMaterial = null;
        renderer.setRenderTarget(null);
        renderer.setClearColor(saved, alpha);
        shadow = { mask: mask.texture, centre: [centre.x, centre.y, centre.z], right: [maskRight.x, maskRight.y, maskRight.z], up: [maskUp.x, maskUp.y, maskUp.z], radius_m: reach };
      }

      if (buildings) {
        updateSite(site, runways, origin);
        buildings.update(origin, eye);
      }
      ground.update(origin, eye, shadow, frame.failure?.scar ?? null);
      billows.update(frame.failure?.billows ?? [], origin, eye);
      cone.update(frame.cone ?? null, origin, eye, (light.intensity + skyE[1]) / Math.PI);
      clouds?.update(origin, eye);
      renderer.getDrawingBufferSize(bufferSize);
      trails.update(frame.effects?.dust ?? [], frame.effects?.contrail ?? [], frame.effects?.time_s ?? 0, origin, eye, bufferSize.y, frame.camera.fovDeg, SUN_ELEVATION, skyE, desert);
      scene.environment = sky.update(frame.camera.position, frame.aircraft.position[1]);

      camera.fov = frame.camera.fovDeg;
      camera.aspect = aspect;
      camera.position.set(eye[0], eye[1], eye[2]);
      lookAt.set(target[0], target[1], target[2]);
      camera.up.set(0, 1, 0);
      camera.lookAt(lookAt);
      camera.updateProjectionMatrix();
      if (!compiled && model) {
        compiled = true;
        gfx.compile(scene, camera);
      }
      gfx.draw(scene, camera, between);
    },
    project(world) {
      const r = toRender(world, lastOrigin);
      projected.set(r[0], r[1], r[2]).applyMatrix4(camera.matrixWorldInverse);
      const front = projected.z < 0;
      projected.applyMatrix4(camera.projectionMatrix);
      return { x: (projected.x + 1) / 2, y: (1 - projected.y) / 2, front };
    },
    stats: () => gfx.stats(),
    dispose() {
      if (model) model.dispose();
      wreck?.dispose();
      wreckMaterials.dispose();
      billows.dispose();
      cone.dispose();
      disposeAircraftMaterials(materials);
      paint.dispose();
      ground.dispose();
      clouds?.dispose();
      cloudTextures?.dispose();
      buildings?.dispose();
      trails.dispose();
      sky.dispose();
      mask.dispose();
      light.shadow.map?.dispose();
      light.dispose();
      for (const d of disposables) d.dispose();
      gfx.dispose();
    },
  };
}
