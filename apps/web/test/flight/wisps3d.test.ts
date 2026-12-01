/**
 * Brief 009, check 7, for the clouds that stayed: the wisps of the cruising
 * height. They stand still in the world, they are between 9 and 11 km, and
 * they cover less than 15 percent. They are thin ice and throw no shadow; the
 * cumulus, which did, were taken out after two reviews (docs/cp/009.md).
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { wrap, type V3 } from "../../src/flight/view3d/pose.ts";
import { NOISE_SIZE, SIGMA_WISP, WISPS, WISPS_SEEN_FROM, WISP_FIELD_M, fieldPlace, seenFrom, wispAt, wispNoise, wispShare } from "../../src/flight/view3d/world/wispField.ts";

describe("check 7: the wisps", () => {
  it("cover less than 15 percent of the ground, seen from straight above", () => {
    // A column counts if it takes more than a tenth of the light that crosses it straight up: thinner than that it is not seen.
    let hit = 0;
    let all = 0;
    const step = 50;
    for (let x = 0; x < 65536; x += 811) {
      for (let z = -16384; z < 16384; z += 809) {
        let depth = 0;
        for (let y = WISPS.from_m + step / 2; y < WISPS.to_m; y += step) depth += wispAt([x, y, z]) * SIGMA_WISP * step;
        all++;
        if (1 - Math.exp(-depth) > 0.1) hit++;
      }
    }
    console.log(`check 7: the wisps cover ${((100 * hit) / all).toFixed(1)} % of the ground seen from straight above, over ${all} columns`);
    expect(hit / all).toBeLessThan(0.15);
    expect(hit / all).toBeGreaterThan(0.005);
  }, 30000);

  it("are between 9 and 11 km and nowhere else, and are drawn by the rule that is checked here", () => {
    expect([WISPS.from_m, WISPS.to_m]).toEqual([9000, 11000]);
    let most = 0;
    for (let x = 0; x < 40000; x += 37) {
      expect(wispAt([x, 8999, 4000])).toBe(0);
      expect(wispAt([x, 11001, 4000])).toBe(0);
      most = Math.max(most, wispAt([x, 10000, 4000]));
    }
    expect(most).toBeGreaterThan(0.1);
    // The shader takes its numbers from the same table.
    const shader = readFileSync(new URL("../../src/flight/view3d/world/wisps.ts", import.meta.url), "utf8");
    for (const said of ["BUNDLE.wide[0]", "BUNDLE.deep[0]", "BUNDLE.lift", "BUNDLE.sway", "BUNDLE.slant", "BUNDLE.lean", "BUNDLE.ends[0]", "WISPS.share", "WISPS.from_m", "g(SIGMA_WISP)"]) expect(shader).toContain(said);
  });

  it("stand still in the world: the same place gives the same wisp, however the frame's origin moves and however late it is", () => {
    const wisp: V3 = [40306, 10246, -931];
    const there = fieldPlace(wisp[0], wisp[2]);
    for (const x of [0, 137.31, 25000.5, 60000.123, -8000]) {
      for (const z of [0, -163.4, 911.7]) {
        const origin: V3 = [x, 512, z];
        const eye: V3 = [12.5, 3, -40];
        const seen = seenFrom(origin, eye);
        expect(seen[1]).toBe(515);
        expect(wrap(seen[0] + (wisp[0] - origin[0] - eye[0]), WISP_FIELD_M)).toBeCloseTo(there[0], 6);
        expect(wrap(seen[2] + (wisp[2] - origin[2] - eye[2]), WISP_FIELD_M)).toBeCloseTo(there[1], 6);
      }
    }
    for (const x of [1234, 42065, 9491]) {
      expect(wispAt([x + WISP_FIELD_M, 10000, 77])).toBeCloseTo(wispAt([x, 10000, 77]), 9);
      expect(wispAt([x, 10000, 77 - WISP_FIELD_M])).toBeCloseTo(wispAt([x, 10000, 77]), 9);
    }
    // Nothing the shader is given is a time.
    const shader = readFileSync(new URL("../../src/flight/view3d/world/wisps.ts", import.meta.url), "utf8");
    expect(shader).not.toMatch(/uniform float u?[Tt]ime/);
  });

  it("stand to both sides of the route and never near it: the aircraft, which cannot turn, goes between two rows", () => {
    let nearest = Number.POSITIVE_INFINITY;
    for (let x = -20000; x < 90000; x += 230)
      for (let z = -4000; z <= 4000; z += 125)
        for (let y = 9150; y < 10900; y += 125) if (wispAt([x, y, z]) > 0.02) nearest = Math.min(nearest, Math.abs(z));
    console.log(`check 7: the nearest a wisp comes to the route is ${nearest} m`);
    expect(nearest).toBeGreaterThan(1200);
    expect(nearest).toBeLessThan(4000);
  }, 60000);

  it("are not seen from below, where the sky has its cirrus, and are seen whole from the cruising height", () => {
    expect(wispShare(0)).toBe(0);
    expect(wispShare(WISPS_SEEN_FROM[0])).toBe(0);
    expect(wispShare(WISPS_SEEN_FROM[1])).toBe(1);
    expect(wispShare(10000)).toBe(1);
    let last = 0;
    for (let h = 0; h <= 12000; h += 100) {
      expect(wispShare(h)).toBeGreaterThanOrEqual(last);
      last = wispShare(h);
    }
  });

  it("are made of noise that repeats and fills its range", () => {
    const n = wispNoise();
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
