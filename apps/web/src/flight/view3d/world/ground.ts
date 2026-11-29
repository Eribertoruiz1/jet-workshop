/**
 * The ground: one flat surface painted by one shader.
 *
 * The runways and their markings are painted by the same shader that paints
 * the desert, on the same surface. There is no second layer of geometry lying
 * on the asphalt, so nothing can flicker against it at any height or
 * distance, and the markings have exact edges at any angle because they are
 * computed per pixel, not read from a texture (brief 008, "Trampas
 * conocidas": coplanar geometry flickers, textures blur at grazing angles).
 *
 * Coordinates: the shader works in the frame the GPU draws in (origin at the
 * aircraft). Positions along a runway are measured from that runway's
 * threshold, which reaches the shader already shifted in 64-bit numbers, so
 * the markings are as sharp at 60 km as at zero.
 */

import { BufferAttribute, BufferGeometry, Color, FrontSide, Group, Mesh, ShaderMaterial, Vector2, Vector3, Vector4 } from "three";
import { wrap, type V3 } from "../pose.ts";
import { nestedRings } from "./grids.ts";
import type { RunwayBox } from "./layout.ts";

/** Runways the shader can paint. */
export const MAX_RUNWAYS = 4;

const VERTEX = /* glsl */ `
varying vec3 vPos;
void main() {
  vec4 p = modelMatrix * vec4(position, 1.0);
  vPos = p.xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
precision highp float;
varying vec3 vPos;

uniform vec3 uSunDir;
uniform vec3 uSunColour;
uniform vec3 uSkyColour;
uniform vec3 uDesert;
uniform vec3 uScrub;
uniform vec3 uAsphalt;
uniform vec3 uMarking;
uniform float uDetail;      // 0 switches the procedural detail off (risk test)
uniform vec2 uOriginFine;   // origin modulo FINE_PERIOD, m
uniform vec2 uOriginCoarse; // origin modulo COARSE_PERIOD, m
uniform vec4 uRunway[${MAX_RUNWAYS}]; // x: threshold minus origin, y: length, z: half width, w: 1 if used

const float FINE_PERIOD = 64.0;
const float COARSE_PERIOD = 16384.0;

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

// 1 inside [a, b], with edges one pixel wide.
float band(float x, float a, float b) {
  float w = max(fwidth(x), 1e-6);
  return clamp((x - a) / w + 0.5, 0.0, 1.0) * clamp((b - x) / w + 0.5, 0.0, 1.0);
}

void main() {
  vec2 fine = vPos.xz + uOriginFine;
  vec2 coarse = vPos.xz + uOriginCoarse;
  float dist = length(vPos);

  // Placeholder desert: three scales of value noise, each faded out before it aliases.
  float px = max(fwidth(vPos.x), fwidth(vPos.z));
  float grain = noise(fine * 24.0) * (1.0 - smoothstep(0.01, 0.04, px));
  float patchy = noise(fine * 0.75) * (1.0 - smoothstep(0.3, 1.2, px));
  float broad = noise(coarse / 180.0);
  vec3 albedo = mix(uDesert, uScrub, uDetail * (0.35 * broad + 0.15 * patchy));
  albedo *= 0.9 + 0.2 * grain * uDetail;

  for (int i = 0; i < ${MAX_RUNWAYS}; i++) {
    vec4 r = uRunway[i];
    if (r.w < 0.5) continue;
    float along = vPos.x - r.x;
    float across = vPos.z;
    float on = band(along, 0.0, r.y) * band(across, -r.z, r.z);
    if (on <= 0.0) continue;
    vec3 surface = uAsphalt * (0.92 + uDetail * 0.16 * noise(fine * 3.0) * (1.0 - smoothstep(0.1, 0.4, px)));
    // Placeholder markings: centre line, threshold bars and side stripes.
    float dash = band(mod(along, 50.0), 0.0, 30.0) * band(along, 90.0, r.y - 90.0) * band(abs(across), 0.0, 0.45);
    float bars = band(along, 6.0, 51.0) * band(mod(abs(across) - 1.75, 3.6), 0.0, 1.8) * band(abs(across), 1.75, r.z - 2.0);
    float barsFar = band(r.y - along, 6.0, 51.0) * band(mod(abs(across) - 1.75, 3.6), 0.0, 1.8) * band(abs(across), 1.75, r.z - 2.0);
    float side = band(abs(across), r.z - 1.4, r.z - 0.5);
    float paint = max(max(dash, max(bars, barsFar)), side);
    surface = mix(surface, uMarking, paint);
    albedo = mix(albedo, surface, on);
  }

  float sun = max(uSunDir.y, 0.0);
  vec3 colour = albedo * (uSunColour * sun + uSkyColour) / 3.14159265;
  // Placeholder haze towards the sky colour.
  float haze = 1.0 - exp(-dist / 60000.0);
  colour = mix(colour, uSkyColour * 0.9, haze);
  gl_FragColor = vec4(colour, 1.0);
}
`;

export interface GroundColours {
  readonly desert: string;
  readonly scrub: string;
  readonly asphalt: string;
  readonly marking: string;
}

export interface Ground {
  readonly object: Group;
  readonly material: ShaderMaterial;
  /** Places the ground for a frame: the origin of the frame the GPU draws in, in world metres. */
  update(origin: V3): void;
  dispose(): void;
}

export function createGround(runways: readonly RunwayBox[], colours: GroundColours, sunDir: V3, plain = false): Ground {
  if (runways.length > MAX_RUNWAYS) throw new RangeError(`the ground paints at most ${MAX_RUNWAYS} runways`);
  const runwayUniform = Array.from({ length: MAX_RUNWAYS }, () => new Vector4(0, 0, 0, 0));
  const material = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    side: FrontSide,
    uniforms: {
      uSunDir: { value: new Vector3(...sunDir) },
      uSunColour: { value: new Color(1, 1, 1) },
      uSkyColour: { value: new Color(0.5, 0.7, 1) },
      uDesert: { value: new Color(colours.desert) },
      uScrub: { value: new Color(colours.scrub) },
      uAsphalt: { value: new Color(colours.asphalt) },
      uMarking: { value: new Color(colours.marking) },
      uDetail: { value: plain ? 0 : 1 },
      uOriginFine: { value: new Vector2() },
      uOriginCoarse: { value: new Vector2() },
      uRunway: { value: runwayUniform },
    },
  });
  const object = new Group();
  const geometries: BufferGeometry[] = [];
  // 512 m of 16 m cells around the aircraft, then twelve doublings: the last ring reaches 1000 km.
  for (const level of nestedRings(256, 32, 13)) {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(level.grid.positions, 3));
    g.setIndex(new BufferAttribute(level.grid.indices, 1));
    geometries.push(g);
    const mesh = new Mesh(g, material);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    object.add(mesh);
  }
  return {
    object,
    material,
    update(origin) {
      // The rings stay under the aircraft; only the height of the origin moves them.
      object.position.set(0, -origin[1], 0);
      object.updateMatrixWorld(true);
      (material.uniforms.uOriginFine!.value as Vector2).set(wrap(origin[0], 64), wrap(origin[2], 64));
      (material.uniforms.uOriginCoarse!.value as Vector2).set(wrap(origin[0], 16384), wrap(origin[2], 16384));
      runways.forEach((r, i) => runwayUniform[i]!.set(r.start_m - origin[0], r.length_m, r.halfWidth_m, 1));
    },
    dispose() {
      for (const g of geometries) g.dispose();
      material.dispose();
    },
  };
}
