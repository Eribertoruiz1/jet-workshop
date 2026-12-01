/**
 * The clouds, drawn (brief 009, piece 1): a ray is marched through the layer
 * of cumulus and through the layer of wisps, at half the picture's size, and
 * the result is laid over the scene by its depth. Where the clouds are is
 * `cloudField.ts`; nothing here moves them.
 *
 * They are lit by the same sun, the same sky and the same valley floor as
 * everything else, and seen through the same air (atmosphere.ts). Light
 * scattered many times inside a cloud is not followed: it is three passes of
 * the light scattered once, each let through more easily than the one before
 * (the usual approximation), set by eye. Drawing.
 */

import {
  AddEquation,
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  Data3DTexture,
  DataTexture,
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
import { wrap, type V3 } from "../pose.ts";
import { ATMOSPHERE_GLSL, skyIrradiance } from "./atmosphere.ts";
import { BASE_CODE, CLOUD_FIELD_M, COLUMN_FLOOR, CUMULUS, DEPTH_CODE_M, DOME, NOISE_SIZE, WISPS, cloudField, cloudNoise } from "./cloudField.ts";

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
uniform vec3 uSkyE;
uniform sampler2D uField;
uniform highp sampler3D uNoise;
${ATMOSPHERE_GLSL}
${DEPTH_GLSL}

const float FIELD = ${g(CLOUD_FIELD_M)};
const float FAR = 85000.0;
const float CUMULUS_LOW = ${g(CUMULUS.baseMin_m)};
const float CUMULUS_HIGH = ${g(CUMULUS.baseMax_m + CUMULUS.tallest_m)};
const float WISP_LOW = ${g(WISPS.from_m)};
const float WISP_HIGH = ${g(WISPS.to_m)};
// Extinction inside a cumulus and inside a wisp, 1/m. Set by eye.
const float SIGMA = 0.045;
const float SIGMA_WISP = 0.0046;

float pattern(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}
float hg(float c, float k) {
  return 0.0795775 * (1.0 - k * k) / pow(1.0 + k * k - 2.0 * k * c, 1.5);
}

// How much cumulus there is at a point, 0 to 1: the dome of the field, worn away by noise. Never more than the dome.
// \`hollow\` is 0 on the heaps and 1 in the creases between them.
float cumulus(vec3 p, bool fine, out float hollow) {
  hollow = 0.5;
  vec4 w = textureLod(uField, p.xz / FIELD, 0.0);
  if (w.r <= ${g(COLUMN_FLOOR)}) return 0.0;
  float base = ${g(BASE_CODE.from_m)} + ${g(BASE_CODE.span_m)} * w.b;
  float h = (p.y - base) / max(${g(DEPTH_CODE_M)} * w.g, 1.0);
  if (h <= 0.0 || h >= 1.0) return 0.0;
  float s = w.r - pow(h, ${g(DOME)});
  if (s <= 0.0) return 0.0;
  // How full it may be here: full in the middle, less towards its sides and its top; its base is flat, and starts over a few metres.
  float full = clamp(1.3 * s + 0.08, 0.0, 1.0) * smoothstep(0.0, 0.07, h);
  // What the noise leaves of it: heaps upon heaps.
  float n = textureLod(uNoise, p / 1024.0, 0.0).r;
  n = mix(n, textureLod(uNoise, p / 2048.0 + 0.5, 0.0).r, 0.45);
  float d = (n - (1.0 - full)) / max(full, 0.06);
  if (d <= 0.0) return 0.0;
  hollow = 1.0 - n;
  if (fine) {
    vec4 f = textureLod(uNoise, p / 256.0 + 0.37, 0.0);
    // Wisps at the base, curls above.
    float curl = mix(f.g, 1.0 - f.g, smoothstep(0.0, 0.2, h));
    d = (d - 0.34 * (1.0 - d) * curl) / 0.8;
    d -= 0.08 * textureLod(uNoise, p / 64.0 + 0.11, 0.0).a * (1.0 - clamp(d, 0.0, 1.0));
    hollow = 0.55 * hollow + 0.45 * curl;
  }
  return clamp(d * 3.0, 0.0, 1.0);
}

vec4 hash4(vec2 c) {
  vec4 q = fract(vec4(c.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  q += dot(q, q.wzxy + 33.33);
  return fract((q.xxyz + q.yzzw) * q.zywx);
}

// How much wisp there is at a point, 0 to 1: bundles of threads drawn out across the route, a few hundred metres wide and a hundred
// deep, one at most in each cell of the air and clear air between, so that what is gone through is threads and not a fog. Far away the
// threads are left out: smaller than the steps of the march, they would be nothing but grain.
float wisp(vec3 p, float t) {
  vec2 cell = floor(p.xz / vec2(${g(WISPS.cellX_m)}, ${g(WISPS.cellZ_m)}));
  vec4 r = hash4(mod(cell, vec2(${g(CLOUD_FIELD_M / WISPS.cellX_m)}, ${g(CLOUD_FIELD_M / WISPS.cellZ_m)})) + 7.0);
  if (r.w > 0.62) return 0.0;
  vec2 at = p.xz - (cell + 0.5) * vec2(${g(WISPS.cellX_m)}, ${g(WISPS.cellZ_m)});
  float wide = 260.0 + 380.0 * r.x;
  float deep = 45.0 + 60.0 * r.y;
  vec3 slow = textureLod(uNoise, p / vec3(8192.0, 16384.0, 8192.0) + 0.3, 0.0).rgb - 0.5;
  float middle = mix(${g(WISPS.from_m + 350)}, ${g(WISPS.to_m - 350)}, r.z) + 420.0 * slow.y;
  float dx = (at.x - (r.y - 0.5) * 900.0 + 900.0 * slow.x + 0.16 * at.y * (r.x - 0.5)) / wide;
  float dy = (p.y - middle) / deep;
  float body = exp(-dx * dx - dy * dy) * (1.0 - smoothstep(2200.0, 3900.0, abs(at.y)));
  if (body < 0.015) return 0.0;
  vec3 q = p + slow * vec3(500.0, 300.0, 300.0);
  // Drawn out across the route: long fibres, and finer ones the nearer they are.
  float broad = textureLod(uNoise, q / vec3(1024.0, 512.0, 8192.0), 0.0).b;
  float fibre = textureLod(uNoise, q / vec3(512.0, 256.0, 4096.0) + 0.15, 0.0).b;
  float near = 1.0 - smoothstep(1200.0, 6000.0, t);
  float v = 0.45 * broad + 0.55 * fibre;
  if (near > 0.0) {
    float thread = textureLod(uNoise, q / vec3(128.0, 128.0, 2048.0) + 0.4, 0.0).b;
    float fine = textureLod(uNoise, q / vec3(32.0, 64.0, 512.0) + 0.7, 0.0).b;
    v += near * (0.55 * (thread - 0.5) + 0.25 * (fine - 0.5));
  }
  // Thick only in its heart, and torn through even there.
  return body * smoothstep(0.43, 0.74, v + 0.1 * body - 0.03);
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

void marchCumulus(vec3 eye, vec3 v, vec2 span, float dither, float c, inout March m) {
  if (span.y <= span.x) return;
  float t = span.x;
  float step_ = 0.0;
  float phase0 = mix(hg(c, 0.78), hg(c, -0.22), 0.38);
  float phase1 = mix(hg(c, 0.4), hg(c, -0.11), 0.38);
  float phase2 = mix(hg(c, 0.2), hg(c, -0.05), 0.38);
  int left = 0; // short steps still to take
  t += dither * max(60.0, 0.004 * t);
  for (int i = 0; i < 160; i++) {
    if (t >= span.y || m.through < 0.015) break;
    vec3 p = eye + v * t;
    float coarse = max(170.0, 0.011 * t);
    float small = max(28.0, 0.003 * t);
    // Over empty ground the steps are long; into a column, back up one long step and go on in short ones.
    vec4 w = textureLod(uField, p.xz / FIELD, 0.0);
    if (w.r <= ${g(COLUMN_FLOOR)}) {
      if (left > 0) {
        left--;
        t += small;
      } else {
        t += coarse;
      }
      continue;
    }
    if (left == 0) {
      left = 8;
      t = max(span.x, t - coarse * (0.75 + 0.25 * dither));
      continue;
    }
    left = 8;
    float hollow;
    float d = cumulus(p, t < 30000.0, hollow);
    if (d > 0.002) {
      float s = d * SIGMA;
      // How much cloud stands between here and the sun.
      float tau = 0.0;
      float reach = 0.0;
      for (int k = 0; k < 6; k++) {
        float len = 30.0 * pow(1.75, float(k));
        float unused;
        tau += cumulus(p + uSunDir * (reach + 0.5 * len), k < 2 && t < 12000.0, unused) * len;
        reach += len;
      }
      tau *= SIGMA;
      float base = ${g(BASE_CODE.from_m)} + ${g(BASE_CODE.span_m)} * w.b;
      float h = clamp((p.y - base) / max(${g(DEPTH_CODE_M)} * w.g, 1.0), 0.0, 1.0);
      vec3 sun = ATM_SUN_E * atmSun(p.y);
      vec3 lit = sun * (phase0 * exp(-tau) + 0.8 * phase1 * exp(-0.38 * tau) + 0.95 * phase2 * exp(-0.13 * tau) + 0.05 * exp(-0.04 * tau));
      vec3 above = uSkyE / 3.14159265 * (0.3 + 0.5 * h) * mix(vec3(1.0), vec3(1.06, 1.0, 0.92), 0.6);
      vec3 below = ATM_GROUND / 3.14159265 * (ATM_SUN_E * atmSun(0.0) * uSunDir.y + uSkyE) * 0.34 * (1.0 - h);
      // In the creases between the heaps there is less light of every kind.
      float crease = mix(1.12, 0.5, smoothstep(0.2, 0.75, hollow));
      vec3 source = lit * mix(1.0, crease, 0.75) + (above + below) * crease;
      float pass = exp(-s * small);
      float share = m.through * (1.0 - pass);
      m.light += source * share;
      m.far += t * share;
      m.hidden += share;
      m.through *= pass;
    }
    t += small;
  }
}

void marchWisps(vec3 eye, vec3 v, vec2 span, float dither, float c, inout March m) {
  span.y = min(span.y, 24000.0);
  if (span.y <= span.x) return;
  vec3 ice = ATM_SUN_E * atmSun(0.5 * (WISP_LOW + WISP_HIGH)) * (0.085 + 0.6 * hg(c, 0.5)) + ATM_MULTIPLE * 1.9;
  // Steps that grow with distance: short where the threads are seen, long where they are a veil.
  float t = span.x;
  float step_ = 9.0 + 0.035 * t;
  t += dither * step_;
  for (int i = 0; i < 140; i++) {
    if (t >= span.y || m.through < 0.02) break;
    float d = wisp(eye + v * t, t);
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
    step_ = 9.0 + 0.035 * t;
  }
}

void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  float axis = length(vDir);
  vec3 v = vDir / axis;
  // The scene ends the ray. Vdir is one metre along the camera's axis.
  float scene = axisDistance(uv) * axis;
  float end = min(scene, FAR);
  float c = dot(v, uSunDir);
  float dither = pattern(gl_FragCoord.xy);
  vec2 low = layer(uEye.y, v.y, CUMULUS_LOW, CUMULUS_HIGH);
  vec2 high = layer(uEye.y, v.y, WISP_LOW, WISP_HIGH);
  low.y = min(low.y, end);
  high.y = min(high.y, end);
  March m = March(vec3(0.0), 1.0, 0.0, 0.0);
  if (low.x <= high.x) {
    marchCumulus(uEye, v, low, dither, c, m);
    marchWisps(uEye, v, high, dither, c, m);
  } else {
    marchWisps(uEye, v, high, dither, c, m);
    marchCumulus(uEye, v, low, dither, c, m);
  }
  if (m.hidden < 0.001) {
    gl_FragColor = vec4(0.0);
    return;
  }
  // The air between the eye and the cloud.
  float at = m.far / m.hidden;
  vec3 through;
  vec3 air = atmScatter(max(uEye.y, 1.0), v, at, 8, through);
  float alpha = 1.0 - m.through;
  float fade = 1.0 - smoothstep(0.72 * FAR, FAR, at);
  gl_FragColor = vec4(min(m.light * through + air * m.hidden, vec3(6.0e3)), alpha) * fade;
}
`;

const COMPOSITE_FRAGMENT = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform sampler2D tClouds;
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
      sum += textureLod(tClouds, p, 0.0) * w;
      total += w;
    }
  }
  gl_FragColor = total > 0.0 ? sum / total : vec4(0.0);
}
`;

export interface CloudTextures {
  /** The field, for the ground's shadows */
  readonly field: DataTexture;
  dispose(): void;
}

export function createCloudTextures(): CloudTextures {
  const f = cloudField();
  const field = new DataTexture(f.data, f.size, f.size, RGBAFormat, UnsignedByteType);
  field.wrapS = RepeatWrapping;
  field.wrapT = RepeatWrapping;
  field.minFilter = LinearFilter;
  field.magFilter = LinearFilter;
  field.colorSpace = NoColorSpace;
  field.generateMipmaps = false;
  field.needsUpdate = true;
  return { field, dispose: () => field.dispose() };
}

export interface Clouds {
  /** Laid over the scene once the clouds are marched: a screen-filling triangle, on the layer of what is drawn after the solid scene */
  readonly overlay: Mesh;
  /** The size of the whole picture, px. */
  resize(width: number, height: number): void;
  /** Marches the clouds for a frame, with the depth of the solid scene. */
  march(renderer: WebGLRenderer, camera: PerspectiveCamera, depth: DepthTexture, reversed: boolean): void;
  /** Places the clouds: the origin of the frame the GPU draws in, and the eye in that frame. */
  update(origin: V3, eye: V3): void;
  dispose(): void;
}

export function createClouds(sunDir: V3, textures: CloudTextures): Clouds {
  const noise = new Data3DTexture(cloudNoise(), NOISE_SIZE, NOISE_SIZE, NOISE_SIZE);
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
  const skyE = skyIrradiance(0, sunDir);
  const lens = { value: new Vector3(0.5, 1.2e6, 1) };
  const depthUniform = { value: null as DepthTexture | null };
  const uniforms = {
    uSize: { value: new Vector2(4, 4) },
    uEye: { value: new Vector3() },
    uSunDir: { value: new Vector3(...sunDir) },
    uSkyE: { value: new Vector3(...skyE) },
    uField: { value: textures.field },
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
  const overlayUniforms = { tClouds: { value: target.texture }, uSize: uniforms.uSize, uFullSize: { value: new Vector2(8, 8) }, tDepth: depthUniform, uLens: lens };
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
      depthUniform.value = depth;
      lens.value.set(camera.near, camera.far, reversed ? 1 : 0);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
    },
    update(origin, eye) {
      uniforms.uEye.value.set(wrap(origin[0] + eye[0], CLOUD_FIELD_M), origin[1] + eye[1], wrap(origin[2] + eye[2], CLOUD_FIELD_M));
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
