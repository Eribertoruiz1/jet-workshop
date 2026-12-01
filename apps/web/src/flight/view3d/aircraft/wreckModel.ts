/**
 * The pieces of `wreck.ts` as scene objects. No GPU here either; the renderer
 * uploads what this builds. Built with the aircraft, so that a failure in the
 * middle of a flight does not stop the picture to make them.
 */

import { BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Vector3, type Material } from "three";
import { SCRAPS, type PiecePose, type Scrap } from "../failure.ts";
import { toRender, type V3 } from "../pose.ts";
import { OVER_LAYER } from "../renderer.ts";
import { SHADOW_LAYER, worked, type AircraftMaterials } from "./model.ts";
import { PIECE_IDS, type Piece, type PieceId } from "./wreck.ts";

/** Dust of the desert on what slid through it: how much of the metal's own colour is left. Drawing, set by eye. */
const DUSTED = new Color(0.8, 0.74, 0.66);

/** The wreck's materials, made once from the aircraft's: burnt and dusty after a crash, or clean and torn after a wing failure. */
export interface WreckMaterials {
  readonly burnt: Map<Material, Material>;
  readonly torn: Map<Material, Material>;
  /** The scraps of skin */
  readonly scrap: Material;
  dispose(): void;
}

export function createWreckMaterials(materials: AircraftMaterials): WreckMaterials {
  const burnt = new Map<Material, Material>();
  const torn = new Map<Material, Material>();
  for (const [key, m] of Object.entries(materials)) {
    if (key === "ghost" || !(m instanceof MeshStandardMaterial)) continue;
    const metal = key.startsWith("skin");
    // A piece has axes of its own: it mirrors the sky and the ground, and no body beside it.
    const b = metal ? worked(m.clone()) : m.clone();
    b.vertexColors = true;
    if (metal) {
      b.color = m.color.clone().multiply(DUSTED);
      b.roughness = m.roughness * 1.35;
      b.side = DoubleSide;
    }
    burnt.set(m, b);
    const t = metal ? worked(m.clone()) : m.clone();
    t.vertexColors = true;
    if (metal) t.side = DoubleSide;
    torn.set(m, t);
  }
  const scrap = new MeshStandardMaterial({ color: 0x8d8a84, metalness: 0.85, roughness: 0.5, side: DoubleSide });
  return {
    burnt,
    torn,
    scrap,
    dispose() {
      scrap.dispose();
      for (const set of [burnt, torn]) for (const m of set.values()) m.dispose();
    },
  };
}

export interface WreckModel {
  readonly object: Group;
  /** Shows the pieces given, at their places in the frame whose origin is `origin`, and hides the rest. */
  show(pieces: readonly PiecePose[], scraps: readonly Scrap[], finish: "burnt" | "torn", origin: V3): void;
  hide(): void;
  dispose(): void;
}

export function buildWreckModel(pieces: ReadonlyMap<PieceId, Piece>, materials: AircraftMaterials, wreck: WreckMaterials): WreckModel {
  const object = new Group();
  object.visible = false;
  const geometries: BufferGeometry[] = [];
  const groups = new Map<PieceId, { group: Group; meshes: { mesh: Mesh; base: Material; colours: { burnt: BufferAttribute; torn: BufferAttribute } }[] }>();
  const grey = (shade: Float32Array): BufferAttribute => {
    const colours = new Float32Array(shade.length * 3);
    for (let i = 0; i < shade.length; i++) colours.fill(shade[i]!, 3 * i, 3 * i + 3);
    return new BufferAttribute(colours, 3);
  };
  for (const id of PIECE_IDS) {
    const piece = pieces.get(id)!;
    const group = new Group();
    const meshes: { mesh: Mesh; base: Material; colours: { burnt: BufferAttribute; torn: BufferAttribute } }[] = [];
    for (const { material, mesh, shade, tear } of piece.meshes) {
      const g = new BufferGeometry();
      g.setAttribute("position", new BufferAttribute(mesh.positions, 3));
      g.setAttribute("normal", new BufferAttribute(mesh.normals, 3));
      g.setAttribute("uv", new BufferAttribute(mesh.uvs, 2));
      const colours = { burnt: grey(shade), torn: grey(tear) };
      g.setAttribute("color", colours.burnt);
      g.setIndex(new BufferAttribute(mesh.indices, 1));
      g.computeBoundingSphere();
      geometries.push(g);
      const base = materials[material];
      const m = new Mesh(g, wreck.burnt.get(base) ?? base);
      m.layers.enable(SHADOW_LAYER);
      m.castShadow = material !== "glass";
      m.receiveShadow = material !== "glass";
      if (material === "glass") {
        m.renderOrder = 2;
        m.layers.set(OVER_LAYER);
      }
      group.add(m);
      meshes.push({ mesh: m, base, colours });
    }
    object.add(group);
    groups.set(id, { group, meshes });
  }
  // The scraps: one bent, ragged plate, many times.
  const plate = new BufferGeometry();
  plate.setAttribute("position", new BufferAttribute(new Float32Array([-1, 0.6, -0.9, 0.1, -0.2, -1.1, 0.9, 1.2, -0.4, 1.1, 0.4, 0.5, 0.2, -0.4, 0.9, -0.8, 1.6, 0.7, 0, 0.2, 0]), 3));
  plate.setIndex([6, 1, 0, 6, 2, 1, 6, 3, 2, 6, 4, 3, 6, 5, 4, 6, 0, 5]);
  plate.computeVertexNormals();
  plate.setAttribute("uv", new BufferAttribute(new Float32Array(14), 2));
  geometries.push(plate);
  const scrapMesh = new InstancedMesh(plate, wreck.scrap, SCRAPS);
  scrapMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  scrapMesh.frustumCulled = false;
  scrapMesh.castShadow = true;
  scrapMesh.layers.enable(SHADOW_LAYER);
  scrapMesh.count = 0;
  object.add(scrapMesh);
  const matrix = new Matrix4();
  const quaternion = new Quaternion();
  const where = new Vector3();
  const size = new Vector3();
  let finish: "burnt" | "torn" = "burnt";
  return {
    object,
    show(poses, scraps, wanted, origin) {
      object.visible = true;
      scrapMesh.count = Math.min(SCRAPS, scraps.length);
      scrapMesh.visible = scrapMesh.count > 0;
      for (let i = 0; i < scrapMesh.count; i++) {
        const s = scraps[i]!;
        const at = toRender(s.position, origin);
        scrapMesh.setMatrixAt(i, matrix.compose(where.set(at[0], at[1], at[2]), quaternion.set(s.quaternion[0], s.quaternion[1], s.quaternion[2], s.quaternion[3]), size.set(s.size[0] / 2, s.size[1] * 4, s.size[2] / 2)));
      }
      scrapMesh.instanceMatrix.needsUpdate = true;
      if (wanted !== finish) {
        finish = wanted;
        for (const { meshes } of groups.values())
          for (const { mesh, base, colours } of meshes) {
            mesh.material = wreck[finish].get(base) ?? base;
            mesh.geometry.setAttribute("color", colours[finish]);
          }
      }
      for (const { group } of groups.values()) group.visible = false;
      for (const p of poses) {
        const g = groups.get(p.id)!.group;
        const at = toRender(p.position, origin);
        g.visible = true;
        g.position.set(at[0], at[1], at[2]);
        g.quaternion.set(p.quaternion[0], p.quaternion[1], p.quaternion[2], p.quaternion[3]);
      }
    },
    hide() {
      object.visible = false;
    },
    dispose() {
      scrapMesh.dispose();
      for (const g of geometries) g.dispose();
    },
  };
}
