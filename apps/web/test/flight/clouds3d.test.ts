/**
 * Brief 009, check 7: the clouds cover less than 15 percent, stand still in
 * the world, and throw their shadow where the sun's direction says.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { wrap, type V3 } from "../../src/flight/view3d/pose.ts";
import { SUN_ELEVATION, sunDirection } from "../../src/flight/view3d/stage.ts";
import { CLOUD_FIELD_M, CUMULUS, NOISE_SIZE, SHADOW, WISPS, cloudField, cloudNoise, cloudShadow, cumulusList, fieldAt, fieldPlace, insideDome, mayBeCloud, planCover, seenFrom, skyCover, towardsSun, WARP_BASE_M, WARP_M } from "../../src/flight/view3d/world/cloudField.ts";

const sun = sunDirection();

describe("check 7: the clouds", () => {
  it("cover less than 15 percent, seen from above and from the ground", () => {
    const plan = planCover();
    const seen: number[] = [];
    for (let x = -20000; x <= 80000; x += 10000) seen.push(skyCover(x, 0));
    console.log(`check 7: cloud cover from above ${(100 * plan).toFixed(1)} %; of the sky from the route, every 10 km: ${seen.map((s) => (100 * s).toFixed(1)).join(", ")} %`);
    expect(plan).toBeGreaterThan(0.005);
    expect(plan).toBeLessThan(0.15);
    for (const s of seen) expect(s).toBeLessThan(0.15);
  });

  it("has one of its clouds on the route: the aircraft of the measured flight goes through it", () => {
    let along = 0;
    for (let x = 23000; x < 28000; x += 10) if (insideDome([x, 3494, 0])) along += 10;
    console.log(`check 7: at 3494 m, the height the scripted flight goes by at, the route is inside a cumulus over ${along} m`);
    expect(along).toBeGreaterThan(500);
  });

  it("have their bases between 2500 and 3500 m, and the wisps are between 9 and 11 km", () => {
    const clouds = cumulusList();
    expect(clouds.length).toBeGreaterThan(50);
    for (const c of clouds) {
      expect(c.base_m).toBeGreaterThanOrEqual(CUMULUS.baseMin_m);
      expect(c.base_m).toBeLessThanOrEqual(CUMULUS.baseMax_m);
      expect(c.depth_m).toBeGreaterThan(0);
      expect(c.depth_m).toBeLessThanOrEqual(CUMULUS.tallest_m);
    }
    expect([CUMULUS.baseMin_m, CUMULUS.baseMax_m, WISPS.from_m, WISPS.to_m]).toEqual([2500, 3500, 9000, 11000]);
  });

  it("stand still in the world: the same place gives the same cloud, whatever the aircraft does and however late it is", () => {
    // The field is made once, from a fixed seed, and takes no time.
    expect(cloudField()).toBe(cloudField());
    expect(cumulusList()).toEqual(cumulusList());
    // What the clouds' shader is given of the eye, and the ground's of its origin. However the frame's origin moves, what they add to it to
    // reach a cloud leads to the same place of the field.
    const cloud: V3 = [40306, 3246, -931];
    const there = fieldPlace(cloud[0], cloud[2]);
    for (const x of [0, 137.31, 25000.5, 60000.123, -8000]) {
      for (const z of [0, -163.4, 911.7]) {
        const origin: V3 = [x, 512, z];
        const eye: V3 = [12.5, 3, -40];
        const seen = seenFrom(origin, eye);
        expect(seen[1]).toBe(515);
        expect(wrap(seen[0] + (cloud[0] - origin[0] - eye[0]), CLOUD_FIELD_M)).toBeCloseTo(there[0], 6);
        expect(wrap(seen[2] + (cloud[2] - origin[2] - eye[2]), CLOUD_FIELD_M)).toBeCloseTo(there[1], 6);
        const ground = fieldPlace(origin[0], origin[2]);
        expect(wrap(ground[0] + (cloud[0] - origin[0]), CLOUD_FIELD_M)).toBeCloseTo(there[0], 6);
        expect(wrap(ground[1] + (cloud[2] - origin[2]), CLOUD_FIELD_M)).toBeCloseTo(there[1], 6);
      }
    }
    // And it repeats exactly at its period.
    for (const [x, z] of [
      [1234, -567],
      [42065, 2169],
      [9491, -2125],
    ] as const) {
      expect(fieldAt(x + CLOUD_FIELD_M, z)).toEqual(fieldAt(x, z));
      expect(fieldAt(x, z - CLOUD_FIELD_M)).toEqual(fieldAt(x, z));
    }
  });

  it("are where the list says: full in their middle, nothing beyond their heaps", () => {
    for (const c of cumulusList()) {
      const f = fieldAt(c.x, c.z);
      expect(f.column).toBeGreaterThan(0.3);
      expect(Math.abs(f.base_m - c.base_m)).toBeLessThan(12);
      expect(insideDome([c.x, c.base_m + 0.2 * c.depth_m, c.z])).toBe(true);
      expect(insideDome([c.x, c.base_m - 30, c.z])).toBe(false);
      expect(insideDome([c.x, c.base_m + c.depth_m + 30, c.z])).toBe(false);
    }
  });

  it("may be drawn only where their dome is, or as far from it as the drawing moves their outlines", () => {
    const fragment = readFileSync(new URL("../../src/flight/view3d/world/clouds.ts", import.meta.url), "utf8");
    // The shader moves a place by WARP_M at most (each axis by its share), and a base by 24 m and 16 m.
    expect(fragment).toContain("Math.floor(WARP_M / Math.SQRT2)");
    expect(fragment).toContain("+ 24.0 * w.a;");
    expect(fragment).toContain("base += 16.0 * clamp(");
    expect(24 + 16).toBeLessThanOrEqual(WARP_BASE_M);
    for (const c of cumulusList().slice(0, 30)) {
      const up = c.base_m + 0.2 * c.depth_m;
      expect(mayBeCloud([c.x, up, c.z])).toBe(true);
      // Out along the route until the dome ends: cloud may still be drawn a little farther, and not farther than that.
      let edge = 0;
      for (let d = 0; d < 9000; d += 20) if (insideDome([c.x + d, up, c.z])) edge = d;
      expect(mayBeCloud([c.x + edge + 0.5 * WARP_M, up, c.z])).toBe(true);
    }
    let outside = 0;
    for (let x = 0; x < CLOUD_FIELD_M; x += 4099) if (!mayBeCloud([x, 3200, 0.37 * x])) outside++;
    expect(outside).toBeGreaterThan(20);
  });

  it("throw their shadow where the sun's direction says: ahead of them and to the right, as far as their height asks", () => {
    let checked = 0;
    let offBelow = 0;
    for (const c of cumulusList()) {
      const level = c.base_m + SHADOW.into * c.depth_m;
      // The ground the middle of the cloud hides from the sun.
      const ground: V3 = [c.x - (sun[0] / sun[1]) * level, 0, c.z - (sun[2] / sun[1]) * level];
      // Along the sun's direction it is the cloud again.
      const back = towardsSun(ground, level, sun);
      expect(back[0]).toBeCloseTo(c.x, 6);
      expect(back[2]).toBeCloseTo(c.z, 6);
      if (fieldAt(c.x, c.z).column < 0.6) continue;
      expect(cloudShadow(ground, sun)).toBeGreaterThan(0.5 * SHADOW.most);
      checked++;
      // Not straight below it, unless another cloud's falls there.
      if (cloudShadow([c.x, 0, c.z], sun) < 0.01) offBelow++;
    }
    console.log(`check 7: ${checked} clouds checked; the shadow of one at 3000 m falls ${((3000 * Math.cos(SUN_ELEVATION)) / Math.sin(SUN_ELEVATION)).toFixed(0)} m away from under it; ${offBelow} of them have the sun straight below`);
    expect(checked).toBeGreaterThan(50);
    expect(offBelow / checked).toBeGreaterThan(0.8);
    // Away from the sun: ahead along the route and to its right.
    const c = cumulusList()[0]!;
    expect(c.x - (sun[0] / sun[1]) * c.base_m).toBeGreaterThan(c.x);
    expect(c.z - (sun[2] / sun[1]) * c.base_m).toBeGreaterThan(c.z);
  });

  it("shade nothing above them", () => {
    for (const c of cumulusList().slice(0, 40)) {
      expect(cloudShadow([c.x, c.base_m + c.depth_m + 400, c.z], sun)).toBe(0);
      expect(cloudShadow([c.x, 10000, c.z], sun)).toBe(0);
    }
  });

  it("are worn by noise that repeats and fills its range", () => {
    const n = cloudNoise();
    expect(n.length).toBe(NOISE_SIZE ** 3 * 4);
    for (let c = 0; c < 4; c++) {
      let lo = 255;
      let hi = 0;
      for (let i = c; i < n.length; i += 4) {
        lo = Math.min(lo, n[i]!);
        hi = Math.max(hi, n[i]!);
      }
      expect(lo).toBeLessThan(90);
      expect(hi).toBeGreaterThan(190);
    }
  });
});
