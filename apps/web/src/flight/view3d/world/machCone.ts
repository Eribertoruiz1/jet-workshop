/**
 * The Mach cone of the forces layer as a surface: thin, translucent, its edge
 * more marked than its inside (brief 009, piece 5). Its angle is asin(1 / M),
 * computed (effects.ts); it is drawn only above Mach 1. Just above it the
 * cone is nearly a disc, and reads as a front in the air: what is seen is the
 * sheet where it is looked along, as in a photograph of a shock, and a faint
 * veil where it is looked through.
 */

import { AddEquation, BufferAttribute, BufferGeometry, CustomBlending, DoubleSide, DynamicDrawUsage, Mesh, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, Vector3 } from "three";
import { CONE_POINTS, CONE_RINGS, machConeSurface } from "../effects.ts";
import type { V3 } from "../pose.ts";

/** A cone to draw: its apex in the world, the direction of flight, its half-angle and how far back it is drawn. */
export interface ConeFrame {
  readonly apex: V3;
  readonly direction: V3;
  readonly halfAngle: number;
  readonly length_m: number;
}

const VERTEX = /* glsl */ `
attribute vec2 along;
varying vec3 vPos;
varying vec3 vN;
varying vec2 vAlong;
void main() {
  vPos = position;
  vN = normal;
  vAlong = along;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
precision highp float;
varying vec3 vPos;
varying vec3 vN;
varying vec2 vAlong;
uniform vec3 uEye;
uniform float uBright; // luminance of the light the sheet bends towards the eye

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

void main() {
  vec3 n = normalize(vN);
  vec3 v = normalize(vPos - uEye);
  float through = abs(dot(n, v));
  // Looked along, the sheet is thick; looked through, thin.
  float edge = pow(1.0 - through, 2.4);
  float t = vAlong.x;
  // It weakens away from the nose and thins out, a little unevenly.
  vec2 round = vec2(cos(6.2831853 * vAlong.y), sin(6.2831853 * vAlong.y));
  float uneven = 0.6 * noise(round * 2.4 + t * 1.5 + 3.0) + 0.4 * noise(round * 5.5 - t * 2.0 + 15.0);
  float torn = 0.6 * noise(round * 3.2 + vec2(t * 3.5, 31.0 - t * 2.0)) + 0.4 * noise(round * 6.0 + vec2(47.0 + t * 8.0, t * 6.0));
  // Air is not the same everywhere: the sheet is denser here and thinner there.
  float patchy = mix(0.45, 1.25, smoothstep(0.2, 0.8, 0.6 * noise(round * 2.2 + vec2(t * 5.0, 9.0)) + 0.4 * noise(round * 5.0 + vec2(60.0 - t * 11.0, t * 9.0))));
  float from = 0.3 + 0.3 * uneven;
  float far = (1.0 - smoothstep(from, from + 0.2 + 0.36 * torn, t)) * (1.0 - smoothstep(0.88, 1.0, t));
  // Seen from behind the cone has an edge all round; seen from the side its far end just thins out.
  float rim = (1.0 - smoothstep(from + 0.2, from + 0.34 + 0.28 * torn, t)) * (1.0 - smoothstep(0.82, 1.0, t));
  float strong = mix(1.35, 0.75, smoothstep(0.0, 0.8, t));
  // Looked at from behind it is a veil that can be seen through, denser towards its edge.
  float face = through * through * through;
  float veil = 0.035 + 0.1 * face * pow(smoothstep(0.3, 0.95, t), 2.5);
  float alpha = (veil * mix(far, rim, face) + 0.44 * edge * far) * strong * patchy * smoothstep(0.0, 0.14, t);
  // A shadow on the side it comes from, as a bent ray leaves one: the sheet darkens a little as it brightens.
  float light = 0.4 + 0.75 * edge + 0.5 * face;
  gl_FragColor = vec4(vec3(0.94, 0.98, 1.0) * uBright * alpha * light, alpha * 0.55);
}
`;

export interface MachCone {
  readonly object: Mesh;
  update(cone: ConeFrame | null, origin: V3, eye: V3, bright: number): void;
  dispose(): void;
}

export function createMachCone(): MachCone {
  const n = (CONE_RINGS + 1) * (CONE_POINTS + 1);
  const geometry = new BufferGeometry();
  const position = new BufferAttribute(new Float32Array(n * 3), 3).setUsage(DynamicDrawUsage);
  const normal = new BufferAttribute(new Float32Array(n * 3), 3).setUsage(DynamicDrawUsage);
  const along = new BufferAttribute(new Float32Array(n * 2), 2).setUsage(DynamicDrawUsage);
  geometry.setAttribute("position", position);
  geometry.setAttribute("normal", normal);
  geometry.setAttribute("along", along);
  const index = new Uint16Array(CONE_RINGS * CONE_POINTS * 6);
  let o = 0;
  for (let i = 0; i < CONE_RINGS; i++) {
    for (let j = 0; j < CONE_POINTS; j++) {
      const a = i * (CONE_POINTS + 1) + j;
      const b = a + 1;
      const c = a + CONE_POINTS + 1;
      index.set([a, c, b, b, c, c + 1], o);
      o += 6;
    }
  }
  geometry.setIndex(new BufferAttribute(index, 1));
  const uniforms = { uEye: { value: new Vector3() }, uBright: { value: 2 } };
  const material = new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms, transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor });
  const object = new Mesh(geometry, material);
  object.frustumCulled = false;
  object.renderOrder = 7;
  object.visible = false;
  return {
    object,
    update(cone, origin, eye, bright) {
      object.visible = cone !== null;
      if (!cone) return;
      const s = machConeSurface(cone.apex, cone.direction, cone.halfAngle, cone.length_m, origin);
      position.array.set(s.positions);
      normal.array.set(s.normals);
      along.array.set(s.along);
      position.needsUpdate = true;
      normal.needsUpdate = true;
      along.needsUpdate = true;
      uniforms.uEye.value.set(eye[0], eye[1], eye[2]);
      uniforms.uBright.value = bright;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
