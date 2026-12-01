/**
 * The ground of the test range: the flat valley floor and the ranges beyond
 * it, painted by one shader.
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
 * Geometry: the valley floor is flat rings around the aircraft (grids.ts),
 * cut where the ranges begin. The ranges are grids that take their height
 * from the baked relief (terrain.ts): finer near the aircraft, coarser far
 * away, each moving in whole cells so the crests do not swim.
 *
 * All of it is drawing. The model knows flat ground at height zero and where
 * the runways start and end; the scrub, the gravel, the paint and the ranges
 * are not in it.
 */

import { Box3, BufferAttribute, BufferGeometry, ClampToEdgeWrapping, Color, DataTexture, DataUtils, FrontSide, Group, HalfFloatType, LinearFilter, Mesh, RGBAFormat, RepeatWrapping, ShaderMaterial, Sphere, Vector2, Vector3, Vector4, type Texture } from "three";
import { wrap, type V3 } from "../pose.ts";
import { ATMOSPHERE_GLSL, skyIrradiance } from "./atmosphere.ts";
import { nestedRings, strip } from "./grids.ts";
import { SITE_GLSL, type SiteUniforms } from "./buildings.ts";
import { BASE_CODE, CLOUD_FIELD_M, CUMULUS, DEPTH_CODE_M, SHADOW, fieldPlace } from "./cloudField.ts";
import { APRON, HOLD_Z, MARKINGS, PADS, PAVED_END_M, STANDS, TAXIWAYS, TAXI_LINE_Z, VALLEY_HALF_WIDTH_M, type RunwayBox } from "./layout.ts";
import { HANGARS, MAX_SITE_BOXES, POLES } from "./site.ts";
import { TERRAIN_HALF_WIDTH_M, TERRAIN_PERIOD_M, bakeTerrain } from "./terrain.ts";

const g = (x: number): string => (Number.isInteger(x) ? `${x}.0` : `${x}`);

/** Runways the shader can paint. */
export const MAX_RUNWAYS = 4;
/** Paved rectangles the shader can paint: the apron, its taxiways and the pads of the hangars. The apron is the first. */
export const MAX_PAVED = 8;
/** The middle of the apron, m: its markings are measured from it. */
const APRON_MID = [(APRON.x[0] + APRON.x[1]) / 2, (APRON.z[0] + APRON.z[1]) / 2] as const;
const ax = (x: number): string => g(x - APRON_MID[0]);
const az = (z: number): string => g(z - APRON_MID[1]);
/** Periods of the ground's patterns, m. */
export const FINE_PERIOD_M = 64;
export const MID_PERIOD_M = 4096;
export const MACRO_PERIOD_M = TERRAIN_PERIOD_M;
/** Side of the aircraft's shadow mask, in pixels. */
export const SHADOW_MASK_SIZE = 1024;

/**
 * The grids of the ranges, finest first. Each covers the ground from the
 * valley's edge out to `zTo_m` on both sides and `halfX_m` ahead of and
 * behind the aircraft, less what the finer one covers, and moves along the
 * route in steps of `snap_m`. `detail` scales the fine relief the shader adds
 * to the bake: none where the cells are too large to carry it.
 */
export const SIERRA_LEVELS = [
  { cell_m: 128, halfX_m: 24576, zTo_m: 36864, snap_m: 256, detail: 1 },
  { cell_m: 256, halfX_m: 49152, zTo_m: 65536, snap_m: 1024, detail: 0.6 },
  { cell_m: 1024, halfX_m: 131072, zTo_m: 131072, snap_m: 4096, detail: 0 },
  { cell_m: 4096, halfX_m: 524288, zTo_m: 540672, snap_m: 4096, detail: 0 },
] as const;
/** Each grid is cut into this many pieces along the route, so the ones out of view are not drawn. */
const SIERRA_PIECES = 4;

const COMMON = /* glsl */ `
const float RELIEF_PERIOD = ${g(TERRAIN_PERIOD_M)};
const float RELIEF_HALF = ${g(TERRAIN_HALF_WIDTH_M)};
uniform sampler2D uRelief;
uniform float uReliefCell;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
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
// Where a place on the ground is in the baked relief. \`w\` is metres along the route (any multiple of the period added) and to its right.
vec2 reliefUv(vec2 w) {
  return vec2((w.x + 0.5 * uReliefCell) / RELIEF_PERIOD, (w.y + RELIEF_HALF) / (2.0 * RELIEF_HALF));
}
// Fine relief the bake is too coarse to hold: metres to add to a baked height. None on level ground.
float reliefDetail(vec2 w, float baked) {
  float amp = clamp((baked - 140.0) * 0.07, 0.0, 60.0);
  return amp * ((pnoise(w / 512.0, 512.0) - 0.5) * 1.3 + (pnoise(w / 256.0 + 9.1, 1024.0) - 0.5) * 0.7);
}
`;

const VERTEX = /* glsl */ `
varying vec3 vPos;
uniform float uValleyHalf;
uniform float uOriginZ;
uniform vec2 uMacro;
uniform float uIsRing;        // 1 for the rings of the valley floor
uniform float uReliefDetail;  // how much of the fine relief this grid carries
uniform vec4 uHole;           // from, to along the route (frame the GPU draws in); to, across; 1 if a finer grid covers that
${COMMON}
void main() {
  vec3 p = position;
  // The valley floor ends where the ranges begin: the rings are cut there.
  if (uIsRing > 0.5) p.z = clamp(p.z, -uValleyHalf - uOriginZ, uValleyHalf - uOriginZ);
  vec4 w = modelMatrix * vec4(p, 1.0);
  if (uIsRing < 0.5) {
    vec2 place = vec2(w.x + uMacro.x, w.z + uOriginZ);
    float baked = texture2D(uRelief, reliefUv(place)).r;
    float h = baked + reliefDetail(place, baked) * uReliefDetail;
    // Under a finer grid this one steps out of the way.
    if (uHole.w > 0.5 && w.x > uHole.x && w.x < uHole.y && abs(place.y) < uHole.z) h -= 900.0;
    w.y += h;
    p.y += h;
  }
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
uniform float uValleyHalf;
uniform vec3 uDesert;
uniform vec3 uScrub;
uniform vec3 uRock;
uniform vec3 uAsphalt;
uniform vec3 uMarking;
uniform vec3 uChevron;
uniform float uDetail;      // 0 switches the procedural detail off (risk test)
uniform float uReliefOn;    // 0 where there is no relief to read (risk test)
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
uniform sampler2D uCloudField;
uniform vec2 uCloudOrigin;  // the origin in the clouds' field, m
uniform float uCloudOn;
uniform vec4 uScar;         // the mark a failure leaves: from and to, along the route minus origin and to the right (world)
uniform float uScarWide;    // its half width, m; zero without one
uniform vec3 uBurnt;        // burnt ground: along the route minus origin, to the right, radius

${ATMOSPHERE_GLSL}
${COMMON}
${SITE_GLSL}

const float PI = 3.14159265;
const float PAD = ${g(PAVED_END_M)};

vec3 hash3(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yzz) * q.zyx);
}
// 1 inside [a, b], with edges one pixel wide.
float band(float x, float a, float b) {
  float w = max(fwidth(x), 1e-6);
  return clamp((x - a) / w + 0.5, 0.0, 1.0) * clamp((b - x) / w + 0.5, 0.0, 1.0);
}
// A stripe that repeats every 1 in t and is \`duty\` wide, starting at whole numbers. The repeat's seam is kept in the middle of the gap, where it cannot be seen.
float stripes(float t, float duty) {
  float c = abs(fract(t - 0.5 * duty + 0.5) - 0.5);
  return clamp((0.5 * duty - c) / max(fwidth(t), 1e-6) + 0.5, 0.0, 1.0);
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
      float radius = 0.045 + 0.06 * fract(r.z * 37.0 + r.x);
      float d = length(f - c);
      // A ragged clump, not a disc: its edge is broken by a little noise.
      float ragged = 0.35 * radius * (hash(floor((f - c) * 46.0) + r.xy * 91.0) - 0.5);
      bush = max(bush, there * (1.0 - smoothstep(radius * 0.45, radius, d + ragged)));
      vec2 s = f - c - away * radius * 0.9;
      float along = dot(s, away);
      float across = dot(s, vec2(-away.y, away.x));
      shade = max(shade, there * (1.0 - smoothstep(radius * 0.4, radius * 1.2, length(vec2(along * 0.75, across)))));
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
  float paint = band(along, ${g(MARKINGS.thresholdStart_m)}, ${g(MARKINGS.thresholdStart_m + MARKINGS.thresholdLength_m)})
    * stripes(k, ${g(MARKINGS.thresholdStripe_m / MARKINGS.thresholdPitch_m)}) * band(k, 0.0, ${g(MARKINGS.thresholdStripesPerSide)});
  // Designation: two numerals, read by the aircraft landing on this end.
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
    float w = max(length(vec2(dFdx(d), dFdy(d))), 1e-5);
    paint = max(paint, clamp((inset - d) / w + 0.5, 0.0, 1.0));
  }
  // Aiming point: two blocks.
  paint = max(paint, band(along, ${g(MARKINGS.aimStart_m)}, ${g(MARKINGS.aimStart_m + MARKINGS.aimLength_m)}) * band(a, ${g(MARKINGS.aimInner_m / 2)}, ${g(MARKINGS.aimInner_m / 2 + MARKINGS.aimWidth_m)}));
  // Touchdown zone: groups of bars every 152 m; the group at the aiming point is the aiming point itself.
  float group = floor(along / ${g(MARKINGS.touchdownPitch_m)} + 0.5);
  float bars = group < 0.5 ? 0.0 : group < 1.5 ? 3.0 : group < 2.5 ? 0.0 : group < 4.5 ? 2.0 : group < 6.5 ? 1.0 : 0.0;
  float ga = along - group * ${g(MARKINGS.touchdownPitch_m)};
  float kb = (a - ${g(MARKINGS.aimInner_m / 2)}) / ${g(MARKINGS.touchdownBar_m + MARKINGS.touchdownGap_m)};
  paint = max(paint, band(ga, 0.0, ${g(MARKINGS.touchdownLength_m)}) * stripes(kb, ${g(MARKINGS.touchdownBar_m / (MARKINGS.touchdownBar_m + MARKINGS.touchdownGap_m))}) * band(kb, 0.0, bars));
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
  return 0.9 * textureLod(uShadowMask, uv, log2(max(penumbra / texel, 1.6))).r;
}

// How much of the sun the cumulus take from a point: the column of cloud the light came through (the same rule as cloudShadow in
// cloudField.ts), with a ragged edge.
float cloudShade(vec2 at, float height, vec2 mid) {
  if (uCloudOn < 0.5 || height > ${g(CUMULUS.baseMin_m)}) return 0.0;
  vec2 lean = uSunDir.xz / uSunDir.y;
  vec4 w = textureLod(uCloudField, (at + lean * (${g((CUMULUS.baseMin_m + CUMULUS.baseMax_m) / 2)} - height)) / ${g(CLOUD_FIELD_M)}, 0.0);
  float level = ${g(BASE_CODE.from_m)} + ${g(BASE_CODE.span_m)} * w.b + ${g(SHADOW.into)} * ${g(DEPTH_CODE_M)} * w.g;
  float column = textureLod(uCloudField, (at + lean * (level - height)) / ${g(CLOUD_FIELD_M)}, 0.0).r;
  if (column < 0.06) return 0.0;
  float ragged = (pnoise(mid / 256.0 + 3.0, 16.0) - 0.5) * 0.4 + (pnoise(mid / 64.0 + 9.0, 64.0) - 0.5) * 0.2;
  return ${g(SHADOW.most)} * smoothstep(${g(SHADOW.from)}, ${g(SHADOW.to)}, column + ragged * smoothstep(0.1, 0.35, column));
}

// Shadow of the buildings of the nearest site on the ground (x), and how much of the sky they hide there (y). Each box throws the shadow
// of its outline seen from the sun; the edge widens with the distance to what throws it, and is never thinner than a pixel.
vec2 siteShade(vec3 p, float px) {
  if (uSite.w <= 0.0 || distance(p.xz, uSite.xz) > uSite.w) return vec2(0.0);
  vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), uSunDir));
  vec3 u = cross(uSunDir, r);
  // Across the sun's rays every box is a six-sided outline; its sides lie along the same three directions for all of them.
  mat3x2 axes = mat3x2(vec2(r.x, u.x), vec2(r.y, u.y), vec2(r.z, u.z));
  vec2 n0 = normalize(vec2(-axes[0].y, axes[0].x));
  vec2 n1 = normalize(vec2(-axes[1].y, axes[1].x));
  vec2 n2 = normalize(vec2(-axes[2].y, axes[2].x));
  vec3 k0 = abs(n0 * axes);
  vec3 k1 = abs(n1 * axes);
  vec3 k2 = abs(n2 * axes);
  vec2 here = vec2(dot(p, r), dot(p, u));
  float shade = 0.0;
  float hidden = 0.0;
  for (int i = 0; i < ${MAX_SITE_BOXES}; i++) {
    if (i >= uBoxCount) break;
    vec3 c = uBoxCentre[i];
    vec3 h = uBoxHalf[i];
    vec2 q = here - vec2(dot(c, r), dot(c, u));
    float d = max(abs(dot(n0, q)) - dot(k0, h), max(abs(dot(n1, q)) - dot(k1, h), abs(dot(n2, q)) - dot(k2, h)));
    float soft = max(0.00465 * max(-dot(p - c, uSunDir), 0.0), 0.6 * px) + 0.01;
    shade = max(shade, 1.0 - smoothstep(-soft, soft, d));
    vec2 e = max(abs(p.xz - c.xz) - h.xz, 0.0);
    hidden = max(hidden, step(c.y - h.y + uOriginY, 0.5) * 0.5 * exp(-length(e) / 1.8));
  }
  return vec2(shade, hidden);
}

// What is painted on the apron and its taxiways: x, yellow; y, white; z, how much darker tyres and oil have left it. \`a\` is metres from
// the apron's middle: along the route, and to its right.
vec3 apronPaint(vec2 a, vec2 fine, vec2 mid, float px) {
  float w = max(px, 0.01);
  float yellow = 0.0;
  float white = 0.0;
  // The taxi line: along the apron, and round into both taxiways up to the runway's edge.
  vec2 hw = vec2(${g((TAXIWAYS[1]!.x[0] + TAXIWAYS[1]!.x[1] - TAXIWAYS[0]!.x[0] - TAXIWAYS[0]!.x[1]) / 4)}, 120.0);
  vec2 q = abs(a - vec2(0.0, ${az(TAXI_LINE_Z)} + 120.0)) - hw + 26.0;
  float line = abs(length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 26.0);
  float track = line;
  yellow = max(yellow, 1.0 - smoothstep(0.1, 0.1 + w, line));
  // Where an aircraft waits: two full bars on its side, two broken ones on the runway's.
  float hold = a.y - (${az(HOLD_Z)});
  float bars = 1.0 - smoothstep(0.15, 0.15 + w, min(abs(hold + 0.3), abs(hold + 0.9)));
  bars = max(bars, step(0.5, fract(a.x / 1.8)) * (1.0 - smoothstep(0.15, 0.15 + w, min(abs(hold - 0.3), abs(hold - 0.9)))));
  yellow = max(yellow, bars * (1.0 - step(11.0, abs(abs(a.x) - hw.x))));
  // The stands: a line led in from the taxi line, its stop bar, and a broken box.
  // They are evenly spaced: the nearest one is the only one that can be here.
  float k = clamp(floor((a.x - (${ax(STANDS.x[0])})) / ${g(STANDS.x[1] - STANDS.x[0])} + 0.5), 0.0, ${g(STANDS.x.length - 1)});
  vec2 s = a - vec2(${ax(STANDS.x[0])} + ${g(STANDS.x[1] - STANDS.x[0])} * k, ${az(STANDS.z)});
  float top = ${g(TAXI_LINE_Z - STANDS.z)};
  float lead = s.y > -8.0 && s.y < top - 20.0 ? abs(s.x) : 1e3;
  vec2 c = s - vec2(20.0, top - 20.0);
  float bend = c.x < 0.0 && c.y > 0.0 ? abs(length(c) - 20.0) : 1e3;
  float in_ = min(lead, bend);
  track = min(track, in_);
  yellow = max(yellow, 1.0 - smoothstep(0.1, 0.1 + w, in_));
  yellow = max(yellow, (1.0 - smoothstep(0.15, 0.15 + w, abs(s.y + 8.0))) * (1.0 - smoothstep(2.2, 2.2 + w, abs(s.x))));
  vec2 e = abs(s) - 15.0;
  float dash = step(0.4, fract((abs(e.x) < abs(e.y) ? s.x : s.y) / 2.4 + 0.2));
  white = max(white, dash * (1.0 - smoothstep(0.08, 0.08 + w, abs(max(e.x, e.y)))));
  // Oil where engines stand, and what drips from them.
  float spot = exp(-dot(s - vec2(-1.0, -1.5), s - vec2(-1.0, -1.5)) / 14.0);
  float dark = 0.6 * spot * smoothstep(0.35, 0.75, pnoise(fine * 1.5 + 17.0 + k * 9.0, 96.0)) + 0.22 * spot;
  // Lines led to the doors of the hangars.
  ${HANGARS.map((h) => (h.facing === 0 ? `{ float s = a.y > ${az(h.front[1])} && a.y < ${az(STANDS.z - 14)} ? abs(a.x - (${ax(h.front[0])})) : 1e3; track = min(track, s); yellow = max(yellow, 1.0 - smoothstep(0.1, 0.1 + w, s)); }` : `{ float s = a.x < ${ax(h.front[0])} && a.x > ${ax(STANDS.x[STANDS.x.length - 1]! + 40)} ? abs(a.y - (${az(h.front[1])})) : 1e3; track = min(track, s); yellow = max(yellow, 1.0 - smoothstep(0.1, 0.1 + w, s)); }`)).join("\n  ")}
  // Tyres follow the lines, a wheel's width to each side of them.
  float ruts = 1.0 - smoothstep(0.12, 0.42 + w, abs(track - 1.25));
  ruts = max(ruts, 0.7 * (1.0 - smoothstep(0.1, 0.35 + w, track)));
  dark = max(dark, ruts * 0.34 * (0.35 + 0.65 * pnoise(mid / 6.0 + 2.0, 682.0)) * (1.0 - smoothstep(0.6, 3.0, px)));
  float worn = 0.62 + 0.38 * smoothstep(0.25, 0.6, pnoise(fine * 2.0 + 3.0, 128.0));
  return vec3(vec2(yellow, white) * worn, dark);
}

void main() {
  vec2 fine = vPos.xz + uFine;
  vec2 mid = vPos.xz + uMid;
  vec2 macro = vPos.xz + uMacro;
  float worldZ = vPos.z + uOriginZ;
  float height = vPos.y + uOriginY;
  vec3 toFrag = vPos - uCamera;
  float dist = length(toFrag);
  // Size of a pixel on the ground, m: detail smaller than this is replaced by its mean.
  float px = max(length(dFdx(vPos.xz)), length(dFdy(vPos.xz)));
  bool floor_ = abs(worldZ) < uValleyHalf + 300.0;

  // The relief here: height, shade thrown by the ranges, and slopes.
  vec4 relief = vec4(0.0, 1.0, 0.0, 0.0);
  vec2 place = vec2(macro.x, worldZ);
  if (uReliefOn > 0.5 && abs(worldZ) > 0.6 * uValleyHalf) relief = texture2D(uRelief, reliefUv(place));
  vec2 slope = relief.ba;
  if (relief.r > 140.0) {
    float e = 48.0;
    slope += vec2(reliefDetail(place + vec2(e, 0.0), relief.r) - reliefDetail(place - vec2(e, 0.0), relief.r), reliefDetail(place + vec2(0.0, e), relief.r) - reliefDetail(place - vec2(0.0, e), relief.r)) / (2.0 * e);
    // Crags too small for the grid: they only turn the light.
    float crag = clamp((relief.r - 200.0) / 500.0, 0.0, 1.0) * (1.0 - smoothstep(20.0, 160.0, px));
    slope += crag * 0.55 * (vec2(pnoise(mid / 64.0, 64.0), pnoise(mid / 64.0 + 31.7, 64.0)) - 0.5);
    slope += crag * 0.3 * (vec2(pnoise(mid / 16.0 + 5.0, 256.0), pnoise(mid / 16.0 + 47.0, 256.0)) - 0.5);
  }
  vec3 normal = normalize(vec3(-slope.x, 1.0, -slope.y));
  float steep = length(slope);

  // The desert floor.
  float broad = pnoise(macro / 8192.0, 32.0) * 0.6 + pnoise(macro / 2048.0 + 7.3, 128.0) * 0.4;
  float patches = pnoise(mid / 512.0, 8.0) * 0.55 + pnoise(mid / 128.0 + 3.1, 32.0) * 0.3 + pnoise(mid / 32.0 + 9.7, 128.0) * 0.15;
  float density = clamp(0.15 + 0.75 * smoothstep(0.25, 0.75, 0.55 * broad + 0.45 * patches), 0.0, 1.0);
  vec3 soil = uDesert * (0.78 + 0.24 * patches) * mix(vec3(1.05, 1.0, 0.93), vec3(0.95, 1.0, 1.05), broad);
  // Dry washes: pale sand in winding lines that run down from the ranges and along the valley.
  float wind = pnoise(macro / 4096.0 + 3.0, 64.0) + 0.5 * pnoise(mid / 1024.0 + 1.7, 4.0);
  // The main channels run along the valley, braided; side channels come down to them from the ranges.
  float wash = 1.0 - smoothstep(0.0, 0.012 + px / 2200.0, abs(pnoise(vec2(macro.x / 30000.0 + 0.25 * wind, worldZ / 1400.0 + 0.9 * wind), 4096.0) - 0.5));
  float rill = (1.0 - smoothstep(0.0, 0.02 + px / 1400.0, abs(pnoise(vec2(mid.x / 900.0 + wind, worldZ / 7000.0 + 2.0 * wind), 4096.0) - 0.5))) * smoothstep(1500.0, 8000.0, abs(worldZ));
  float sand = clamp(wash + 0.6 * rill, 0.0, 1.0) * uDetail;
  soil = mix(soil, uDesert * vec3(1.16, 1.14, 1.08), 0.6 * sand);
  density *= 1.0 - 0.85 * sand;
  float gravel = pnoise(fine * 16.0, 1024.0) * 0.6 + pnoise(fine * 4.0, 256.0) * 0.4;
  soil *= mix(1.0, 0.82 + 0.36 * gravel, uDetail * (1.0 - smoothstep(0.03, 0.2, px)));
  float stones = step(0.93, pnoise(fine * 8.0 + 31.0, 512.0)) * (1.0 - smoothstep(0.02, 0.09, px));
  soil *= 1.0 - 0.3 * stones * uDetail;
  float fadeBig = 1.0 - smoothstep(0.25, 1.4, px);
  float fadeSmall = 1.0 - smoothstep(0.06, 0.35, px);
  float bush = 0.0;
  float bushShade = 0.0;
  if (floor_ && fadeBig > 0.0) {
    vec2 big = scrub(fine, 4.0, 16.0, density * 0.75);
    vec2 small = scrub(fine + 13.0, 1.0, 64.0, density * 0.4);
    bush = max(big.x * fadeBig, small.x * fadeSmall);
    bushShade = max(big.y * fadeBig, small.y * fadeSmall) * (1.0 - bush);
  }
  // Far away the bushes are too small to see one by one: their mean darkens the ground instead.
  float cover = density * (0.085 * (1.0 - fadeBig) + 0.03 * (1.0 - fadeSmall));
  vec3 scrubColour = uScrub * (0.7 + 0.45 * hash(floor(fine / 4.0)));
  vec3 albedo = soil;
  float shadeOnGround = 0.0;

  // Runways.
  float onRunway = 0.0;
  float strip = 0.0;
  vec3 surface = vec3(0.0);
  if (floor_) {
    // The apron, its taxiways and the pads: the same asphalt, older and paler, laid in slabs. Its edge is broken and the sand comes over it.
    // First which of them this is, with plain arithmetic; then, once, what it looks like.
    vec2 apronPlace = vec2(vPos.x - uPaved[0].x, worldZ - uPaved[0].y);
    if (uPaved[0].z > 0.5 && abs(apronPlace.x) < ${g((APRON.x[1] - APRON.x[0]) / 2 + 110)} && abs(apronPlace.y) < ${g((APRON.z[1] - APRON.z[0]) / 2 + 110)}) {
      float skirt = 12.0 * (pnoise(fine / 16.0, 4.0) - 0.5);
      // Pieces of the edge are gone: blocks a metre or two across, and crumbs.
      float crumble = (2.2 * smoothstep(0.5, 0.78, pnoise(fine / 2.0 + 21.0, 32.0)) + 1.0 * (pnoise(fine * 1.5 + 5.0, 96.0) - 0.5) + 3.0 * (pnoise(mid / 16.0 + 31.0, 256.0) - 0.62)) * uDetail;
      float tongues = pnoise(mid / 10.0 + 7.0, 409.0) - 0.45;
      float paved = 0.0;
      float drift = 0.0;
      vec2 q = vec2(0.0);
      for (int i = 0; i < ${MAX_PAVED}; i++) {
        vec4 b = uPaved[i];
        vec2 qi = vec2(vPos.x - b.x, worldZ - b.y);
        float used = step(0.5, b.z);
        vec2 e2 = abs(qi) - b.zw - 30.0;
        strip = max(strip, used * (1.0 - smoothstep(-20.0, 20.0, max(e2.x, e2.y) + skirt)));
        vec2 in2 = b.zw - abs(qi);
        // A taxiway runs on at both ends, into the apron and to the runway: only its sides are edges.
        bool taxiway = i == 1 || i == 2;
        float depth = taxiway ? (in2.y > 0.0 ? in2.x : -1e3) : min(in2.x, in2.y);
        float broke = depth - (i == 0 ? 1.0 : 0.35) * crumble;
        float inside = used * smoothstep(-0.06 - 0.6 * px, 0.06 + 0.6 * px, broke);
        if (inside > 0.0 && (inside > paved || taxiway)) {
          q = qi;
          paved = max(paved, inside);
          drift = mix(drift, 1.0 - smoothstep(0.0, i == 0 ? 11.0 : 3.5, broke + (i == 0 ? 10.0 : 2.5) * tongues), inside);
        }
      }
      if (paved > 0.0) {
        float joint = 1.0 - 0.07 * max(stripes(q.x / 7.5, 0.012), stripes(q.y / 7.5, 0.012));
        // No two slabs alike, a few laid again, and the stains of years of engines and tyres.
        float id = hash(floor(q / 7.5) + 3.0);
        float each = 0.965 + 0.06 * id - 0.16 * step(0.965, id) + 0.1 * step(id, 0.02);
        float stain = 1.0 - 0.09 * smoothstep(0.62, 0.9, pnoise(fine / 2.0 + 40.0, 32.0)) - 0.09 * smoothstep(0.5, 0.85, pnoise(mid / 8.0 + 3.0, 512.0)) - 0.1 * smoothstep(0.55, 0.8, pnoise(mid / 40.0 + 1.0, 102.0));
        float tone = each * stain * (0.9 + 0.2 * pnoise(mid / 32.0 + 11.0, 128.0));
        // Some joints are sealed with tar, unevenly.
        float sealed = smoothstep(0.52, 0.7, pnoise(mid / 11.0 + 50.0, 372.0)) * (1.0 - smoothstep(0.3, 1.2, px));
        float ragged = 0.015 + 0.05 * pnoise(fine * 2.0 + 13.0, 128.0);
        vec2 toJoint = abs(fract(q / 7.5 + 0.5) - 0.5) * 7.5 + 0.06 * (pnoise(fine + 9.0, 64.0) - 0.5);
        tone *= 1.0 - 0.3 * sealed * (1.0 - smoothstep(ragged, ragged + 0.03 + 0.6 * px, min(toJoint.x, toJoint.y))) * min(1.0, 0.12 / max(px, 0.12));
        float grit = 0.92 + 0.16 * pnoise(fine * 8.0 + 5.0, 512.0) * (1.0 - smoothstep(0.05, 0.3, px));
        vec3 slabs = uAsphalt * 1.45 * joint * mix(1.0, tone * grit, uDetail);
        vec3 paint = apronPaint(apronPlace, fine, mid, px);
        slabs *= 1.0 - paint.z * uDetail;
        slabs = mix(slabs, uChevron * 1.1, paint.x * 0.9);
        slabs = mix(slabs, uMarking * 0.9, paint.y * 0.75);
        // Sand drifted over the edge, in tongues.
        slabs = mix(slabs, uDesert * 0.97, 0.8 * drift * (0.55 + 0.45 * pnoise(fine + 2.0, 64.0)) * uDetail);
        surface = slabs;
        onRunway = paved;
      }
    }
    // The runway this is by, if any: first which, then, once, what it looks like. (Painting each in turn made the program
    // take ten seconds to build.)
    vec4 r = vec4(0.0);
    vec2 near = vec2(0.0);
    float e = 1e6;
    for (int i = 0; i < ${MAX_RUNWAYS}; i++) {
      vec4 ri = uRunway[i];
      float a = vPos.x - ri.x;
      float ei = ri.w > 0.5 ? max(max(-a - PAD - 60.0, a - ri.y - PAD - 60.0), abs(worldZ) - ri.z - 45.0) : 1e6;
      if (ei < e) {
        e = ei;
        r = ri;
        near = uRunwayDigits[i];
      }
    }
    if (e < 40.0) {
      float along = vPos.x - r.x;
      float across = worldZ;
      // The graded strip around the runway: bare, compacted ground.
      strip = max(strip, 1.0 - smoothstep(-25.0, 25.0, e + 12.0 * (pnoise(fine / 16.0, 4.0) - 0.5)));
      float wide = band(across, -r.z, r.z);
      float on = band(along, 0.0, r.y) * wide;
      // Paved ends beyond each threshold, with chevrons: pavement an aircraft may stand on, not runway.
      float beyond = max(-along, along - r.y);
      float pad = band(beyond, 0.0, PAD) * wide;
      if (pad > 0.0) {
        float chevron = stripes((beyond - abs(across) + 4.0) / 30.0, 1.3 / 30.0) * band(abs(across), 0.0, r.z - 1.5) * band(beyond, 3.0, PAD - 3.0);
        vec3 padTar = uAsphalt * 1.12 * mix(1.0, 0.9 + 0.2 * pnoise(fine * 4.0, 256.0), uDetail);
        surface = mix(surface, mix(padTar, uChevron, chevron * 0.9), pad);
        onRunway = max(onRunway, pad);
      }
      if (on > 0.0) {
        // Asphalt: paving lanes, joints, patches, and rubber where the wheels come down.
        float lanes = 1.0 - 0.06 * stripes(across / 5.625 + 0.5, 0.03);
        float joints = 1.0 - 0.04 * stripes(along / 22.5, 0.012);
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
        float centre = stripes((along - cl0) / ${g(MARKINGS.centreStripe_m + MARKINGS.centreGap_m)}, ${g(MARKINGS.centreStripe_m / (MARKINGS.centreStripe_m + MARKINGS.centreGap_m))}) * band(along, cl0, r.y - cl0) * band(abs(across), 0.0, ${g(MARKINGS.centreWidth_m / 2)});
        // The far end carries the reciprocal number: 18 more, or 18 less.
        float number = near.x * 10.0 + near.y;
        float reciprocal = number > 18.0 ? number - 18.0 : number + 18.0;
        vec2 far = vec2(floor(reciprocal / 10.0), mod(reciprocal, 10.0));
        // Each half of the runway is painted from its own end.
        bool second = along > 0.5 * r.y;
        float ends = endMarkings(second ? r.y - along : along, second ? -across : across, r.z, second ? far : near);
        float paint = max(max(edge, centre), ends);
        float worn = mix(1.0, 0.78 + 0.22 * pnoise(fine * 2.0 + 3.0, 128.0), uDetail) * (1.0 - 0.5 * rubber * uDetail);
        tar = mix(tar, uMarking * worn, paint);
        surface = mix(surface, tar, on);
        onRunway = max(onRunway, on);
      }
    }
  }
  strip *= uDetail;
  albedo = mix(albedo, uDesert * 0.97 * (0.9 + 0.2 * gravel), strip * 0.6);
  bush *= (1.0 - strip) * uDetail;
  bushShade *= (1.0 - strip) * uDetail;
  cover *= (1.0 - strip) * uDetail;
  albedo = mix(albedo, scrubColour, bush);
  // Where single bushes are too small to draw, the scrub is seen in clumps and patches: they are what streams past at low height.
  float clump = 0.6 * smoothstep(0.5, 0.68, pnoise(mid / 8.0 + 17.0, 512.0)) + 0.4 * smoothstep(0.5, 0.72, pnoise(mid / 32.0 + 5.0, 128.0));
  float clumpSeen = smoothstep(0.2, 1.2, px) * (1.0 - smoothstep(9.0, 36.0, px));
  albedo = mix(albedo, uScrub * 0.8, 0.55 * clump * density * clumpSeen * (1.0 - strip) * uDetail);
  albedo *= 1.0 - 0.3 * cover;
  shadeOnGround = bushShade;

  // The ranges: bare rock on the slopes, in bands, darker where it is steep; gravel in the gullies and on the aprons.
  if (relief.r > 1.0) {
    float rocky = smoothstep(0.07, 0.3, steep) * smoothstep(60.0, 260.0, relief.r);
    float strata = pnoise(vec2(height / 85.0 + 2.5 * pnoise(mid / 1024.0, 4.0), macro.x / 6000.0), 4096.0);
    float tint = pnoise(macro / 3000.0 + 5.0, 64.0);
    vec3 rock = uRock * (0.72 + 0.5 * strata) * mix(vec3(1.08, 0.98, 0.9), vec3(0.92, 0.98, 1.06), tint) * (1.0 - 0.3 * smoothstep(0.5, 1.1, steep));
    albedo = mix(albedo, rock, rocky);
  }
  albedo = mix(albedo, surface, onRunway);
  shadeOnGround *= 1.0 - onRunway;

  // The mark a failure leaves: a furrow where the pieces slid, darker where the crust broke, with the soil it threw to its sides.
  if (uScarWide > 0.0) {
    vec2 p = vec2(vPos.x, worldZ);
    vec2 ab = uScar.zw - uScar.xy;
    float long2 = max(dot(ab, ab), 1e-3);
    float u = clamp(dot(p - uScar.xy, ab) / long2, 0.0, 1.0);
    vec2 to = p - uScar.xy - ab * u;
    float d = length(to);
    float ragged = 0.55 * pnoise(fine / 1.6 + 2.0, 40.0) + 0.3 * pnoise(fine * 2.0 + 9.0, 128.0) + 0.15 * pnoise(fine * 8.0, 512.0);
    float edge = d / (uScarWide * (0.75 + 0.5 * smoothstep(0.0, 0.2, u))) + 0.9 * (ragged - 0.5);
    float gouge = 1.0 - smoothstep(0.45, 0.95, edge);
    float spoil = (1.0 - smoothstep(0.9, 2.6, edge)) * (1.0 - gouge);
    float streak = 0.6 + 0.8 * pnoise(vec2(dot(p, normalize(ab + 1e-4)) * 0.35, dot(p, normalize(vec2(-ab.y, ab.x) + 1e-4)) * 6.0) + 40.0, 4096.0);
    // On the desert the crust breaks and is thrown aside; on asphalt it is only scraped.
    float line = pnoise(vec2(dot(p, normalize(ab + 1e-4)) * 0.05, dot(p, normalize(vec2(-ab.y, ab.x) + 1e-4)) * 9.0) + 90.0, 4096.0);
    vec3 furrow = mix(albedo * 0.5 * streak, albedo * 0.55 + vec3(0.34, 0.335, 0.32) * smoothstep(0.42, 0.8, line) * mix(1.0, streak, 0.4), onRunway);
    albedo = mix(albedo, furrow, gouge * mix(0.9, 0.85, onRunway));
    albedo = mix(albedo, uDesert * (0.72 + 0.5 * ragged), 0.5 * spoil * (1.0 - onRunway));
    float broken = 1.0 - 0.92 * onRunway;
    vec2 side = to / max(d, 1e-3);
    normal = normalize(normal + vec3(side.x, 0.0, side.y) * broken * (0.9 * gouge * smoothstep(0.1, 0.8, edge) - 0.7 * spoil * (1.0 - smoothstep(1.0, 1.8, edge))) + 0.5 * broken * gouge * vec3(ragged - 0.5, 0.0, pnoise(fine * 3.0 + 70.0, 192.0) - 0.5));
    float burnt = 1.0 - smoothstep(0.35, 1.0, distance(p, uBurnt.xy) / max(uBurnt.z, 1e-3) + 0.8 * (ragged - 0.5));
    albedo *= 1.0 - 0.86 * burnt * step(1e-3, uBurnt.z);
    float struck = 1.0 - smoothstep(0.8, 2.2, edge);
    bushShade *= 1.0 - struck;
    shadeOnGround *= 1.0 - struck;
  }

  // Light: the sun, less what the aircraft, the ranges and the scrub block; the sky; and the light the valley floor throws back.
  float shadow = max(floor_ ? aircraftShadow(vPos) : 0.0, 0.45 * shadeOnGround);
  vec2 site = floor_ ? siteShade(vPos, px) : vec2(0.0);
  // The poles throw theirs too: a thin line each, the next pole's starting where they are ${POLES.every_m} m apart.
  if (floor_ && abs(worldZ - ${g(POLES.right_m + 8)}) < 10.0 && px < 1.5) {
    vec2 thrown = -uSunDir.xz / uSunDir.y * ${g(POLES.height)};
    for (int i = 0; i < ${MAX_RUNWAYS}; i++) {
      float along = vPos.x - uRunway[i].x - ${g(POLES.from_m)};
      if (uRunway[i].w < 0.5 || along < 0.0 || along > ${g(POLES.to_m - POLES.from_m + 20)}) continue;
      vec2 p = vec2(along - ${g(POLES.every_m)} * floor(along / ${g(POLES.every_m)}), worldZ - ${g(POLES.right_m)});
      float d = segment(p, vec2(0.0), thrown);
      float wide = 0.13 + 0.004 * length(p);
      shadow = max(shadow, 0.95 * (1.0 - smoothstep(wide - 0.5 * px, wide + 0.5 * px, d)) * min(1.0, 0.26 / max(px, 0.26)));
    }
  }
  shadow = max(shadow, site.x);
  shadow = max(shadow, cloudShade(vPos.xz + uCloudOrigin, height, mid));
  vec3 sunHere = ATM_SUN_E * atmSun(height);
  vec3 sun = sunHere * max(dot(normal, uSunDir), 0.0) * relief.g * (1.0 - shadow);
  vec3 bounce = ATM_GROUND * (ATM_SUN_E * atmSun(0.0) * uSunDir.y + uSkyE) * 0.5 * (1.0 - normal.y);
  // The light of the sky on the ground: half of its blue is taken out. What fills a shadow in the desert is also light
  // scattered many times and thrown back by everything around, which this scene does not compute; without this the shadows
  // come out navy blue. Drawing.
  vec3 skyFill = mix(uSkyE, vec3(dot(uSkyE, vec3(0.3333))), 0.55);
  vec3 colour = albedo / PI * (sun + (skyFill * 0.5 * (1.0 + normal.y) + bounce) * (1.0 - site.y));

  // The air between the eye and the ground.
  vec3 through;
  vec3 air = atmScatter(max(uCamera.y + uOriginY, 1.0), toFrag / max(dist, 1e-3), dist, 10, through);
  gl_FragColor = vec4(colour * through + air, 1.0);
}
`;

export interface GroundColours {
  readonly desert: string;
  readonly scrub: string;
  readonly rock: string;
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

/** The mark a failure leaves on the ground, world metres (failure.ts). */
export interface GroundScar {
  readonly from: readonly [number, number];
  readonly to: readonly [number, number];
  readonly halfWidth_m: number;
  readonly burnt: readonly [number, number, number];
}

export interface GroundOptions {
  /** Switches the procedural detail and the ranges off (risk test: the same view at two places must be the same picture). */
  readonly plain?: boolean;
  /** The buildings whose shadow falls on the ground (buildings.ts) */
  readonly site?: SiteUniforms;
  /** The field of the clouds, for their shadows (clouds.ts) */
  readonly clouds?: Texture;
}

export interface Ground {
  readonly object: Group;
  /** Places the ground for a frame: the origin of the frame the GPU draws in (world metres), the camera in that frame, the aircraft's shadow, and the mark of a failure. */
  update(origin: V3, camera: V3, shadow: GroundShadow | null, scar?: GroundScar | null): void;
  dispose(): void;
}

export function createGround(runways: readonly RunwayBox[], colours: GroundColours, sunDir: V3, options: GroundOptions = {}): Ground {
  if (runways.length > MAX_RUNWAYS) throw new RangeError(`the ground paints at most ${MAX_RUNWAYS} runways`);
  const plain = options.plain === true;
  const runwayUniform = Array.from({ length: MAX_RUNWAYS }, () => new Vector4(0, 0, 0, 0));
  const digitUniform = Array.from({ length: MAX_RUNWAYS }, (_, i) => {
    const n = runways[i]?.designation ?? 0;
    return new Vector2(Math.floor(n / 10), n % 10);
  });
  const paved = [APRON, ...TAXIWAYS, ...PADS];
  if (paved.length > MAX_PAVED) throw new RangeError(`the ground paints at most ${MAX_PAVED} paved rectangles`);
  const pavedUniform = Array.from({ length: MAX_PAVED }, () => new Vector4(0, 0, 0, 0));
  const skyE = skyIrradiance(0, sunDir);

  // The relief, baked once and read by the grids of the ranges and by the shader.
  let relief: DataTexture;
  let reliefCell = 256;
  if (plain) {
    relief = new DataTexture(new Uint16Array([0, DataUtils.toHalfFloat(1), 0, 0]), 1, 1, RGBAFormat, HalfFloatType);
  } else {
    const bake = bakeTerrain(sunDir);
    reliefCell = bake.cell_m;
    const half = new Uint16Array(bake.data.length);
    for (let i = 0; i < half.length; i++) half[i] = DataUtils.toHalfFloat(bake.data[i]!);
    relief = new DataTexture(half, bake.nx, bake.nz, RGBAFormat, HalfFloatType);
  }
  relief.wrapS = RepeatWrapping;
  relief.wrapT = ClampToEdgeWrapping;
  relief.minFilter = LinearFilter;
  relief.magFilter = LinearFilter;
  relief.generateMipmaps = false;
  relief.needsUpdate = true;

  // Uniforms every grid shares: one object each, so one update serves all the materials.
  const shared = {
    uSunDir: { value: new Vector3(...sunDir) },
    uSkyE: { value: new Vector3(...skyE) },
    uCamera: { value: new Vector3() },
    uOriginY: { value: 0 },
    uOriginZ: { value: 0 },
    uValleyHalf: { value: VALLEY_HALF_WIDTH_M },
    uDesert: { value: new Color(colours.desert) },
    uScrub: { value: new Color(colours.scrub) },
    uRock: { value: new Color(colours.rock) },
    uAsphalt: { value: new Color(colours.asphalt) },
    uMarking: { value: new Color(colours.marking) },
    uChevron: { value: new Color("#B49A3C") },
    uDetail: { value: plain ? 0 : 1 },
    uReliefOn: { value: plain ? 0 : 1 },
    uRelief: { value: relief },
    uReliefCell: { value: reliefCell },
    uFine: { value: new Vector2() },
    uMid: { value: new Vector2() },
    uMacro: { value: new Vector2() },
    uRunway: { value: runwayUniform },
    uRunwayDigits: { value: digitUniform },
    uPaved: { value: pavedUniform },
    uShadowMask: { value: null as Texture | null },
    uShadowCentre: { value: new Vector3() },
    uShadowRight: { value: new Vector3(1, 0, 0) },
    uShadowUp: { value: new Vector3(0, 0, 1) },
    uShadowRadius: { value: 1 },
    uShadowOn: { value: 0 },
    uBoxCentre: options.site?.uBoxCentre ?? { value: Array.from({ length: MAX_SITE_BOXES }, () => new Vector3()) },
    uBoxHalf: options.site?.uBoxHalf ?? { value: Array.from({ length: MAX_SITE_BOXES }, () => new Vector3(1, 1, 1)) },
    uBoxCount: options.site?.uBoxCount ?? { value: 0 },
    uSite: options.site?.uSite ?? { value: new Vector4() },
    uCloudField: { value: options.clouds ?? null },
    uCloudOrigin: { value: new Vector2() },
    uCloudOn: { value: options.clouds ? 1 : 0 },
    uScar: { value: new Vector4() },
    uScarWide: { value: 0 },
    uBurnt: { value: new Vector3() },
  };
  const materials: ShaderMaterial[] = [];
  const material = (isRing: boolean, detail: number, hole: Vector4): ShaderMaterial => {
    const m = new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, side: FrontSide, uniforms: { ...shared, uIsRing: { value: isRing ? 1 : 0 }, uReliefDetail: { value: detail }, uHole: { value: hole } } });
    materials.push(m);
    return m;
  };

  const object = new Group();
  const geometries: BufferGeometry[] = [];
  const geometryOf = (positions: Float32Array, indices: Uint32Array): BufferGeometry => {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(positions, 3));
    geometry.setIndex(new BufferAttribute(indices, 1));
    geometries.push(geometry);
    return geometry;
  };

  // The valley floor: 512 m of 16 m cells around the aircraft, then twelve doublings; the last ring reaches 1000 km.
  const rings = new Group();
  object.add(rings);
  const ringMaterial = material(true, 0, new Vector4(0, 0, 0, 0));
  for (const level of nestedRings(256, 32, 13)) {
    const mesh = new Mesh(geometryOf(level.grid.positions, level.grid.indices), ringMaterial);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    rings.add(mesh);
  }

  // The ranges.
  const sierra = SIERRA_LEVELS.map((level) => ({ level, group: new Group(), hole: new Vector4(0, 0, 0, 0), x: 0 }));
  if (!plain) {
    for (const s of sierra) {
      const m = material(false, s.level.detail, s.hole);
      const piece = (2 * s.level.halfX_m) / SIERRA_PIECES;
      for (let k = 0; k < SIERRA_PIECES; k++) {
        const x0 = -s.level.halfX_m + k * piece;
        for (const side of [1, -1] as const) {
          const grid = strip(x0, x0 + piece, VALLEY_HALF_WIDTH_M, s.level.zTo_m, s.level.cell_m, side);
          const geometry = geometryOf(grid.positions, grid.indices);
          const z = side > 0 ? [VALLEY_HALF_WIDTH_M, s.level.zTo_m] : [-s.level.zTo_m, -VALLEY_HALF_WIDTH_M];
          geometry.boundingBox = new Box3(new Vector3(x0, -900, z[0]!), new Vector3(x0 + piece, 3200, z[1]!));
          geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(new Sphere());
          s.group.add(new Mesh(geometry, m));
        }
      }
      object.add(s.group);
    }
  }

  return {
    object,
    update(origin, camera, shadow, scar = null) {
      shared.uScarWide.value = scar?.halfWidth_m ?? 0;
      if (scar) {
        shared.uScar.value.set(scar.from[0] - origin[0], scar.from[1], scar.to[0] - origin[0], scar.to[1]);
        shared.uBurnt.value.set(scar.burnt[0] - origin[0], scar.burnt[1], scar.burnt[2]);
      }
      // The rings stay under the aircraft; only the height of the origin moves them.
      rings.position.set(0, -origin[1], 0);
      shared.uCamera.value.set(camera[0], camera[1], camera[2]);
      shared.uOriginY.value = origin[1];
      shared.uOriginZ.value = origin[2];
      shared.uCloudOrigin.value.set(...fieldPlace(origin[0], origin[2]));
      shared.uFine.value.set(wrap(origin[0], FINE_PERIOD_M), wrap(origin[2], FINE_PERIOD_M));
      shared.uMid.value.set(wrap(origin[0], MID_PERIOD_M), wrap(origin[2], MID_PERIOD_M));
      shared.uMacro.value.set(wrap(origin[0], MACRO_PERIOD_M), wrap(origin[2], MACRO_PERIOD_M));
      runways.forEach((r, i) => runwayUniform[i]!.set(r.start_m - origin[0], r.length_m, r.halfWidth_m, 1));
      paved.forEach((b, i) => pavedUniform[i]!.set((b.x[0] + b.x[1]) / 2 - origin[0], (b.z[0] + b.z[1]) / 2, (b.x[1] - b.x[0]) / 2, (b.z[1] - b.z[0]) / 2));
      // Each grid of the ranges moves in whole steps, and steps aside under the finer one.
      for (let k = 0; k < sierra.length; k++) {
        const s = sierra[k]!;
        s.x = Math.round(origin[0] / s.level.snap_m) * s.level.snap_m;
        s.group.position.set(s.x - origin[0], -origin[1], -origin[2]);
        const finer = sierra[k - 1];
        if (finer) {
          const margin = 2 * s.level.cell_m;
          s.hole.set(finer.x - origin[0] - finer.level.halfX_m + margin, finer.x - origin[0] + finer.level.halfX_m - margin, finer.level.zTo_m - margin, 1);
        }
      }
      object.updateMatrixWorld(true);
      if (shadow) {
        shared.uShadowMask.value = shadow.mask;
        shared.uShadowCentre.value.set(shadow.centre[0], shadow.centre[1], shadow.centre[2]);
        shared.uShadowRight.value.set(shadow.right[0], shadow.right[1], shadow.right[2]);
        shared.uShadowUp.value.set(shadow.up[0], shadow.up[1], shadow.up[2]);
        shared.uShadowRadius.value = shadow.radius_m;
        shared.uShadowOn.value = 1;
      } else {
        shared.uShadowOn.value = 0;
      }
    },
    dispose() {
      for (const geometry of geometries) geometry.dispose();
      for (const m of materials) m.dispose();
      relief.dispose();
    },
  };
}
