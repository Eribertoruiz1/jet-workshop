/**
 * The wisps of the cruising height, drawn (brief 009, piece 1): a ray is
 * marched through their layer, at half the picture's size, and the result is
 * laid over the scene by its depth. Where they are is `wispField.ts`; nothing
 * here moves them.
 *
 * They are lit by the same sun and the same sky as everything else, and seen
 * through the same air (atmosphere.ts). How they scatter the light is set by
 * eye. Drawing.
 */

import {
  AddEquation,
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  Data3DTexture,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NearestFilter,
  NoColorSpace,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PerspectiveCamera,
  RGBAFormat,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type DepthTexture,
  type WebGLRenderer,
} from "three";
import type { V3 } from "../pose.ts";
import { ATMOSPHERE_GLSL } from "./atmosphere.ts";
import { BUNDLE, NOISE_SIZE, SIGMA_WISP, WISPS, WISP_FIELD_M, seenFrom, wispNoise, wispShare } from "./wispField.ts";

const g = (x: number): string => (Number.isInteger(x) ? `${x}.0` : `${x}`);

const VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
  // The ray through this corner of the screen, one metre ahead along the camera's axis, in the scene's axes.
  vec3 d = vec3(position.x / projectionMatrix[0][0], position.y / projectionMatrix[1][1], -1.0);
  vDir = transpose(mat3(viewMatrix)) * d;
}
`;

const DEPTH_GLSL = /* glsl */ `
uniform sampler2D tDepth;
uniform vec3 uLens; // near, far, 1 if the depth range is reversed
// Distance along the camera's axis of what is drawn at a place of the screen, m.
float axisDistance(vec2 uv) {
  float d = textureLod(tDepth, uv, 0.0).r;
  float n = uLens.x;
  float f = uLens.y;
  return uLens.z > 0.5 ? n * f / (d * (f - n) + n) : n * f / (f - d * (f - n));
}
`;

const FRAGMENT = /* glsl */ `
precision highp float;
precision highp sampler3D;
varying vec3 vDir;
uniform vec2 uSize;       // of this half-size picture, px
uniform vec3 uEye;        // the eye: along the route and across it in the field, height above the ground
uniform vec3 uSunDir;
uniform float uShare;     // how much of them is seen from this height
uniform highp sampler3D uNoise;
${ATMOSPHERE_GLSL}
${DEPTH_GLSL}

const float WISP_LOW = ${g(WISPS.from_m)};
const float WISP_HIGH = ${g(WISPS.to_m)};
const float SIGMA_WISP = ${g(SIGMA_WISP)};

float pattern(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}
float hg(float c, float k) {
  return 0.0795775 * (1.0 - k * k) / pow(1.0 + k * k - 2.0 * k * c, 1.5);
}

vec4 hash4(vec2 c) {
  vec4 q = fract(vec4(c.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  q += dot(q, q.wzxy + 33.33);
  return fract((q.xxyz + q.yzzw) * q.zywx);
}

// How much wisp there is at a point, 0 to 1: bundles of threads drawn out across the route, a few hundred metres wide and a hundred
// deep, one at most in each cell of the air and clear air between, so that what is gone through is threads and not a fog. Far away the
// threads are left out: smaller than the steps of the march, they would be nothing but grain.
float wisp(vec3 p, float t, float step_) {
  vec2 cell = floor(p.xz / vec2(${g(WISPS.cellX_m)}, ${g(WISPS.cellZ_m)}));
  vec4 r = hash4(mod(cell, vec2(${g(WISP_FIELD_M / WISPS.cellX_m)}, ${g(WISP_FIELD_M / WISPS.cellZ_m)})) + 7.0);
  if (r.w > ${g(WISPS.share)}) return 0.0;
  vec2 at = p.xz - (cell + 0.5) * vec2(${g(WISPS.cellX_m)}, ${g(WISPS.cellZ_m)});
  float wide = ${g(BUNDLE.wide[0])} + ${g(BUNDLE.wide[1])} * r.x;
  // Tall: what falls from them hangs below, and leans.
  float deep = ${g(BUNDLE.deep[0])} + ${g(BUNDLE.deep[1])} * r.y;
  vec3 slow = textureLod(uNoise, p / vec3(8192.0, 16384.0, 8192.0) + 0.3, 0.0).rgb - 0.5;
  float middle = mix(${g(WISPS.from_m + 350)}, ${g(WISPS.to_m - 350)}, r.z) + ${g(BUNDLE.lift)} * slow.y;
  float dx = (at.x - (r.y - 0.5) * ${g(BUNDLE.aside)} + ${g(BUNDLE.sway)} * slow.x + ${g(BUNDLE.slant)} * at.y * (r.x - 0.5) + ${g(BUNDLE.lean)} * (p.y - middle)) / wide;
  float dy = (p.y - middle) / deep;
  float body = exp(-dx * dx - dy * dy) * (1.0 - smoothstep(${g(BUNDLE.ends[0])}, ${g(BUNDLE.ends[1])}, abs(at.y)));
  if (body < 0.015) return 0.0;
  vec3 q = p + slow * vec3(500.0, 300.0, 300.0);
  // Drawn out across the route: long fibres, and finer ones the nearer they are.
  float broad = textureLod(uNoise, q / vec3(1024.0, 512.0, 8192.0), 0.0).b;
  float fibre = textureLod(uNoise, q / vec3(512.0, 256.0, 4096.0) + 0.15, 0.0).b;
  // What is finer than a step of the march is left out of it: it would be nothing but grain.
  float v = 0.5 + 0.45 * (broad - 0.5) / (1.0 + pow(step_ / 330.0, 4.0)) + 0.55 * (fibre - 0.5) / (1.0 + pow(step_ / 150.0, 4.0));
  if (step_ < 130.0) {
    float thread = textureLod(uNoise, q / vec3(128.0, 128.0, 2048.0) + 0.4, 0.0).b;
    v += 0.6 * (thread - 0.5) / (1.0 + pow(step_ / 62.0, 4.0));
    if (step_ < 40.0 && t < 9000.0) v += 0.28 * (textureLod(uNoise, q / vec3(32.0, 64.0, 512.0) + 0.7, 0.0).b - 0.5) / (1.0 + pow(step_ / 26.0, 4.0));
  }
  // Thick only in its heart, and torn through even there.
  return body * smoothstep(0.42, 0.86, v + 0.1 * body - 0.03);
}

// Where a ray is between two heights: from and to, m; empty if to <= from.
vec2 layer(float h0, float mu, float low, float high) {
  if (abs(mu) < 1e-5) return h0 > low && h0 < high ? vec2(0.0, 1e9) : vec2(1.0, 0.0);
  float a = (low - h0) / mu;
  float b = (high - h0) / mu;
  return vec2(max(min(a, b), 0.0), max(a, b));
}

struct March {
  vec3 light;      // light sent to the eye so far
  float through;   // what is let through so far
  float far;       // distance of it all, weighted by what it hides
  float hidden;
};

void marchWisps(vec3 eye, vec3 v, vec2 span, float dither, float c, inout March m) {
  span.y = min(span.y, 24000.0);
  if (span.y <= span.x) return;
  vec3 ice = ATM_SUN_E * atmSun(0.5 * (WISP_LOW + WISP_HIGH)) * (0.085 + 0.6 * hg(c, 0.5)) + ATM_MULTIPLE * 1.9;
  // Steps that grow with distance: short where the threads are seen, long where they are a veil.
  float t = span.x;
  // Never so long that a ray goes through the depth of a bundle without seeing it.
  float most = 30.0 / max(abs(v.y), 1e-3);
  float step_ = min(9.0 + 0.026 * t, most);
  t += dither * step_;
  for (int i = 0; i < 190; i++) {
    if (t >= span.y || m.through < 0.02) break;
    float d = wisp(eye + v * t, t, step_);
    if (d > 0.002) {
      float fade = 1.0 - smoothstep(12000.0, 24000.0, t);
      float pass = exp(-d * fade * SIGMA_WISP * step_);
      float share = m.through * (1.0 - pass);
      m.light += ice * share;
      m.far += t * share;
      m.hidden += share;
      m.through *= pass;
    }
    t += step_;
    step_ = min(9.0 + 0.026 * t, most);
  }
}

void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  float axis = length(vDir);
  vec3 v = vDir / axis;
  // The scene ends the ray. Vdir is one metre along the camera's axis.
  float scene = axisDistance(uv) * axis;
  float c = dot(v, uSunDir);
  float dither = pattern(gl_FragCoord.xy);
  vec2 high = layer(uEye.y, v.y, WISP_LOW, WISP_HIGH);
  high.y = min(high.y, scene);
  March m = March(vec3(0.0), 1.0, 0.0, 0.0);
  marchWisps(uEye, v, high, dither, c, m);
  if (m.hidden < 0.001) {
    gl_FragColor = vec4(0.0);
    return;
  }
  // The air between the eye and the cloud.
  float at = m.far / m.hidden;
  vec3 through;
  vec3 air = atmScatter(max(uEye.y, 1.0), v, at, 8, through);
  float alpha = 1.0 - m.through;
  gl_FragColor = vec4(min(m.light * through + air * m.hidden, vec3(6.0e3)), alpha) * uShare;
}
`;

const COMPOSITE_FRAGMENT = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform sampler2D tWisps;
uniform vec2 uSize;     // of the half-size picture, px
uniform vec2 uFullSize;
${DEPTH_GLSL}
void main() {
  vec2 uv = gl_FragCoord.xy / uFullSize;
  float here = axisDistance(uv);
  vec2 at = uv * uSize - 0.5;
  vec2 base = floor(at);
  vec2 f = at - base;
  // The nine nearest half-size pixels, each weighted by its distance on the screen and by whether the scene behind it is as far as it is here.
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int j = -1; j <= 2; j++) {
    for (int i = -1; i <= 2; i++) {
      vec2 cell = base + vec2(float(i), float(j));
      vec2 p = (cell + 0.5) / uSize;
      vec2 away = abs(cell - at);
      float w = max(0.0, 1.6 - away.x) * max(0.0, 1.6 - away.y);
      if (w <= 0.0) continue;
      float there = axisDistance(p);
      float ratio = abs(there - here) / max(min(there, here), 0.5);
      w *= 1.0 / (0.02 + ratio * ratio * 40.0);
      sum += textureLod(tWisps, p, 0.0) * w;
      total += w;
    }
  }
  gl_FragColor = total > 0.0 ? sum / total : vec4(0.0);
}
`;

export interface Wisps {
  /** Laid over the scene once the wisps are marched: a screen-filling triangle, on the layer of what is drawn after the solid scene */
  readonly overlay: Mesh;
  /** The size of the whole picture, px. */
  resize(width: number, height: number): void;
  /** Marches the wisps for a frame, with the depth of the solid scene; nothing where none is seen from that height. */
  march(renderer: WebGLRenderer, camera: PerspectiveCamera, depth: DepthTexture, reversed: boolean): void;
  /** Places the wisps: the origin of the frame the GPU draws in, and the eye in that frame. */
  update(origin: V3, eye: V3): void;
  /** Compiles the march and sends its noise and its target to the GPU now, so that none of it stops the picture the first time the wisps are seen, high in a climb. */
  compile(renderer: WebGLRenderer, camera: PerspectiveCamera): void;
  dispose(): void;
}

export function createWisps(sunDir: V3): Wisps {
  const noise = new Data3DTexture(wispNoise(), NOISE_SIZE, NOISE_SIZE, NOISE_SIZE);
  noise.format = RGBAFormat;
  noise.type = UnsignedByteType;
  noise.wrapS = RepeatWrapping;
  noise.wrapT = RepeatWrapping;
  noise.wrapR = RepeatWrapping;
  noise.minFilter = LinearFilter;
  noise.magFilter = LinearFilter;
  noise.colorSpace = NoColorSpace;
  noise.unpackAlignment = 1;
  noise.needsUpdate = true;
  const target = new WebGLRenderTarget(4, 4, { type: HalfFloatType, format: RGBAFormat, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false, stencilBuffer: false, generateMipmaps: false });
  const lens = { value: new Vector3(0.5, 1.2e6, 1) };
  const depthUniform = { value: null as DepthTexture | null };
  const uniforms = {
    uSize: { value: new Vector2(4, 4) },
    uEye: { value: new Vector3() },
    uSunDir: { value: new Vector3(...sunDir) },
    uShare: { value: 0 },
    uNoise: { value: noise },
    tDepth: depthUniform,
    uLens: lens,
  };
  const material = new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms, depthTest: false, depthWrite: false });
  const triangle = new BufferGeometry();
  triangle.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const pass = new Mesh(triangle, material);
  pass.frustumCulled = false;
  pass.layers.enableAll();
  const scene = new Scene();
  scene.add(pass);
  const overlayUniforms = { tWisps: { value: target.texture }, uSize: uniforms.uSize, uFullSize: { value: new Vector2(8, 8) }, tDepth: depthUniform, uLens: lens };
  const overlayMaterial = new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: COMPOSITE_FRAGMENT, uniforms: overlayUniforms, transparent: true, depthTest: false, depthWrite: false, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor });
  const overlay = new Mesh(triangle, overlayMaterial);
  overlay.frustumCulled = false;
  overlay.renderOrder = -900;
  return {
    overlay,
    resize(width, height) {
      const w = Math.max(1, Math.ceil(width / 2));
      const h = Math.max(1, Math.ceil(height / 2));
      target.setSize(w, h);
      uniforms.uSize.value.set(w, h);
      overlayUniforms.uFullSize.value.set(width, height);
    },
    march(renderer, camera, depth, reversed) {
      if (!overlay.visible) return;
      depthUniform.value = depth;
      lens.value.set(camera.near, camera.far, reversed ? 1 : 0);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
    },
    compile(renderer, camera) {
      renderer.compile(scene, camera);
      renderer.initTexture(noise);
      renderer.initRenderTarget(target);
    },
    update(origin, eye) {
      uniforms.uEye.value.set(...seenFrom(origin, eye));
      uniforms.uShare.value = wispShare(uniforms.uEye.value.y);
      overlay.visible = uniforms.uShare.value > 0;
    },
    dispose() {
      noise.dispose();
      target.dispose();
      triangle.dispose();
      material.dispose();
      overlayMaterial.dispose();
    },
  };
}
