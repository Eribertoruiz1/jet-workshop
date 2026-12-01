/**
 * Brief 009, check 7: the clouds cover less than 15 percent, stand still in
 * the world, and throw their shadow where the sun's direction says.
 */

import { describe, expect, it } from "vitest";
import { wrap, type V3 } from "../../src/flight/view3d/pose.ts";
import { SUN_ELEVATION, sunDirection } from "../../src/flight/view3d/stage.ts";
import { CLOUD_FIELD_M, CUMULUS, NOISE_SIZE, SHADOW, WISPS, cloudField, cloudNoise, cloudShadow, cumulusList, fieldAt, fieldPlace, insideDome, planCover, skyCover, towardsSun } from "../../src/flight/view3d/world/cloudField.ts";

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
    // What the shaders are given is the place of the eye in the field. However the frame's origin moves, a cloud's place in it is the same.
    const cloud: V3 = [40306, 3246, -931];
    for (const origin of [0, 137.31, 25000.5, 60000.123, -8000]) {
      const eye = 12.5;
      const toCloud = cloud[0] - origin - eye;
      expect(wrap(wrap(origin + eye, CLOUD_FIELD_M) + toCloud, CLOUD_FIELD_M)).toBeCloseTo(fieldPlace(cloud[0], cloud[2])[0], 6);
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
