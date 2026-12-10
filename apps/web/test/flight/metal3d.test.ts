/**
 * Brief 009, piece 2: the wing and the body are the same metal. What can be
 * checked without a GPU: that the metal is as metallic as it was, that the
 * sheet is bent by tenths of a degree and not more, that the wide lobe has
 * somewhere to go in this version of three, and that what the metal mirrors
 * below the horizon is the ground.
 */

import { ShaderChunk } from "three";
import { describe, expect, it } from "vitest";
import { BARE_METALNESS, HAZE, LOBE_LINES } from "../../src/flight/view3d/aircraft/model.ts";
import { PANEL_ROUGHNESS, RELIEF } from "../../src/flight/view3d/aircraft/paint.ts";
import { sunDirection } from "../../src/flight/view3d/stage.ts";
import { GROUND_ALBEDO, groundRadiance, scatter, reach, skyIrradiance, skyRadiance } from "../../src/flight/view3d/world/atmosphere.ts";
import type { V3 } from "../../src/flight/view3d/pose.ts";

describe("the metal", () => {
  it("is as metallic as in brief 008, and its panels as rough", () => {
    expect(BARE_METALNESS).toBe(0.88);
    expect(PANEL_ROUGHNESS).toEqual([0.25, 0.45]);
    expect(HAZE.most).toBeLessThan(1);
  });

  it("is bent by tenths of a degree, not crumpled", () => {
    for (const deg of [RELIEF.bulgeDeg, RELIEF.tiltDeg, RELIEF.waveDeg]) expect(deg).toBeLessThanOrEqual(1);
  });

  it("has somewhere to put its wide lobe in this version of three", () => {
    expect(ShaderChunk.lights_physical_pars_fragment).toContain(LOBE_LINES.direct);
    expect(ShaderChunk.lights_fragment_maps).toContain(LOBE_LINES.indirect);
    expect(ShaderChunk.roughnessmap_fragment).toContain("texelRoughness");
  });
});

describe("what the metal mirrors", () => {
  const sun = sunDirection();
  const skyE = skyIrradiance(0, sun);
  /** What the environment map holds in a direction: the same integral as the shader of the sky (sky.ts). */
  const mirrored = (h: number, v: V3): V3 => {
    const s = scatter(h, v, sun, reach(h, v[1]), 16);
    if (v[1] >= 0) return s.light;
    const g = groundRadiance(sun, skyE);
    return [0, 1, 2].map((i) => s.light[i]! + s.through[i]! * g[i]!) as unknown as V3;
  };

  it("below the horizon is the valley floor, warm, and not a sky that goes on", () => {
    for (const h of [2, 1500]) {
      for (const deg of [-20, -45, -80]) {
        const a = (deg * Math.PI) / 180;
        const down = mirrored(h, [Math.cos(a), Math.sin(a), 0]);
        const up = skyRadiance(h, [Math.cos(a), -Math.sin(a), 0], sun);
        // Redder than blue below, bluer than red above.
        expect(down[0] / down[2]).toBeGreaterThan(1);
        expect(up[2] / up[0]).toBeGreaterThan(1);
      }
    }
    // Straight down from low: what the ground itself sends, and nothing else.
    const g = groundRadiance(sun, skyE);
    const under = mirrored(2, [0, -1, 0]);
    for (let i = 0; i < 3; i++) expect(Math.abs(under[i]! / g[i]! - 1)).toBeLessThan(0.02);
    expect(GROUND_ALBEDO[0]).toBeGreaterThan(GROUND_ALBEDO[2]);
  });
});
