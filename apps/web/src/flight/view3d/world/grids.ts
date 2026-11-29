/**
 * Flat grids for the ground, as plain arrays. Pure, no GPU.
 *
 * The valley floor is drawn as square rings around the aircraft, each twice
 * the size of the one inside it (brief 008: "hazlo por anillos alrededor de
 * la cámara"). Two giant triangles would lose precision; rings keep the
 * triangles small where the camera is and large where it does not matter.
 * The floor is flat, so the rings never have to follow the terrain: they
 * only carry the surface the ground shader paints on.
 *
 * Each ring overlaps the one inside it by one of its own cells. Both draw
 * the same flat surface with the same shader, so the overlap cannot be seen,
 * and no hairline can open between rings.
 */

export interface GridArrays {
  /** x, y, z per vertex; y is 0 */
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
}

/**
 * A square grid of `cells` by `cells` cells spanning [-half, half] in x and
 * z. With `hole` > 0 the cells entirely inside [-hole, hole] are left out.
 */
export function squareRing(half: number, cells: number, hole = 0): GridArrays {
  if (!(cells > 0) || !Number.isInteger(cells)) throw new RangeError("cells must be a positive whole number");
  const n = cells + 1;
  const positions = new Float32Array(n * n * 3);
  const step = (2 * half) / cells;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = (j * n + i) * 3;
      positions[k] = -half + i * step;
      positions[k + 1] = 0;
      positions[k + 2] = -half + j * step;
    }
  }
  const indices: number[] = [];
  const eps = step * 1e-6;
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const x0 = -half + i * step;
      const z0 = -half + j * step;
      const inside = hole > 0 && x0 >= -hole - eps && x0 + step <= hole + eps && z0 >= -hole - eps && z0 + step <= hole + eps;
      if (inside) continue;
      const a = j * n + i;
      const b = a + 1;
      const c = a + n;
      const d = c + 1;
      // Counter-clockwise seen from above (+Y).
      indices.push(a, c, b, b, c, d);
    }
  }
  return { positions, indices: new Uint32Array(indices) };
}

export interface RingLevel {
  /** Half the side of this ring, m */
  readonly half_m: number;
  readonly cell_m: number;
  readonly grid: GridArrays;
}

/**
 * Nested rings from `innerHalf_m` outwards, doubling `levels` times. Level 0
 * is a full square; each later level is a ring whose hole is the level
 * inside it less one cell of overlap.
 */
export function nestedRings(innerHalf_m: number, cells: number, levels: number): RingLevel[] {
  const out: RingLevel[] = [];
  for (let k = 0; k < levels; k++) {
    const half = innerHalf_m * 2 ** k;
    const cell = (2 * half) / cells;
    const hole = k === 0 ? 0 : half / 2 - cell;
    out.push({ half_m: half, cell_m: cell, grid: squareRing(half, cells, hole) });
  }
  return out;
}
