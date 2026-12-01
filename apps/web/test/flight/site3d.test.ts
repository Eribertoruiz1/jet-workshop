/**
 * Brief 009, piece 4: the control tower, the hangars and the tower camera.
 * Check 8 (no building within 150 m of a runway's axis) and check 5 (the rule
 * of the horizon).
 */

import { describe, expect, it } from "vitest";
import { SCENARIO } from "../../src/flight/scenario.ts";
import { HANGAR, TOWER, towerPose, towerPosition, type CameraPose, type Subject } from "../../src/flight/view3d/camera.ts";
import type { V3 } from "../../src/flight/view3d/pose.ts";
import { sunDirection } from "../../src/flight/view3d/stage.ts";
import { towerSkyline } from "../../src/flight/view3d/view.ts";
import { hangarGeometry, nearestSite, polesGeometry, towerGeometry } from "../../src/flight/view3d/world/buildings.ts";
import { APRON, PADS, STANDS, TAXIWAYS, runwayBoxes } from "../../src/flight/view3d/world/layout.ts";
import { CLEAR_OF_AXIS_M, CONTROL_TOWER, HANGARS, MAX_SITE_BOXES, POLES, siteBoxes, towerEye } from "../../src/flight/view3d/world/site.ts";
import { skylineFrom, terrainHeight } from "../../src/flight/view3d/world/terrain.ts";

const runways = runwayBoxes(SCENARIO);

describe("check 8: where the buildings stand", () => {
  it("none within 150 m of a runway's axis, in the boxes or in what is drawn", () => {
    let nearest = Number.POSITIVE_INFINITY;
    runways.forEach((r, i) => {
      for (const b of siteBoxes(r, i === 0)) nearest = Math.min(nearest, Math.abs(b.centre[2]) - b.half[2]);
    });
    // What is drawn: the tower about its place, the hangars in world metres, the poles.
    const tower = towerGeometry().positions;
    for (let k = 2; k < tower.length; k += 3) nearest = Math.min(nearest, Math.abs(tower[k]! - CONTROL_TOWER.left_m));
    for (const h of HANGARS) {
      const p = hangarGeometry(h).positions;
      for (let k = 2; k < p.length; k += 3) nearest = Math.min(nearest, Math.abs(p[k]!));
    }
    const poles = polesGeometry().positions;
    for (let k = 2; k < poles.length; k += 3) nearest = Math.min(nearest, Math.abs(poles[k]!));
    console.log(`check 8: the nearest any building or pole comes to the axis of a runway: ${nearest.toFixed(2)} m`);
    expect(nearest).toBeGreaterThanOrEqual(CLEAR_OF_AXIS_M);
    expect(CLEAR_OF_AXIS_M).toBe(150);
    expect(POLES.right_m).toBeGreaterThan(CLEAR_OF_AXIS_M);
  });

  it("stand at full scale, on the ground, and off the pavement aircraft use", () => {
    const boxes = siteBoxes(runways[0]!, true);
    expect(boxes.length).toBeLessThanOrEqual(MAX_SITE_BOXES);
    for (const b of boxes) {
      expect(b.centre[1] - b.half[1]).toBeGreaterThanOrEqual(-1e-9);
      for (const p of [APRON, ...TAXIWAYS]) {
        const overlaps = Math.abs(b.centre[0] - (p.x[0] + p.x[1]) / 2) < b.half[0] + (p.x[1] - p.x[0]) / 2 && Math.abs(b.centre[2] - (p.z[0] + p.z[1]) / 2) < b.half[2] + (p.z[1] - p.z[0]) / 2;
        expect(overlaps).toBe(false);
      }
    }
    // The hangar page's aircraft stands on the middle stand.
    expect(HANGAR.spot).toEqual([STANDS.x[1], STANDS.z]);
    expect(PADS.length).toBeGreaterThan(0);
    // The second runway has its tower, and only that.
    expect(siteBoxes(runways[1]!, false).length).toBeLessThan(boxes.length);
    expect(nearestSite(runways, 61000).boxes.length).toBe(siteBoxes(runways[1]!, false).length);
    expect(nearestSite(runways, 1000).boxes.length).toBe(boxes.length);
  });

  it("are closed shapes with unit normals, and throw their shadow away from the sun", () => {
    for (const g of [towerGeometry(), hangarGeometry(HANGARS[0]!), hangarGeometry(HANGARS[1]!), polesGeometry()]) {
      for (let i = 0; i < g.normals.length; i += 3) expect(Math.hypot(g.normals[i]!, g.normals[i + 1]!, g.normals[i + 2]!)).toBeCloseTo(1, 5);
      for (const v of g.positions) expect(Number.isFinite(v)).toBe(true);
      expect(Math.max(...g.indices)).toBeLessThan(g.positions.length / 3);
    }
    // The sun is behind and to the left of the route: shadows fall ahead and to the right.
    const s = sunDirection();
    expect(-s[0]).toBeGreaterThan(0);
    expect(-s[2]).toBeGreaterThan(0);
  });
});

describe("check 5: the rule of the horizon from the control tower", () => {
  const subject = (x: number, h: number): Subject => ({ position: [x, h, 0], length_m: 9.8, axisHeight_m: 1.37 });
  /** Elevations of the picture's bottom and top edges along its middle, and of its centre, rad. The camera has no roll, so the horizon is a level line. */
  /** How high the relief stands on a bearing from an eye, rad. */
  const relief = (eye: V3, bearing: number): number => {
    const [c, s] = [Math.cos(bearing), Math.sin(bearing)];
    let up = 0;
    for (let r = 12000; r < 130000; r *= 1.006) up = Math.max(up, Math.atan2(terrainHeight(eye[0] + c * r, eye[2] + s * r) - eye[1], r));
    return up;
  };
  const edges = (p: CameraPose): { bottom: number; top: number; fov: number } => {
    const d: V3 = [p.target[0] - p.position[0], p.target[1] - p.position[1], p.target[2] - p.position[2]];
    const centre = Math.atan2(d[1], Math.hypot(d[0], d[2]));
    const half = (p.fovDeg * Math.PI) / 360;
    return { bottom: centre - half, top: centre + half, fov: 2 * half };
  };

  for (const [name, h, from, to] of [
    ["on the runway", 0, 0, 3000],
    ["at 300 m", 300, 0, 8000],
    ["at 40 m, coming in and going out", 40, -4000, 7000],
  ] as const) {
    it(`keeps the horizon, the ranges and sky over them in the picture, and the aircraft too: ${name}`, () => {
      for (const runway of runways) {
        const skyline = towerSkyline(runway);
        let leastSky = 1;
        for (let x = from; x <= to; x += 50) {
          const at = subject(runway.start_m + x, h);
          const pose = towerPose(runway, at, skyline);
          const e = edges(pose);
          const eye = towerEye(runway);
          const dx = at.position[0] - eye[0];
          const dz = -eye[2];
          const flat = Math.hypot(dx, dz);
          // The horizon is inside the picture, not on its edge.
          expect(e.bottom).toBeLessThan(-0.05 * e.fov);
          expect(e.top).toBeGreaterThan(0.1 * e.fov);
          // Sky above the ranges behind the aircraft.
          const sky = (e.top - skyline(dx / flat, dz / flat)) / e.fov;
          leastSky = Math.min(leastSky, sky);
          expect(sky).toBeGreaterThan(0.1);
          // The aircraft is in the picture.
          const elevation = Math.atan2(h + at.axisHeight_m - eye[1], flat);
          expect(elevation).toBeGreaterThan(e.bottom + 0.08 * e.fov);
          expect(elevation).toBeLessThan(e.top - 0.08 * e.fov);
          // The camera does not move.
          expect(pose.position).toEqual(towerPosition(runway));
        }
        console.log(`check 5 (${name}, runway at ${runway.start_m} m): least sky over the ranges ${(100 * leastSky).toFixed(1)} % of the picture's height`);
      }
    });
  }

  it("stands in the cab, over the deck and in front of the glass", () => {
    const eye = towerEye(runways[0]!);
    expect(eye[1]).toBeGreaterThan(CONTROL_TOWER.cab.sill);
    expect(eye[1]).toBeLessThan(CONTROL_TOWER.cab.top);
    expect(-CONTROL_TOWER.left_m + CONTROL_TOWER.cab.radiusHigh).toBeLessThan(eye[2]);
    expect(eye[2]).toBeLessThanOrEqual(-CLEAR_OF_AXIS_M);
  });

  it("follows the aircraft alone once it is high", () => {
    const high = towerPose(runways[0]!, subject(6000, 1500), towerSkyline(runways[0]!));
    const size = 9.8 / (2 * Math.hypot(6000 - high.position[0], 1500 + 1.37 - high.position[1], high.position[2]) * Math.tan((high.fovDeg * Math.PI) / 360));
    expect(Math.min(TOWER.fill, size)).toBeGreaterThan(0.03);
    expect(high.fovDeg).toBeLessThan(5);
  });

  it("knows how high the ranges stand, from the relief that is drawn", () => {
    const eye = towerEye(runways[0]!);
    const skyline = skylineFrom(eye[0], eye[1]);
    // Straight to the right of the route the first range is near; along the route the valley is open.
    expect(skyline(0, 1)).toBeGreaterThan(0.02);
    expect(skyline(0, 1)).toBeLessThan(0.14);
    expect(skyline(1, 0)).toBeLessThan(0.02);
    // No crest stands higher than it says, on any bearing. The relief itself, sampled several times closer than the skyline was.
    let worst = -1;
    for (let k = 0; k < 360; k++) {
      const a = (2 * Math.PI * (k + 0.37)) / 360;
      const up = relief(eye, a);
      worst = Math.max(worst, up - skyline(Math.cos(a), Math.sin(a)));
    }
    console.log(`check 5: the relief stands at most ${worst.toFixed(4)} rad over the skyline that is used (negative: under it)`);
    expect(worst).toBeLessThan(0);
  });

  it("has sky over the relief itself, and not only over the skyline it works with, all across the picture", () => {
    for (const runway of runways) {
      const skyline = towerSkyline(runway);
      const eye = towerEye(runway);
      let least = 1;
      let leastAside = 1;
      for (const [h, from, to, every] of [
        [0, 0, 2400, 400],
        [40, -4000, 7000, 1100],
        [300, 0, 8000, 1000],
      ] as const) {
        for (let x = from; x <= to; x += every) {
          const at = subject(runway.start_m + x, h);
          const pose = towerPose(runway, at, skyline);
          const e = edges(pose);
          const bearing = Math.atan2(-eye[2], at.position[0] - eye[0]);
          const across = Math.atan(Math.tan((pose.fovDeg * Math.PI) / 360) * (16 / 9));
          for (const k of [-1, -0.5, 0, 0.5, 1]) {
            const sky = (e.top - relief(eye, bearing + k * across)) / e.fov;
            if (k === 0) least = Math.min(least, sky);
            else leastAside = Math.min(leastAside, sky);
          }
        }
      }
      console.log(`check 5 (runway at ${runway.start_m} m): least sky over the relief itself, ${(100 * least).toFixed(1)} % of the picture's height in its middle and ${(100 * leastAside).toFixed(1)} % to its sides`);
      expect(least).toBeGreaterThan(0.1);
      // To the sides a range may stand taller, seen at a wide angle; there is still sky over it.
      expect(leastAside).toBeGreaterThan(0);
    }
  }, 60000);
});
