/**
 * The aircraft as scene objects: the parts of `parts.ts` with their
 * materials. No GPU here either; the renderer uploads what this builds.
 */

import { BufferAttribute, BufferGeometry, Color, DoubleSide, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Vector3, type Material } from "three";
import type { Aircraft } from "@jet-workshop/physics/flight";
import { aircraftLayout, aircraftParts, type AircraftLayout, type Hinge, type MaterialKey, type Part } from "./parts.ts";
import type { Paint, PaintColours } from "./paint.ts";
import type { MeshData } from "./surfaces.ts";

/**
 * Metalness of the bare skin. Not quite 1: worked aluminium sheet scatters a little of the sunlight in every direction,
 * which is why a bare-metal aircraft looks bright in the sun from any side and not only where it mirrors the sun.
 */
export const BARE_METALNESS = 0.88;

/** Layer of the aircraft's parts that cast its shadow on the ground. */
export const SHADOW_LAYER = 1;

export type AircraftMaterials = Record<MaterialKey, Material> & { readonly ghost: Material };

export function createAircraftMaterials(paint: Paint, colours: PaintColours): AircraftMaterials {
  const mapped = (maps: Paint["body"]): MeshStandardMaterial => new MeshStandardMaterial({ map: maps.colour, roughnessMap: maps.surface, metalnessMap: maps.surface, roughness: 1, metalness: BARE_METALNESS });
  const light = (hex: number): MeshStandardMaterial => new MeshStandardMaterial({ color: 0x1a1a1a, emissive: new Color(hex), emissiveIntensity: 14, roughness: 0.3 });
  return {
    skinBody: mapped(paint.body),
    skinWing: mapped(paint.wing),
    skinFin: mapped(paint.fin),
    skin: new MeshStandardMaterial({ color: colours.aluminium, metalness: BARE_METALNESS, roughness: 0.33 }),
    antiglare: new MeshStandardMaterial({ color: colours.antiglare, metalness: 0, roughness: 0.9 }),
    glass: new MeshPhysicalMaterial({ color: 0x1a2428, metalness: 0, roughness: 0.04, transparent: true, opacity: 0.46, envMapIntensity: 1.5, depthWrite: false, side: DoubleSide }),
    dark: new MeshStandardMaterial({ color: 0x15171a, metalness: 0, roughness: 0.85 }),
    nozzle: new MeshStandardMaterial({ color: 0x6f6259, metalness: 1, roughness: 0.52 }),
    soot: new MeshStandardMaterial({ color: 0x050505, metalness: 0, roughness: 1 }),
    strut: new MeshStandardMaterial({ color: 0xb6babf, metalness: 1, roughness: 0.38 }),
    piston: new MeshStandardMaterial({ color: 0xe9ebed, metalness: 1, roughness: 0.14 }),
    tyre: new MeshStandardMaterial({ color: 0x161616, metalness: 0, roughness: 0.94 }),
    helmet: new MeshStandardMaterial({ color: 0xe4e1d6, metalness: 0, roughness: 0.42 }),
    lightRed: light(0xff1a10),
    lightGreen: light(0x10ff50),
    // The dressing when the "what the model computes" layer is on: translucent, so the computed body and wing show through.
    ghost: new MeshStandardMaterial({ color: colours.aluminium, metalness: 0.1, roughness: 0.7, transparent: true, opacity: 0.2, depthWrite: false }),
  };
}

export function disposeAircraftMaterials(m: AircraftMaterials): void {
  for (const material of Object.values(m)) material.dispose();
}

function geometryOf(mesh: MeshData): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(mesh.positions, 3));
  g.setAttribute("normal", new BufferAttribute(mesh.normals, 3));
  g.setAttribute("uv", new BufferAttribute(mesh.uvs, 2));
  g.setIndex(new BufferAttribute(mesh.indices, 1));
  g.computeBoundingSphere();
  return g;
}

export interface AircraftModel {
  /** Origin at the model's point (the main wheels' contact), +X to the nose, +Y up. */
  readonly object: Group;
  readonly layout: AircraftLayout;
  /** 0 is up, 1 is down. */
  setGear(extension: number): void;
  /** The "what the model computes" layer: the dressing turns translucent. */
  setModelLayer(on: boolean): void;
  /** The pilot is aboard in flight and not in the hangar. */
  setCrew(aboard: boolean): void;
  /** Parts that came off in a failure are not drawn. */
  setLost(lost: { readonly wing: boolean; readonly gear: boolean }): void;
  dispose(): void;
}

export function buildAircraftModel(ac: Aircraft, materials: AircraftMaterials): AircraftModel {
  const layout = aircraftLayout(ac);
  const parts = aircraftParts(ac);
  const object = new Group();
  const geometries: BufferGeometry[] = [];
  const hinges = new Map<Hinge["id"], { group: Group; hinge: Hinge }>();
  const dressing: { mesh: Mesh; part: Part }[] = [];
  const crew: Mesh[] = [];
  let layerOn = false;
  let crewAboard = false;
  let gearLost = false;
  const wing: Mesh[] = [];
  const axis = new Vector3();

  for (const part of parts) {
    const geometry = geometryOf(part.mesh);
    geometries.push(geometry);
    const mesh = new Mesh(geometry, materials[part.material]);
    mesh.name = part.name;
    mesh.layers.enable(SHADOW_LAYER);
    mesh.castShadow = part.material !== "glass";
    mesh.receiveShadow = part.material !== "glass";
    if (part.material === "glass") mesh.renderOrder = 2;
    if (part.kind === "dressing") dressing.push({ mesh, part });
    if (part.crew) crew.push(mesh);
    if (part.name === "wing" || part.name.startsWith("light-")) wing.push(mesh);
    if (part.hinge) {
      let h = hinges.get(part.hinge.id);
      if (!h) {
        const group = new Group();
        group.position.set(part.hinge.origin[0], part.hinge.origin[1], part.hinge.origin[2]);
        object.add(group);
        h = { group, hinge: part.hinge };
        hinges.set(part.hinge.id, h);
      }
      h.group.add(mesh);
    } else {
      object.add(mesh);
    }
  }

  const refresh = (): void => {
    for (const { mesh, part } of dressing) {
      mesh.material = layerOn ? materials.ghost : materials[part.material];
      mesh.castShadow = !layerOn && part.material !== "glass";
      mesh.renderOrder = layerOn ? 3 : part.material === "glass" ? 2 : 0;
      if (layerOn) mesh.layers.disable(SHADOW_LAYER);
      else mesh.layers.enable(SHADOW_LAYER);
    }
    for (const mesh of crew) mesh.visible = crewAboard && !layerOn;
  };
  refresh();

  return {
    object,
    layout,
    setGear(extension) {
      const e = Math.min(1, Math.max(0, extension));
      for (const { group, hinge } of hinges.values()) {
        group.setRotationFromAxisAngle(axis.set(hinge.axis[0], hinge.axis[1], hinge.axis[2]), (1 - e) * hinge.stowed);
        group.visible = e > 0.02 && !gearLost;
      }
    },
    setModelLayer(on) {
      layerOn = on;
      refresh();
    },
    setCrew(aboard) {
      crewAboard = aboard;
      refresh();
    },
    setLost(lost) {
      gearLost = lost.gear;
      for (const mesh of wing) mesh.visible = !lost.wing;
    },
    dispose() {
      for (const g of geometries) g.dispose();
    },
  };
}
