/**
 * The invented range of brief 008: flat for real wherever the model flies,
 * with ranges that start no nearer than 15 km to each side of the route.
 */

import { describe, expect, it } from "vitest";
import { sunDirection } from "../../src/flight/view3d/stage.ts";
import { VALLEY_HALF_WIDTH_M } from "../../src/flight/view3d/world/layout.ts";
import { TERRAIN_CELL_M, TERRAIN_HALF_WIDTH_M, TERRAIN_PERIOD_M, bakeTerrain, terrainHeight } from "../../src/flight/view3d/world/terrain.ts";

describe("the relief of the test range", () => {
  it("is exactly flat on the valley floor, for any distance along the route", () => {
    for (let x = -80000; x <= 400000; x += 1373) {
      for (const z of [0, 1, -1, 22.5, -330, 5000, -9000, 15000, -15000, VALLEY_HALF_WIDTH_M, -VALLEY_HALF_WIDTH_M]) {
        expect(terrainHeight(x, z)).toBe(0);
      }
    }
  });

  it("keeps the ranges at least 15 km from the route's axis, and makes them 1000 to 2500 m tall", () => {
    let nearest = Number.POSITIVE_INFINITY;
    const tallest = { left: 0, right: 0 };
    for (let x = 0; x < TERRAIN_PERIOD_M; x += 512) {
      for (let z = 14000; z < 120000; z += 256) {
        for (const side of [1, -1]) {
          const h = terrainHeight(x, side * z);
          expect(h).toBeGreaterThanOrEqual(0);
          if (h > 150 && z < nearest) nearest = z;
          if (side > 0) tallest.right = Math.max(tallest.right, h);
          else tallest.left = Math.max(tallest.left, h);
        }
      }
    }
    console.log(`terrain: ground above 150 m starts ${nearest} m from the axis; tallest crest ${tallest.left.toFixed(0)} m on the left, ${tallest.right.toFixed(0)} m on the right`);
    expect(nearest).toBeGreaterThanOrEqual(15000);
    for (const t of [tallest.left, tallest.right]) {
      expect(t).toBeGreaterThan(1000);
      expect(t).toBeLessThanOrEqual(2500);
    }
  }, 20000); // nearly half a million samples: on a busy machine it takes longer than the default 5 s

  it("repeats along the route at its period and nowhere before", () => {
    for (const [x, z] of [
      [1234, 30000],
      [50000, -45000],
      [130000.5, 71000],
    ] as const) {
      expect(terrainHeight(x + TERRAIN_PERIOD_M, z)).toBeCloseTo(terrainHeight(x, z), 6);
      expect(Math.abs(terrainHeight(x + TERRAIN_PERIOD_M / 2, z) - terrainHeight(x, z))).toBeGreaterThan(1);
    }
  });

  it("bakes to a grid that holds the same heights, with the ranges' shade", () => {
    const started = Date.now();
    const bake = bakeTerrain(sunDirection(), 2 * TERRAIN_CELL_M);
    console.log(`terrain: baked ${bake.nx} x ${bake.nz} cells of ${bake.cell_m} m in ${Date.now() - started} ms; highest ${bake.highest_m.toFixed(0)} m`);
    let shaded = 0;
    let land = 0;
    for (let j = 0; j < bake.nz; j += 7) {
      const z = -TERRAIN_HALF_WIDTH_M + (j + 0.5) * bake.cell_m;
      for (let i = 0; i < bake.nx; i += 11) {
        const o = (j * bake.nx + i) * 4;
        expect(bake.data[o]).toBeCloseTo(terrainHeight(i * bake.cell_m, z), 2);
        expect(bake.data[o + 1]).toBeGreaterThanOrEqual(0);
        expect(bake.data[o + 1]).toBeLessThanOrEqual(1);
        if (bake.data[o]! > 300) {
          land++;
          if (bake.data[o + 1]! < 0.5) shaded++;
        }
      }
    }
    // The sun is 30 deg up: some slopes are in shade, most are not.
    expect(shaded).toBeGreaterThan(0);
    expect(shaded / land).toBeLessThan(0.4);
  });
});
