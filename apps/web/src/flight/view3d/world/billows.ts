/**
 * Dust, smoke and flame as soft bodies that face the eye, for the held
 * picture after a failure (brief 009, piece 3). What there is, where and how
 * thick comes from `failure.ts`, a pure function of the last state of the
 * model; here it is only lit and drawn.
 *
 * Each body is a ball of noise, not a disc: its edge is ragged, its relief
 * turns the sunlight, and it fades where it meets the flat ground, so it does
 * not end in a straight line.
 */

import { BufferAttribute, CustomBlending, AddEquation, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, Vector3, Vector4 } from "three";
import type { Billow } from "../failure.ts";
import type { V3 } from "../pose.ts";
import { sunlight } from "./atmosphere.ts";

export const MAX_BILLOWS = 160;

const VERTEX = /* glsl */ `
attribute vec4 place; // middle (frame the GPU draws in) and radius, m
attribute vec4 look;  // kind (0 dust, 0.25 grit, 1 smoke, 2 fire), opacity, age, seed
varying vec2 vC;
varying vec4 vLook;
varying float vHeight;
varying float vRadius;
varying float vGlow;
uniform float uGround; // height of the ground in that frame
uniform vec4 uFire;    // middle of the fire (frame the GPU draws in) and how far its light reaches, m; zero without fire
void main() {
  vC = position.xy;
  vLook = look;
  vRadius = place.w;
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  // A flame is a torn sheet, taller than wide, standing on its place.
  vec2 shape = look.x > 1.5 ? vec2(1.0, 1.4) : vec2(1.0);
  vec3 p = place.xyz + (right * position.x * shape.x + up * position.y * shape.y) * place.w;
  vHeight = p.y - uGround;
  vec3 off = p - uFire.xyz;
  // It reaches the smoke just over the flames and no higher: a fire, not a ball of it.
  vGlow = uFire.w > 0.0 ? exp(-dot(off, off) / (uFire.w * uFire.w)) * (1.0 - smoothstep(0.35, 0.95, (p.y - uGround) / uFire.w)) : 0.0;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vC;
varying vec4 vLook;
varying float vHeight;
varying float vRadius;
varying float vGlow;
uniform vec3 uSunView;   // towards the sun, in the camera's axes
uniform vec3 uUpView;    // up, in the camera's axes
uniform vec3 uSun;       // sunlight, irradiance facing it
uniform vec3 uSky;       // light of the sky on level ground
uniform vec3 uDust;      // reflectance of the dust
uniform vec3 uSmoke;     // reflectance of the smoke

float hash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1, 0, 0)), u.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), u.x), u.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), u.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), u.x), u.y),
    u.z);
}
float fbm(vec3 p) {
  return 0.5 * noise(p) + 0.26 * noise(p * 2.1 + 3.7) + 0.15 * noise(p * 4.3 + 9.1) + 0.09 * noise(p * 8.9 + 1.3);
}

void main() {
  float kind = vLook.x;
  if (kind > 1.5) {
    // Flame: a sheet torn by noise that climbs through it faster than it lives; several licks in each, and none of them alike.
    float y = vC.y * 0.5 + 0.5;
    float sway = (noise(vec3(vLook.w * 17.0, y * 2.2 - vLook.z * 1.8, 3.0)) - 0.5) * 0.7 * y;
    float x = vC.x + sway;
    vec3 q = vec3(x * 1.5 + vLook.w * 61.0, vC.y * 0.85 - vLook.z * 2.4 + vLook.w * 37.0, vLook.w * 23.0);
    float n = fbm(q * 1.25);
    float lick = fbm(vec3(q.x * 2.6, q.y * 0.9, q.z + 5.0));
    float body = 1.18 - 1.5 * x * x - 1.45 * y + 1.5 * (n - 0.5) + 1.7 * (lick - 0.5) * smoothstep(0.05, 0.7, y);
    float a = smoothstep(0.0, 0.5, body) * vLook.y * (1.0 - smoothstep(0.7, 0.98, abs(vC.x))) * (1.0 - smoothstep(0.82, 1.0, y));
    a *= smoothstep(-0.02, 0.16, vHeight / vRadius + 0.02);
    if (a < 0.003) discard;
    float heat = clamp(0.9 * smoothstep(0.1, 1.15, body) - 0.3 * y - 0.2 * vLook.z + 0.35 * (n - 0.5), 0.0, 1.0);
    vec3 light = mix(vec3(1.9, 0.2, 0.018), vec3(7.0, 1.9, 0.26), smoothstep(0.0, 0.45, heat));
    light = mix(light, vec3(12.0, 5.6, 1.5), smoothstep(0.42, 0.85, heat));
    // Where it is thin and high it goes out in soot.
    light *= 1.0 - 0.75 * smoothstep(0.45, 1.0, y) * (1.0 - smoothstep(0.2, 0.8, body));
    gl_FragColor = vec4(light * a, a * 0.6);
    return;
  }
  float r2 = dot(vC, vC);
  if (r2 > 1.0) discard;
  float r = sqrt(r2);
  vec3 ball = vec3(vC, sqrt(max(0.0, 1.0 - r2)));
  // The relief of this billow: its own place in the noise, drifting slowly as it ages so it churns.
  vec3 q = vec3(vC, 0.55 * ball.z) * 1.9 + vec3(vLook.w * 61.0, vLook.w * 37.0 - vLook.z * 1.1, vLook.w * 23.0);
  float n = fbm(q);
  float body = (1.0 - r) * 1.5 + (n - 0.5) * 1.9 - 0.16;
  float a = smoothstep(0.0, kind < 0.5 ? 0.85 : 0.42, body) * vLook.y;
  // Never a round edge, and where it meets the ground it thins out.
  a *= 1.0 - smoothstep(0.72, 0.98, r);
  a *= smoothstep(-0.02, 0.55, vHeight / vRadius + 0.02);
  if (a < 0.003) discard;
  // Light: how much nearer the sun this bit of the relief stands than the bit behind it.
  float lee = fbm(q + uSunView * 0.34);
  float face = dot(ball, uSunView);
  float lit = clamp(0.36 + 0.46 * face + 2.1 * (n - lee), 0.03, 1.2);
  float open = 0.55 + 0.45 * dot(ball, uUpView);
  vec3 albedo = kind < 0.1 ? uDust : kind < 0.5 ? vec3(0.26, 0.252, 0.24) : uSmoke * mix(1.0, 2.4, vLook.z);
  vec3 colour = albedo / 3.14159265 * (uSun * lit + uSky * (0.35 + 0.75 * open));
  // The fire lights the smoke and the dust about it, most on the side that faces it: from below.
  colour += vec3(3.4, 0.72, 0.075) * vGlow * (0.35 + 0.65 * clamp(0.6 - 0.7 * dot(ball, uUpView), 0.0, 1.0)) * (0.55 + 1.6 * max(n - 0.35, 0.0));
  gl_FragColor = vec4(colour * a, a);
}
`;

export interface Billows {
  readonly object: Mesh;
  /** Places the billows for a frame: the list, the origin of the frame the GPU draws in, the camera in that frame. */
  update(list: readonly Billow[], origin: V3, camera: V3): void;
  dispose(): void;
}

export function createBillows(sun: V3, sunElevation: number, skyE: V3, dust: V3, smoke: V3): Billows {
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geometry.setIndex(new BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1));
  const place = new InstancedBufferAttribute(new Float32Array(MAX_BILLOWS * 4), 4).setUsage(DynamicDrawUsage);
  const look = new InstancedBufferAttribute(new Float32Array(MAX_BILLOWS * 4), 4).setUsage(DynamicDrawUsage);
  geometry.setAttribute("place", place);
  geometry.setAttribute("look", look);
  geometry.instanceCount = 0;
  const light = sunlight(0, sunElevation);
  const uniforms = {
    uGround: { value: 0 },
    uFire: { value: new Vector4() },
    uSunView: { value: new Vector3() },
    uUpView: { value: new Vector3() },
    uSun: { value: new Vector3(light[0], light[1], light[2]) },
    uSky: { value: new Vector3(skyE[0], skyE[1], skyE[2]) },
    uDust: { value: new Vector3(dust[0], dust[1], dust[2]) },
    uSmoke: { value: new Vector3(smoke[0], smoke[1], smoke[2]) },
  };
  const material = new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms, transparent: true, depthWrite: false, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor });
  const object = new Mesh(geometry, material);
  object.frustumCulled = false;
  object.renderOrder = 6;
  object.visible = false;
  const sunVector = new Vector3(sun[0], sun[1], sun[2]);
  const upVector = new Vector3(0, 1, 0);
  object.onBeforeRender = (_renderer, _scene, camera) => {
    uniforms.uSunView.value.copy(sunVector).transformDirection(camera.matrixWorldInverse);
    uniforms.uUpView.value.copy(upVector).transformDirection(camera.matrixWorldInverse);
  };
  const KIND = { dust: 0, grit: 0.25, smoke: 1, fire: 2 } as const;
  return {
    object,
    update(list, origin, camera) {
      object.visible = list.length > 0;
      if (!list.length) return;
      uniforms.uGround.value = -origin[1];
      // Where the fire is, and how far its light reaches into the smoke.
      const at: [number, number, number] = [0, 0, 0];
      let burning = 0;
      let across = 0;
      for (const b of list) {
        if (b.kind !== "fire") continue;
        for (let k = 0; k < 3; k++) at[k]! += b.position[k]! * b.opacity;
        across += b.radius_m * b.opacity;
        burning += b.opacity;
      }
      if (burning > 0) uniforms.uFire.value.set(at[0] / burning - origin[0], at[1] / burning - origin[1], at[2] / burning - origin[2], 2.6 * (across / burning));
      else uniforms.uFire.value.set(0, 0, 0, 0);
      // The farthest first: each covers what is behind it.
      const sorted = list
        .filter((b) => b.opacity > 0.004)
        .map((b) => ({ b, d: (b.position[0] - origin[0] - camera[0]) ** 2 + (b.position[1] - origin[1] - camera[1]) ** 2 + (b.position[2] - origin[2] - camera[2]) ** 2 }))
        .sort((x, y) => y.d - x.d)
        .slice(-MAX_BILLOWS);
      sorted.forEach(({ b }, i) => {
        place.setXYZW(i, b.position[0] - origin[0], b.position[1] - origin[1], b.position[2] - origin[2], b.radius_m);
        look.setXYZW(i, KIND[b.kind], b.opacity, b.age, b.seed);
      });
      place.needsUpdate = true;
      look.needsUpdate = true;
      geometry.instanceCount = sorted.length;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
