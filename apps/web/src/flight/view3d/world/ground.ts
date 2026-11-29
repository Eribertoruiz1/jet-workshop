/**
 * The valley floor: one flat surface painted by one shader.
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
 * the markings are as sharp at 60 km as at zero. The desert's patterns are
 * anchored to the ground through the origin taken modulo each pattern's
 * period, also in 64-bit numbers, and every pattern repeats exactly at its
 * period, so nothing jumps when the origin crosses one.
 *
 * All of it is drawing. The model knows flat ground at height zero and where
 * the runways start and end; the scrub, the gravel and the paint are not in it.
 */

import { BufferAttribute, BufferGeometry, Color, FrontSide, Group, Mesh, ShaderMaterial, Vector2, Vector3, Vector4, type Texture } from "three";
import { wrap, type V3 } from "../pose.ts";
import { ATMOSPHERE_GLSL, skyIrradiance } from "./atmosphere.ts";
import { nestedRings } from "./grids.ts";
import { APRON, MARKINGS, PAVED_END_M, TAXIWAYS, VALLEY_HALF_WIDTH_M, type RunwayBox } from "./layout.ts";

/** Runways the shader can paint. */
export const MAX_RUNWAYS = 4;
/** Periods of the ground's patterns, m. */
export const FINE_PERIOD_M = 64;
export const MID_PERIOD_M = 4096;
export const MACRO_PERIOD_M = 262144;
/** Paved rectangles the shader can paint: the apron and its taxiways. */
export const MAX_PAVED = 4;
/** Side of the aircraft's shadow mask, in pixels. */
export const SHADOW_MASK_SIZE = 512;

const g = (x: number): string => (Number.isInteger(x) ? `${x}.0` : `${x}`);

const VERTEX = /* glsl */ `
varying vec3 vPos;
uniform float uValleyHalf;
uniform float uOriginZ;
void main() {
  vec3 p = position;
  // The valley floor ends where the ranges begin: the rings are cut there.
  p.z = clamp(p.z, -uValleyHalf - uOriginZ, uValleyHalf - uOriginZ);
  vec4 w = modelMatrix * vec4(p, 1.0);
  vPos = w.xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
precision highp float;
varying vec3 vPos;

uniform vec3 uSunDir;
uniform vec3 uSkyE;
uniform vec3 uCamera;       // camera, in the frame the GPU draws in
uniform float uOriginY;     // world height of that frame's origin
uniform float uOriginZ;     // its distance to the right of the route's axis
uniform vec3 uChevron;
uniform vec3 uDesert;
uniform vec3 uScrub;
uniform vec3 uAsphalt;
uniform vec3 uMarking;
uniform float uDetail;      // 0 switches the procedural detail off (risk test)
uniform vec2 uFine;         // origin modulo the fine period
uniform vec2 uMid;
uniform vec2 uMacro;
uniform vec4 uRunway[${MAX_RUNWAYS}];   // x: threshold minus origin, y: length, z: half width, w: 1 if used
uniform vec2 uRunwayDigits[${MAX_RUNWAYS}]; // the two digits painted at the near end, as tens and units; the far end has the reciprocal
uniform vec4 uPaved[${MAX_PAVED}];   // centre along the route minus origin, centre to the right (world), half sizes; all zero if unused
uniform sampler2D uShadowMask;
uniform vec3 uShadowCentre;
uniform vec3 uShadowRight;
uniform vec3 uShadowUp;
uniform float uShadowRadius;
uniform float uShadowOn;

${ATMOSPHERE_GLSL}

const float PI = 3.14159265;
const float PAD = ${g(PAVED_END_M)};

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec3 hash3(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yzz) * q.zyx);
}
// Value noise on a lattice that repeats every \`period\` cells.
float pnoise(vec2 p, float period) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  vec2 a = mod(i, period);
  vec2 b = mod(i + 1.0, period);
  return mix(mix(hash(a), hash(vec2(b.x, a.y)), u.x), mix(hash(vec2(a.x, b.y)), hash(b), u.x), u.y);
}
// 1 inside [a, b], with edges one pixel wide.
float band(float x, float a, float b) {
  float w = max(fwidth(x), 1e-6);
  return clamp((x - a) / w + 0.5, 0.0, 1.0) * clamp((b - x) / w + 0.5, 0.0, 1.0);
}
// Distance from p to the segment a-b.
float segment(vec2 p, vec2 a, vec2 b) {
  vec2 d = b - a;
  return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0));
}

// Low desert scrub: one bush at most per cell, at a fixed place in it. Returns the bush and the shadow it throws.
vec2 scrub(vec2 p, float cell, float period, float density) {
  vec2 q = p / cell;
  vec2 base = floor(q);
  vec2 f = q - base;
  vec2 away = -normalize(uSunDir.xz);
  float bush = 0.0;
  float shade = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 o = vec2(float(i), float(j));
      vec3 r = hash3(mod(base + o, period));
      float there = step(r.z, density);
      vec2 c = o + 0.2 + 0.6 * r.xy;
      float radius = 0.055 + 0.085 * fract(r.z * 37.0 + r.x);
      float d = length(f - c);
      bush = max(bush, there * (1.0 - smoothstep(radius * 0.55, radius, d + 0.03 * sin(atan(f.y - c.y, f.x - c.x) * 5.0 + r.x * 40.0))));
      vec2 s = f - c - away * radius * 1.25;
      float along = dot(s, away);
      float across = dot(s, vec2(-away.y, away.x));
      shade = max(shade, there * (1.0 - smoothstep(radius * 0.7, radius * 1.15, length(vec2(along * 0.7, across)))));
    }
  }
  return vec2(bush, shade);
}

// One runway digit, as strokes: distance in metres to the nearest stroke. p is in metres inside the digit's box (width, height).
float digitStrokes(int d, vec2 p, vec2 size) {
  float w = size.x;
  float h = size.y;
  float m = h * 0.5;
  if (d == 0) {
    vec2 q = abs(p - 0.5 * size) - (0.5 * size - vec2(0.9));
    return abs(length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.9);
  }
  if (d == 2) return min(min(segment(p, vec2(0.0, h), vec2(w, h)), segment(p, vec2(w, h), vec2(w, m))), min(segment(p, vec2(w, m), vec2(0.0, 0.0)), segment(p, vec2(0.0), vec2(w, 0.0))));
  if (d == 5) return min(min(segment(p, vec2(w, h), vec2(0.0, h)), segment(p, vec2(0.0, h), vec2(0.0, m))), min(min(segment(p, vec2(0.0, m), vec2(w, m)), segment(p, vec2(w, m), vec2(w, 0.0))), segment(p, vec2(w, 0.0), vec2(0.0))));
  if (d == 7) return min(segment(p, vec2(0.0, h), vec2(w, h)), segment(p, vec2(w, h), vec2(0.3 * w, 0.0)));
  if (d == 1) return segment(p, vec2(0.5 * w, h), vec2(0.5 * w, 0.0));
  return 1e3;
}

// Paint of one end of a runway. \`along\` is measured from that end's threshold, \`across\` to the right of an aircraft landing on it.
float endMarkings(float along, float across, float halfWidth, vec2 digits) {
  float a = abs(across);
  // Threshold: twelve stripes, with a double gap about the centre line.
  float k = (a - ${g(MARKINGS.thresholdCentreGap_m / 2)}) / ${g(MARKINGS.thresholdPitch_m)};
  float stripes = band(along, ${g(MARKINGS.thresholdStart_m)}, ${g(MARKINGS.thresholdStart_m + MARKINGS.thresholdLength_m)})
    * band(fract(k) * ${g(MARKINGS.thresholdPitch_m)}, 0.0, ${g(MARKINGS.thresholdStripe_m)}) * band(k, 0.0, ${g(MARKINGS.thresholdStripesPerSide)});
  // Designation: two numerals, read by the aircraft landing on this end.
  float paint = stripes;
  vec2 size = vec2(${g(MARKINGS.numeralWidth_m)}, ${g(MARKINGS.numeralHeight_m)});
  float n0 = ${g(MARKINGS.thresholdStart_m + MARKINGS.thresholdLength_m + MARKINGS.numeralGap_m)};
  if (along > n0 - 2.0 && along < n0 + size.y + 2.0 && a < size.x + 4.0) {
    float pitch = size.x + ${g(MARKINGS.numeralSpacing_m)};
    // Strokes across the runway are twice as thick as strokes along it: the box is halved along the runway and the strokes kept round.
    vec2 half2 = vec2(size.x, size.y * 0.5);
    vec2 pl = vec2(across + 0.5 * pitch + 0.5 * size.x, (along - n0) * 0.5);
    vec2 pr = vec2(across - 0.5 * pitch + 0.5 * size.x, (along - n0) * 0.5);
    float inset = ${g(MARKINGS.numeralStroke_m / 2)};
    float dl = digitStrokes(int(digits.x + 0.5), pl - vec2(inset), half2 - vec2(2.0 * inset));
    float dr = digitStrokes(int(digits.y + 0.5), pr - vec2(inset), half2 - vec2(2.0 * inset));
    float d = min(dl, dr);
    float w = max(fwidth(d), 1e-5);
    paint = max(paint, clamp((inset - d) / w + 0.5, 0.0, 1.0));
  }
  // Aiming point: two blocks.
  paint = max(paint, band(along, ${g(MARKINGS.aimStart_m)}, ${g(MARKINGS.aimStart_m + MARKINGS.aimLength_m)}) * band(a, ${g(MARKINGS.aimInner_m / 2)}, ${g(MARKINGS.aimInner_m / 2 + MARKINGS.aimWidth_m)}));
  // Touchdown zone: groups of bars every 152 m; the group at the aiming point is the aiming point itself.
  float group = floor(along / ${g(MARKINGS.touchdownPitch_m)} + 0.5);
  float bars = group < 0.5 ? 0.0 : group < 1.5 ? 3.0 : group < 2.5 ? 0.0 : group < 4.5 ? 2.0 : group < 6.5 ? 1.0 : 0.0;
  float ga = along - group * ${g(MARKINGS.touchdownPitch_m)};
  float kb = (a - ${g(MARKINGS.aimInner_m / 2)}) / ${g(MARKINGS.touchdownBar_m + MARKINGS.touchdownGap_m)};
  paint = max(paint, band(ga, 0.0, ${g(MARKINGS.touchdownLength_m)}) * band(fract(kb) * ${g(MARKINGS.touchdownBar_m + MARKINGS.touchdownGap_m)}, 0.0, ${g(MARKINGS.touchdownBar_m)}) * band(kb, 0.0, bars));
  return paint;
}

float aircraftShadow(vec3 p) {
  vec3 rel = p - uShadowCentre;
  float behind = -dot(rel, uSunDir);
  if (uShadowOn < 0.5 || behind < 0.0) return 0.0;
  vec2 uv = vec2(dot(rel, uShadowRight), dot(rel, uShadowUp)) / uShadowRadius * 0.5 + 0.5;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
  // The sun is a disc, not a point: the shadow's edge widens with the distance to what casts it, until the shadow is gone.
  float penumbra = behind * 0.0093;
  float texel = 2.0 * uShadowRadius / ${g(SHADOW_MASK_SIZE)};
  return textureLod(uShadowMask, uv, log2(max(penumbra / texel, 1.0))).r;
}

void main() {
  vec2 fine = vPos.xz + uFine;
  vec2 mid = vPos.xz + uMid;
  vec2 macro = vPos.xz + uMacro;
  vec3 toFrag = vPos - uCamera;
  float dist = length(toFrag);
  // Size of a pixel on the ground, m: detail smaller than this is replaced by its mean.
  float px = max(length(dFdx(vPos.xz)), length(dFdy(vPos.xz)));

  // The desert floor.
  float broad = pnoise(macro / 8192.0, 32.0) * 0.6 + pnoise(macro / 2048.0 + 7.3, 128.0) * 0.4;
  float patches = pnoise(mid / 512.0, 8.0) * 0.55 + pnoise(mid / 128.0 + 3.1, 32.0) * 0.3 + pnoise(mid / 32.0 + 9.7, 128.0) * 0.15;
  float density = clamp(0.15 + 0.75 * smoothstep(0.25, 0.75, 0.55 * broad + 0.45 * patches), 0.0, 1.0);
  vec3 soil = uDesert * (0.86 + 0.26 * patches) * mix(vec3(1.05, 1.0, 0.93), vec3(0.95, 1.0, 1.05), broad);
  float gravel = pnoise(fine * 16.0, 1024.0) * 0.6 + pnoise(fine * 4.0, 256.0) * 0.4;
  soil *= mix(1.0, 0.82 + 0.36 * gravel, uDetail * (1.0 - smoothstep(0.03, 0.2, px)));
  float stones = step(0.93, pnoise(fine * 8.0 + 31.0, 512.0)) * (1.0 - smoothstep(0.02, 0.09, px));
  soil *= 1.0 - 0.3 * stones * uDetail;
  vec2 big = scrub(fine, 4.0, 16.0, density * 0.75);
  vec2 small = scrub(fine + 13.0, 1.0, 64.0, density * 0.4);
  float fadeBig = 1.0 - smoothstep(0.25, 1.4, px);
  float fadeSmall = 1.0 - smoothstep(0.06, 0.35, px);
  float bush = max(big.x * fadeBig, small.x * fadeSmall);
  float bushShade = max(big.y * fadeBig, small.y * fadeSmall) * (1.0 - bush);
  // Far away the bushes are too small to see one by one: their mean darkens the ground instead.
  float cover = density * (0.085 * (1.0 - fadeBig) + 0.03 * (1.0 - fadeSmall));
  vec3 scrubColour = uScrub * (0.7 + 0.45 * hash(floor(fine / 4.0)));
  vec3 albedo = soil;
  float shadeOnGround = 0.0;

  // Runways.
  float onRunway = 0.0;
  float strip = 0.0;
  vec3 surface = vec3(0.0);
  // The apron and its taxiways: the same asphalt, older and paler, laid in slabs.
  for (int i = 0; i < ${MAX_PAVED}; i++) {
    vec4 b = uPaved[i];
    vec2 q = vec2(vPos.x - b.x, vPos.z + uOriginZ - b.y);
    float used = step(0.5, b.z);
    float inside = band(q.x, -b.z, b.z) * band(q.y, -b.w, b.w) * used;
    vec2 e2 = abs(q) - b.zw - 30.0;
    strip = max(strip, used * (1.0 - smoothstep(-20.0, 20.0, max(e2.x, e2.y) + 12.0 * (pnoise(fine / 16.0, 4.0) - 0.5))));
    if (inside > 0.0) {
      vec2 slab = vec2(vPos.x - b.x, vPos.z + uOriginZ - b.y) / 7.5;
      float joint = 1.0 - 0.1 * max(band(fract(slab.x), 0.0, 0.012), band(fract(slab.y), 0.0, 0.012));
      float tone = 0.9 + 0.2 * pnoise(mid / 32.0 + 11.0, 128.0);
      float grit = 0.92 + 0.16 * pnoise(fine * 8.0 + 5.0, 512.0) * (1.0 - smoothstep(0.05, 0.3, px));
      vec3 slabs = uAsphalt * 1.5 * joint * mix(1.0, tone * grit, uDetail);
      surface = mix(surface, slabs, inside);
      onRunway = max(onRunway, inside);
    }
  }
  for (int i = 0; i < ${MAX_RUNWAYS}; i++) {
    vec4 r = uRunway[i];
    float along = vPos.x - r.x;
    float across = vPos.z + uOriginZ;
    // The graded strip around the runway: bare, compacted ground.
    float e = max(max(-along - PAD - 60.0, along - r.y - PAD - 60.0), abs(across) - r.z - 45.0);
    strip = max(strip, r.w * (1.0 - smoothstep(-25.0, 25.0, e + 12.0 * (pnoise(fine / 16.0, 4.0) - 0.5))));
    float wide = band(across, -r.z, r.z) * r.w;
    float on = band(along, 0.0, r.y) * wide;
    // Paved ends beyond each threshold, with chevrons: pavement an aircraft may stand on, not runway.
    float beyond = max(-along, along - r.y);
    float pad = band(beyond, 0.0, PAD) * wide;
    if (pad > 0.0) {
      float chevron = band(mod(beyond - abs(across) + 4.0, 30.0), 0.0, 1.3) * band(abs(across), 0.0, r.z - 1.5) * band(beyond, 3.0, PAD - 3.0);
      vec3 padTar = uAsphalt * 1.12 * mix(1.0, 0.9 + 0.2 * pnoise(fine * 4.0, 256.0), uDetail);
      surface = mix(surface, mix(padTar, uChevron, chevron * 0.9), pad);
      onRunway = max(onRunway, pad);
    }
    if (on > 0.0) {
    // Asphalt: paving lanes, joints, patches, and rubber where the wheels come down.
    float lanes = 1.0 - 0.07 * band(fract(across / 5.625 + 0.5), 0.0, 0.012);
    float joints = 1.0 - 0.05 * band(fract(along / 22.5), 0.0, 0.004);
    float grain = 0.9 + 0.2 * (pnoise(fine * 8.0, 512.0) * (1.0 - smoothstep(0.05, 0.3, px)) + 0.5 * smoothstep(0.05, 0.3, px));
    float blotch = 0.9 + 0.2 * pnoise(mid / 32.0 + 5.0, 128.0);
    vec3 tar = uAsphalt * lanes * joints * mix(1.0, grain * blotch, uDetail);
    float fromEnd = min(along, r.y - along);
    float rubber = smoothstep(100.0, 320.0, fromEnd) * (1.0 - smoothstep(700.0, 1100.0, fromEnd)) * (1.0 - smoothstep(4.0, 11.0, abs(across)))
      * (0.35 + 0.65 * pnoise(vec2(across * 1.6, along / 40.0) + 20.0, 4096.0));
    tar *= 1.0 - 0.45 * rubber * uDetail;
    // Markings. Dimensions: FAA AC 150/5340-1M (see layout.ts).
    float edge = band(abs(across), r.z - ${g(MARKINGS.edgeStripe_m)}, r.z);
    float cl0 = ${g(MARKINGS.thresholdStart_m + MARKINGS.thresholdLength_m + MARKINGS.numeralGap_m + MARKINGS.numeralHeight_m + MARKINGS.numeralGap_m)};
    float centre = band(mod(along - cl0, ${g(MARKINGS.centreStripe_m + MARKINGS.centreGap_m)}), 0.0, ${g(MARKINGS.centreStripe_m)}) * band(along, cl0, r.y - cl0) * band(abs(across), 0.0, ${g(MARKINGS.centreWidth_m / 2)});
    vec2 near = uRunwayDigits[i];
    // The far end carries the reciprocal number: 18 more, or 18 less.
    float number = near.x * 10.0 + near.y;
    float reciprocal = number > 18.0 ? number - 18.0 : number + 18.0;
    vec2 far = vec2(floor(reciprocal / 10.0), mod(reciprocal, 10.0));
    float ends = max(endMarkings(along, across, r.z, near), endMarkings(r.y - along, -across, r.z, far));
    float paint = max(max(edge, centre), ends);
    float worn = mix(1.0, 0.78 + 0.22 * pnoise(fine * 2.0 + 3.0, 128.0), uDetail) * (1.0 - 0.5 * rubber * uDetail);
    tar = mix(tar, uMarking * worn, paint);
    surface = mix(surface, tar, on);
    onRunway = max(onRunway, on);
    }
  }
  strip *= uDetail;
  albedo = mix(albedo, uDesert * 1.08 * (0.9 + 0.2 * gravel), strip * 0.85);
  bush *= (1.0 - strip) * uDetail;
  bushShade *= (1.0 - strip) * uDetail;
  cover *= (1.0 - strip) * uDetail;
  albedo = mix(albedo, scrubColour, bush);
  albedo *= 1.0 - 0.55 * cover;
  shadeOnGround = bushShade;
  albedo = mix(albedo, surface, onRunway);
  shadeOnGround *= 1.0 - onRunway;

  // Light: the sun, less what the aircraft and the scrub block, and the sky.
  float shadow = max(aircraftShadow(vPos), 0.6 * shadeOnGround);
  vec3 sun = ATM_SUN_E * atmSun(0.0) * max(uSunDir.y, 0.0) * (1.0 - shadow);
  vec3 colour = albedo / PI * (sun + uSkyE);

  // The air between the eye and the ground.
  vec3 through;
  vec3 air = atmScatter(max(uCamera.y + uOriginY, 1.0), toFrag / max(dist, 1e-3), dist, 6, through);
  gl_FragColor = vec4(colour * through + air, 1.0);
}
`;

export interface GroundColours {
  readonly desert: string;
  readonly scrub: string;
  readonly asphalt: string;
  readonly marking: string;
}

export interface GroundShadow {
  readonly mask: Texture;
  /** Centre of the mask, in the frame the GPU draws in */
  readonly centre: V3;
  readonly right: V3;
  readonly up: V3;
  readonly radius_m: number;
}

export interface Ground {
  readonly object: Group;
  readonly material: ShaderMaterial;
  /** Places the ground for a frame: the origin of the frame the GPU draws in (world metres), the camera in that frame, and the aircraft's shadow. */
  update(origin: V3, camera: V3, shadow: GroundShadow | null): void;
  dispose(): void;
}

export function createGround(runways: readonly RunwayBox[], colours: GroundColours, sunDir: V3, plain = false): Ground {
  if (runways.length > MAX_RUNWAYS) throw new RangeError(`the ground paints at most ${MAX_RUNWAYS} runways`);
  const runwayUniform = Array.from({ length: MAX_RUNWAYS }, () => new Vector4(0, 0, 0, 0));
  const digitUniform = Array.from({ length: MAX_RUNWAYS }, (_, i) => {
    const n = runways[i]?.designation ?? 0;
    return new Vector2(Math.floor(n / 10), n % 10);
  });
  const paved = [APRON, ...TAXIWAYS];
  if (paved.length > MAX_PAVED) throw new RangeError(`the ground paints at most ${MAX_PAVED} paved rectangles`);
  const pavedUniform = Array.from({ length: MAX_PAVED }, () => new Vector4(0, 0, 0, 0));
  const skyE = skyIrradiance(0, sunDir);
  const material = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    side: FrontSide,
    uniforms: {
      uSunDir: { value: new Vector3(...sunDir) },
      uSkyE: { value: new Vector3(...skyE) },
      uCamera: { value: new Vector3() },
      uOriginY: { value: 0 },
      uOriginZ: { value: 0 },
      uChevron: { value: new Color("#B49A3C") },
      uValleyHalf: { value: VALLEY_HALF_WIDTH_M },
      uDesert: { value: new Color(colours.desert) },
      uScrub: { value: new Color(colours.scrub) },
      uAsphalt: { value: new Color(colours.asphalt) },
      uMarking: { value: new Color(colours.marking) },
      uDetail: { value: plain ? 0 : 1 },
      uFine: { value: new Vector2() },
      uMid: { value: new Vector2() },
      uMacro: { value: new Vector2() },
      uRunway: { value: runwayUniform },
      uRunwayDigits: { value: digitUniform },
      uPaved: { value: pavedUniform },
      uShadowMask: { value: null },
      uShadowCentre: { value: new Vector3() },
      uShadowRight: { value: new Vector3(1, 0, 0) },
      uShadowUp: { value: new Vector3(0, 0, 1) },
      uShadowRadius: { value: 1 },
      uShadowOn: { value: 0 },
    },
  });
  const object = new Group();
  const geometries: BufferGeometry[] = [];
  // 512 m of 16 m cells around the aircraft, then twelve doublings: the last ring reaches 1000 km.
  for (const level of nestedRings(256, 32, 13)) {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(level.grid.positions, 3));
    geometry.setIndex(new BufferAttribute(level.grid.indices, 1));
    geometries.push(geometry);
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    object.add(mesh);
  }
  const u = material.uniforms;
  return {
    object,
    material,
    update(origin, camera, shadow) {
      // The rings stay under the aircraft; only the height of the origin moves them.
      object.position.set(0, -origin[1], 0);
      object.updateMatrixWorld(true);
      (u.uCamera!.value as Vector3).set(camera[0], camera[1], camera[2]);
      u.uOriginY!.value = origin[1];
      u.uOriginZ!.value = origin[2];
      (u.uFine!.value as Vector2).set(wrap(origin[0], FINE_PERIOD_M), wrap(origin[2], FINE_PERIOD_M));
      (u.uMid!.value as Vector2).set(wrap(origin[0], MID_PERIOD_M), wrap(origin[2], MID_PERIOD_M));
      (u.uMacro!.value as Vector2).set(wrap(origin[0], MACRO_PERIOD_M), wrap(origin[2], MACRO_PERIOD_M));
      runways.forEach((r, i) => runwayUniform[i]!.set(r.start_m - origin[0], r.length_m, r.halfWidth_m, 1));
      paved.forEach((b, i) => pavedUniform[i]!.set((b.x[0] + b.x[1]) / 2 - origin[0], (b.z[0] + b.z[1]) / 2, (b.x[1] - b.x[0]) / 2, (b.z[1] - b.z[0]) / 2));
      if (shadow) {
        u.uShadowMask!.value = shadow.mask;
        (u.uShadowCentre!.value as Vector3).set(shadow.centre[0], shadow.centre[1], shadow.centre[2]);
        (u.uShadowRight!.value as Vector3).set(shadow.right[0], shadow.right[1], shadow.right[2]);
        (u.uShadowUp!.value as Vector3).set(shadow.up[0], shadow.up[1], shadow.up[2]);
        u.uShadowRadius!.value = shadow.radius_m;
        u.uShadowOn!.value = 1;
      } else {
        u.uShadowOn!.value = 0;
      }
    },
    dispose() {
      for (const geometry of geometries) geometry.dispose();
      material.dispose();
    },
  };
}
