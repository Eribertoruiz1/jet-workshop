/**
 * The sky, drawn from the atmosphere model, and the same sky folded into the
 * map the aircraft's metal reflects.
 *
 * Two uses of one shader:
 * - behind everything, as a triangle that covers the screen;
 * - around a probe at the aircraft's height, to make the environment map
 *   (sky above, the valley floor in haze below). The sun's disc is left out
 *   of that map: the sunlight on the aircraft comes from the scene's one
 *   directional light, and must not be counted twice.
 * Below the horizon the shader draws the valley floor as it looks from far
 * away, so the world has no edge: where the terrain's mesh ends, the same
 * colour goes on.
 *
 * Clouds: a few high cirrus, as one thin layer at 12.5 km, anchored to the
 * ground so the aircraft flies under them. The brief asks for scattered
 * cumulus only if they reach its bar, and for high cirrus otherwise: cumulus
 * are not drawn (a Ticket). The layer is seen from below only: it fades out
 * as the aircraft climbs to it, and it throws no shadow.
 */

import { BackSide, BufferAttribute, BufferGeometry, Mesh, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, Vector2, Vector3, type Texture, type WebGLRenderTarget, type WebGLRenderer } from "three";
import { wrap, type V3 } from "../pose.ts";
import { ATMOSPHERE_GLSL, SUN_RADIUS, skyIrradiance } from "./atmosphere.ts";

/** Height of the cirrus layer, m, and the distance after which its pattern repeats. */
export const CIRRUS_HEIGHT_M = 12500;
export const CLOUD_PERIOD_M = 262144;

const SCREEN_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
  // The ray through this corner of the screen, turned from the camera's axes to the scene's.
  vec3 d = vec3(position.x / projectionMatrix[0][0], position.y / projectionMatrix[1][1], -1.0);
  vDir = transpose(mat3(viewMatrix)) * d;
}
`;

const DOME_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uSunDir;
uniform vec3 uSkyE;      // light the sky gives the ground
uniform float uHeight;   // height of the eye, m
uniform float uSunDisc;  // 1 draws the sun's disc
uniform float uWhiten;   // how much of the sky's colour is taken out (the map the metal reflects)
${ATMOSPHERE_GLSL}
const float SUN_RADIUS = ${SUN_RADIUS};

uniform vec2 uEye;       // the eye over the ground, modulo the clouds' period, m
const float CIRRUS_H = ${CIRRUS_HEIGHT_M}.0;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
// Value noise that repeats every so many cells, so the clouds do not jump when the eye's place wraps.
float pnoise(vec2 p, float period) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  vec2 a = mod(i, period);
  vec2 b = mod(i + 1.0, period);
  return mix(mix(hash(a), hash(vec2(b.x, a.y)), u.x), mix(hash(vec2(a.x, b.y)), hash(b), u.x), u.y);
}
// Five octaves, the first on cells of a given size in metres (stretched four to one along the route).
float wisps(vec2 p, float cell, float seed) {
  float a = 0.5;
  float s = 0.0;
  float period = ${CLOUD_PERIOD_M}.0 / cell;
  vec2 q = p / vec2(cell, cell * 0.25);
  for (int i = 0; i < 7; i++) {
    s += a * pnoise(q + seed, period);
    q *= 2.0;
    period *= 2.0;
    a *= 0.5;
  }
  return s;
}

void main() {
  vec3 v = normalize(vDir);
  float h0 = max(uHeight, 1.0);
  vec3 through;
  vec3 light = atmScatter(h0, v, atmReach(h0, v.y), 16, through);
  if (v.y < -1e-6) {
    vec3 ground = ATM_GROUND / 3.14159265 * (ATM_SUN_E * atmSun(0.0) * uSunDir.y + uSkyE);
    light += through * ground;
  } else {
    float c = dot(v, uSunDir);
    float disc = smoothstep(cos(SUN_RADIUS * 1.06), cos(SUN_RADIUS * 0.94), c);
    light += uSunDisc * disc * through * ATM_SUN_E / 6.79e-5;
    // High cirrus, seen from below.
    float under = CIRRUS_H - h0;
    if (under > 0.0 && v.y > 0.006) {
      float tc = under / v.y;
      vec2 at = uEye + v.xz * tc;
      float streaks = wisps(at + 9000.0 * wisps(at, 32768.0, 3.0), 16384.0, 11.0);
      float patches = pnoise(at / 65536.0 + 5.0, 4.0);
      float cover = smoothstep(0.55, 0.82, streaks) * smoothstep(0.5, 0.72, patches) * smoothstep(3000.0, 6000.0, under);
      vec2 col = atmColumn(h0, v.y, tc);
      vec3 reaches = exp(-(ATM_BETA_R * col.x + ATM_BETA_ME * col.y));
      vec3 ice = ATM_SUN_E * atmSun(CIRRUS_H) * 0.085 + ATM_MULTIPLE * 2.5;
      float a = 0.6 * cover * dot(reaches, vec3(0.3333));
      light = mix(light, light * 0.5 + ice * reaches, a);
    }
  }
  // What metal mirrors of the sky, with part of its blue taken out, as the ground's light of the sky has it taken out (ground.ts): it stands
  // for the light scattered many times and thrown back by the valley, which this scene does not compute. Drawing.
  if (v.y >= -1e-6) light = mix(light, vec3(dot(light, vec3(0.3333))), uWhiten);
  gl_FragColor = vec4(min(light, vec3(6.0e4)), 1.0);
}
`;

export interface Sky {
  /** The sky behind the scene. */
  readonly background: Mesh;
  /** The environment map for the height last asked for, or null before the first update. */
  environment(): Texture | null;
  /** Sets the eye (world metres) for the background, and remakes the environment map when the aircraft's height has changed enough. */
  update(eye: V3, aircraftHeight_m: number): Texture | null;
  dispose(): void;
}

/** How much of the sky's blue is taken out of what the metal mirrors. Set by eye; see the shader. */
export const MIRROR_WHITEN = 0.32;
/** The environment map is remade when the aircraft's height leaves the band it was made for: bands this tall, m. */
export const ENVIRONMENT_BAND_M = 250;

export function createSky(renderer: WebGLRenderer, sun: V3): Sky {
  const skyE = skyIrradiance(0, sun);
  const uniforms = (disc: number, whiten: number): ShaderMaterial["uniforms"] => ({
    uSunDir: { value: new Vector3(sun[0], sun[1], sun[2]) },
    uSkyE: { value: new Vector3(skyE[0], skyE[1], skyE[2]) },
    uHeight: { value: 2 },
    uEye: { value: new Vector2() },
    uSunDisc: { value: disc },
    uWhiten: { value: whiten },
  });
  const screenMaterial = new ShaderMaterial({ vertexShader: SCREEN_VERTEX, fragmentShader: FRAGMENT, uniforms: uniforms(1, 0), depthTest: false, depthWrite: false });
  const triangle = new BufferGeometry();
  triangle.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const background = new Mesh(triangle, screenMaterial);
  background.frustumCulled = false;
  background.renderOrder = -1000;

  const domeMaterial = new ShaderMaterial({ vertexShader: DOME_VERTEX, fragmentShader: FRAGMENT, uniforms: uniforms(0, MIRROR_WHITEN), side: BackSide, depthTest: false, depthWrite: false });
  const dome = new Mesh(new SphereGeometry(50, 32, 16), domeMaterial);
  const probe = new Scene();
  probe.add(dome);
  const pmrem = new PMREMGenerator(renderer);
  let target: WebGLRenderTarget | null = null;
  let band = Number.NaN;

  return {
    background,
    environment: () => target?.texture ?? null,
    update(eye, aircraftHeight_m) {
      screenMaterial.uniforms.uHeight!.value = Math.max(eye[1], 1);
      for (const m of [screenMaterial, domeMaterial]) (m.uniforms.uEye!.value as Vector2).set(wrap(eye[0], CLOUD_PERIOD_M), wrap(eye[2], CLOUD_PERIOD_M));
      const now = Math.round(Math.max(aircraftHeight_m, 0) / ENVIRONMENT_BAND_M);
      if (now !== band) {
        band = now;
        domeMaterial.uniforms.uHeight!.value = Math.max(now * ENVIRONMENT_BAND_M, 2);
        const next = pmrem.fromScene(probe, 0, 1, 200);
        target?.dispose();
        target = next;
      }
      return target?.texture ?? null;
    },
    dispose() {
      target?.dispose();
      pmrem.dispose();
      triangle.dispose();
      dome.geometry.dispose();
      screenMaterial.dispose();
      domeMaterial.dispose();
    },
  };
}
