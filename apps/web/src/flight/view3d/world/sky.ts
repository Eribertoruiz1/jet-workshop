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
 */

import { BackSide, BufferAttribute, BufferGeometry, Mesh, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, Vector3, type Texture, type WebGLRenderTarget, type WebGLRenderer } from "three";
import type { V3 } from "../pose.ts";
import { ATMOSPHERE_GLSL, SUN_RADIUS, skyIrradiance } from "./atmosphere.ts";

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
${ATMOSPHERE_GLSL}
const float SUN_RADIUS = ${SUN_RADIUS};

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
float fbm(vec2 p) {
  float a = 0.5;
  float s = 0.0;
  for (int i = 0; i < 5; i++) {
    s += a * noise(p);
    p = p * 2.03 + vec2(17.3, 9.1);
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
  }
  gl_FragColor = vec4(min(light, vec3(6.0e4)), 1.0);
}
`;

export interface Sky {
  /** The sky behind the scene. */
  readonly background: Mesh;
  /** The environment map for the height last asked for, or null before the first update. */
  environment(): Texture | null;
  /** Sets the eye's height for the background, and remakes the environment map when the aircraft's height has changed enough. */
  update(eyeHeight_m: number, aircraftHeight_m: number): Texture | null;
  dispose(): void;
}

/** The environment map is remade when the aircraft's height leaves the band it was made for: bands this tall, m. */
export const ENVIRONMENT_BAND_M = 250;

export function createSky(renderer: WebGLRenderer, sun: V3): Sky {
  const skyE = skyIrradiance(0, sun);
  const uniforms = (disc: number): ShaderMaterial["uniforms"] => ({
    uSunDir: { value: new Vector3(sun[0], sun[1], sun[2]) },
    uSkyE: { value: new Vector3(skyE[0], skyE[1], skyE[2]) },
    uHeight: { value: 2 },
    uSunDisc: { value: disc },
  });
  const screenMaterial = new ShaderMaterial({ vertexShader: SCREEN_VERTEX, fragmentShader: FRAGMENT, uniforms: uniforms(1), depthTest: false, depthWrite: false });
  const triangle = new BufferGeometry();
  triangle.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const background = new Mesh(triangle, screenMaterial);
  background.frustumCulled = false;
  background.renderOrder = -1000;

  const domeMaterial = new ShaderMaterial({ vertexShader: DOME_VERTEX, fragmentShader: FRAGMENT, uniforms: uniforms(0), side: BackSide, depthTest: false, depthWrite: false });
  const dome = new Mesh(new SphereGeometry(50, 32, 16), domeMaterial);
  const probe = new Scene();
  probe.add(dome);
  const pmrem = new PMREMGenerator(renderer);
  let target: WebGLRenderTarget | null = null;
  let band = Number.NaN;

  return {
    background,
    environment: () => target?.texture ?? null,
    update(eyeHeight_m, aircraftHeight_m) {
      screenMaterial.uniforms.uHeight!.value = Math.max(eyeHeight_m, 1);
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
