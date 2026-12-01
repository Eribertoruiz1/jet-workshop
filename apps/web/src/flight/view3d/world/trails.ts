/**
 * Dust and contrail as scene objects. Drawing driven by the model (brief
 * 008): what is drawn here comes from the lists the view keeps (view.ts),
 * which come from the flight, step by step. Nothing else makes particles.
 */

import { BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Mesh, NormalBlending, Points, ShaderMaterial, Vector3 } from "three";
import type { V3 } from "../pose.ts";
import { sunlight } from "./atmosphere.ts";

/** A puff of dust: where it was raised (world metres), when (s of the flight) and how strong (0 to 1). */
export interface Puff {
  readonly position: V3;
  readonly born: number;
  readonly strength: number;
  /** 0 to 1, fixed for the puff: its own size and drift */
  readonly seed: number;
}

/** A point of the contrail: where the nozzle was (world metres), when, and how strong the trail was there. */
export interface TrailPoint {
  readonly position: V3;
  readonly born: number;
  readonly strength: number;
}

/** A puff lasts this long, s, and a point of the contrail this long. */
export const DUST_LIFE_S = 5.5;
export const CONTRAIL_LIFE_S = 55;
export const MAX_PUFFS = 160;
export const MAX_TRAIL = 448;

const DUST_VERTEX = /* glsl */ `
attribute vec3 puff; // age over life, strength, seed
varying vec3 vPuff;
uniform float uScale; // pixels per metre at one metre from the eye
void main() {
  vPuff = puff;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float radius = (1.2 + 5.5 * sqrt(puff.x)) * (0.75 + 0.5 * puff.z) * (1.0 + 0.3 * max(puff.y - 1.0, 0.0));
  gl_PointSize = min(2.0 * radius * uScale / max(-mv.z, 0.1), 900.0);
  gl_Position = projectionMatrix * mv;
}
`;

const DUST_FRAGMENT = /* glsl */ `
precision highp float;
varying vec3 vPuff;
uniform vec3 uColour;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r = dot(c, c);
  if (r > 1.0) discard;
  float soft = (1.0 - r) * (1.0 - r);
  float alpha = min(0.17 * vPuff.y, 0.8) * soft * smoothstep(0.0, 0.08, vPuff.x) * (1.0 - vPuff.x) * (1.0 - vPuff.x);
  gl_FragColor = vec4(uColour, alpha);
}
`;

const TRAIL_VERTEX = /* glsl */ `
attribute vec3 trail; // across (-1 to 1), age over life, strength
varying vec3 vTrail;
void main() {
  vTrail = trail;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const TRAIL_FRAGMENT = /* glsl */ `
precision highp float;
varying vec3 vTrail;
uniform vec3 uColour;
void main() {
  float across = 1.0 - vTrail.x * vTrail.x;
  float alpha = vTrail.z * across * across * smoothstep(0.0, 0.004, vTrail.y) * (1.0 - smoothstep(0.15, 0.85, vTrail.y)) * 0.7;
  gl_FragColor = vec4(uColour, alpha);
}
`;

export interface Trails {
  readonly dust: Points;
  readonly contrail: Mesh;
  /**
   * Places the dust and the contrail for a frame: the lists, the time of the
   * flight, the origin of the frame the GPU draws in, the camera in that
   * frame, the height of the picture in pixels and the camera's field of view.
   */
  update(puffs: readonly Puff[], trail: readonly TrailPoint[], time_s: number, origin: V3, camera: V3, viewHeight_px: number, fovDeg: number, sunElevation: number, skyE: V3, desert: V3): void;
  dispose(): void;
}

export function createTrails(): Trails {
  const dustGeometry = new BufferGeometry();
  const dustPosition = new BufferAttribute(new Float32Array(MAX_PUFFS * 3), 3).setUsage(DynamicDrawUsage);
  const dustData = new BufferAttribute(new Float32Array(MAX_PUFFS * 3), 3).setUsage(DynamicDrawUsage);
  dustGeometry.setAttribute("position", dustPosition);
  dustGeometry.setAttribute("puff", dustData);
  dustGeometry.setDrawRange(0, 0);
  const dustMaterial = new ShaderMaterial({ vertexShader: DUST_VERTEX, fragmentShader: DUST_FRAGMENT, uniforms: { uScale: { value: 1000 }, uColour: { value: new Vector3(1, 1, 1) } }, transparent: true, depthWrite: false, blending: NormalBlending });
  const dust = new Points(dustGeometry, dustMaterial);
  dust.frustumCulled = false;
  dust.renderOrder = 5;

  const trailGeometry = new BufferGeometry();
  const trailPosition = new BufferAttribute(new Float32Array(MAX_TRAIL * 2 * 3), 3).setUsage(DynamicDrawUsage);
  const trailData = new BufferAttribute(new Float32Array(MAX_TRAIL * 2 * 3), 3).setUsage(DynamicDrawUsage);
  const index = new Uint16Array((MAX_TRAIL - 1) * 6);
  for (let i = 0; i < MAX_TRAIL - 1; i++) index.set([2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2], 6 * i);
  trailGeometry.setAttribute("position", trailPosition);
  trailGeometry.setAttribute("trail", trailData);
  trailGeometry.setIndex(new BufferAttribute(index, 1));
  trailGeometry.setDrawRange(0, 0);
  const trailMaterial = new ShaderMaterial({ vertexShader: TRAIL_VERTEX, fragmentShader: TRAIL_FRAGMENT, uniforms: { uColour: { value: new Vector3(1, 1, 1) } }, transparent: true, depthWrite: false, side: DoubleSide, blending: NormalBlending });
  const contrail = new Mesh(trailGeometry, trailMaterial);
  contrail.frustumCulled = false;
  contrail.renderOrder = 4;

  return {
    dust,
    contrail,
    update(puffs, trail, time_s, origin, camera, viewHeight_px, fovDeg, sunElevation, skyE, desert) {
      // Dust: lit like the ground it came from.
      const count = Math.min(puffs.length, MAX_PUFFS);
      for (let i = 0; i < count; i++) {
        const p = puffs[puffs.length - count + i]!;
        const age = Math.min(1, Math.max(0, (time_s - p.born) / DUST_LIFE_S));
        // It rises and spreads a little as it ages.
        dustPosition.setXYZ(i, p.position[0] - origin[0], p.position[1] - origin[1] + 1.2 + 4.5 * age * (0.6 + 0.8 * p.seed), p.position[2] - origin[2] + (p.seed - 0.5) * 6 * age);
        dustData.setXYZ(i, age, p.strength, p.seed);
      }
      dustPosition.needsUpdate = true;
      dustData.needsUpdate = true;
      dustGeometry.setDrawRange(0, count);
      dust.visible = count > 0;
      dustMaterial.uniforms.uScale!.value = viewHeight_px / (2 * Math.tan((fovDeg * Math.PI) / 360));
      const ground = sunlight(0, sunElevation);
      const lit = (i: number, albedo: number, sun: number): number => (albedo / Math.PI) * (sun + skyE[i]!);
      (dustMaterial.uniforms.uColour!.value as Vector3).set(lit(0, desert[0], ground[0] * 0.5), lit(1, desert[1], ground[1] * 0.5), lit(2, desert[2], ground[2] * 0.5));

      // Contrail: a ribbon that always faces the eye, wider and fainter with age.
      const n = Math.min(trail.length, MAX_TRAIL);
      const first = trail.length - n;
      for (let i = 0; i < n; i++) {
        const p = trail[first + i]!;
        const before = trail[first + Math.max(0, i - 1)]!;
        const after = trail[first + Math.min(n - 1, i + 1)]!;
        const x = p.position[0] - origin[0];
        const y = p.position[1] - origin[1];
        const z = p.position[2] - origin[2];
        const dx = after.position[0] - before.position[0];
        const dy = after.position[1] - before.position[1];
        const dz = after.position[2] - before.position[2];
        // Across the trail and across the line of sight.
        const vx = x - camera[0];
        const vy = y - camera[1];
        const vz = z - camera[2];
        let sx = dy * vz - dz * vy;
        let sy = dz * vx - dx * vz;
        let sz = dx * vy - dy * vx;
        const sl = Math.hypot(sx, sy, sz) || 1;
        const age = Math.max(0, time_s - p.born);
        const half = 1.2 + 2.6 * Math.sqrt(age);
        sx = (sx / sl) * half;
        sy = (sy / sl) * half;
        sz = (sz / sl) * half;
        trailPosition.setXYZ(2 * i, x - sx, y - sy, z - sz);
        trailPosition.setXYZ(2 * i + 1, x + sx, y + sy, z + sz);
        const life = Math.min(1, age / CONTRAIL_LIFE_S);
        trailData.setXYZ(2 * i, -1, life, p.strength);
        trailData.setXYZ(2 * i + 1, 1, life, p.strength);
      }
      trailPosition.needsUpdate = true;
      trailData.needsUpdate = true;
      trailGeometry.setDrawRange(0, Math.max(0, (n - 1) * 6));
      contrail.visible = n > 1;
      const high = n > 0 ? trail[trail.length - 1]!.position[1] : 0;
      const sun = sunlight(high, sunElevation);
      // Ice crystals: nearly white, lit by the sun and the sky.
      (trailMaterial.uniforms.uColour!.value as Vector3).set((0.92 / Math.PI) * (sun[0] * 0.9 + skyE[0] * 2), (0.92 / Math.PI) * (sun[1] * 0.9 + skyE[1] * 2), (0.92 / Math.PI) * (sun[2] * 0.9 + skyE[2] * 2));
    },
    dispose() {
      dustGeometry.dispose();
      dustMaterial.dispose();
      trailGeometry.dispose();
      trailMaterial.dispose();
    },
  };
}
