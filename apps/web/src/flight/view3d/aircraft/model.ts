/**
 * The aircraft as scene objects: the parts of `parts.ts` with their
 * materials. No GPU here either; the renderer uploads what this builds.
 */

import { BufferAttribute, BufferGeometry, Color, DoubleSide, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Material, ShaderChunk, Vector2, Vector3, Vector4 } from "three";
import type { Aircraft } from "@jet-workshop/physics/flight";
import { aircraftLayout, aircraftParts, type AircraftLayout, type Hinge, type MaterialKey, type Part } from "./parts.ts";
import type { Paint, PaintColours } from "./paint.ts";
import { OVER_LAYER } from "../renderer.ts";
import type { MeshData } from "./surfaces.ts";

/**
 * Metalness of the bare skin. Not quite 1: worked aluminium sheet scatters a little of the sunlight in every direction,
 * which is why a bare-metal aircraft looks bright in the sun from any side and not only where it mirrors the sun.
 */
export const BARE_METALNESS = 0.88;

/**
 * Worked sheet reflects in two ways at once: most of the light as a polished surface does, and the rest spread widely by the marks of
 * the rolls and by years of polishing. One narrow lobe alone turns a flat wing into a mirror of one patch of sky: from above, a blue
 * plate beside a silver body. The wide lobe is as metallic as the narrow one (same colour, same metalness), on the body, the fin and the
 * wing alike. Sheets differ in how much of it they have, as sheets of different stock do: it is the red of the surface map (paint.ts),
 * times `most`; `plain` is for the skin without a map. Shares and roughness are set by eye. Drawing.
 */
export const HAZE = { most: 0.85, plain: 0.28, roughness: 0.8 } as const;

/** The two lines of three's physical shader the wide lobe is added after. A test checks that this version of three has them. */
export const LOBE_LINES = {
  direct: "vec3 specularBRDF = BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );",
  indirect: "vec3 iblRadiance = getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );",
} as const;

/**
 * What the wing mirrors besides the sky and the ground: the body beside it, as a cylinder along the aircraft's axis. Height of the axis,
 * radius, and the stations along the aircraft's X the cylinder ends at, m; of the aircraft that is drawn. Drawing.
 */
export interface BodyMirror {
  readonly value: Vector4;
}

/** Adds the wide lobe to a metal of three's own shader: to the sunlight and to what is reflected of the sky and of the ground. With `body`, the metal mirrors the body too. */
export function worked(m: MeshStandardMaterial, body: BodyMirror | null = null): MeshStandardMaterial {
  const f = (x: number): string => (Number.isInteger(x) ? `${x}.0` : `${x}`);
  const { direct, indirect } = LOBE_LINES;
  m.onBeforeCompile = (shader) => {
    const pars = ShaderChunk.lights_physical_pars_fragment;
    const maps = ShaderChunk.lights_fragment_maps;
    // If a new version of three writes these lines differently, say so: the wing would silently go back to blue.
    if (!pars.includes(direct) || !maps.includes(indirect)) throw new Error("three's physical shader has changed: the wide lobe of the metal has nowhere to go");
    let mirror = "";
    if (body) {
      shader.uniforms.uBody = body;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vCraft;\nvarying mat3 vAxes;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\n\tvCraft = position;\n\tvAxes = mat3( modelViewMatrix );");
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vCraft;\nvarying mat3 vAxes;\nuniform vec4 uBody;");
      mirror = `
		{
			// The mirrored ray, in the aircraft's axes, against the cylinder of the body. Its edge is as soft as the sheet is rough and the body far.
			vec3 ray = reflect( - geometryViewDir, geometryNormal ) * vAxes;
			vec2 at = vCraft.yz - vec2( uBody.x, 0.0 );
			float flat2 = max( dot( ray.yz, ray.yz ), 1e-4 );
			float nearest = - dot( at, ray.yz ) / flat2;
			float miss = length( at + ray.yz * max( nearest, 0.0 ) );
			float reach = max( nearest, 0.0 ) - sqrt( max( uBody.y * uBody.y - miss * miss, 0.0 ) / flat2 );
			float soft = uBody.y * 0.12 + 0.55 * material.roughness * max( reach, 0.0 );
			float seen = step( 0.0, nearest ) * ( 1.0 - smoothstep( uBody.y - soft, uBody.y + soft, miss ) );
			float along = vCraft.x + ray.x * reach;
			seen *= smoothstep( uBody.z - soft, uBody.z + soft, along ) * ( 1.0 - smoothstep( uBody.w - 4.0 * uBody.y, uBody.w, along ) );
			if ( seen > 0.0 ) {
				vec2 side = normalize( at + ray.yz * reach + 1e-5 );
				vec3 bodyNormal = vAxes * vec3( 0.0, side );
				iblRadiance = mix( iblRadiance, 0.88 * getIBLRadiance( - reflect( - geometryViewDir, geometryNormal ), bodyNormal, 0.4 ), seen );
			}
		}`;
    }
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nfloat hazeShare = ${f(HAZE.plain)};`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\n#ifdef USE_ROUGHNESSMAP\n\thazeShare = ${f(HAZE.most)} * texelRoughness.r;\n#endif`)
      .replace(
        "#include <lights_physical_pars_fragment>",
        pars.replace(direct, `${direct}\n\tPhysicalMaterial hazy = material;\n\thazy.roughness = ${f(HAZE.roughness)};\n\tspecularBRDF = mix( specularBRDF, BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, hazy ), hazeShare * material.metalness );`),
      )
      .replace(
        "#include <lights_fragment_maps>",
        maps.replace(indirect, `${indirect}${mirror}\n\t\tiblRadiance = mix( iblRadiance, getIBLRadiance( geometryViewDir, geometryNormal, ${f(HAZE.roughness)} ), hazeShare * material.metalness );`),
      );
  };
  m.customProgramCacheKey = () => (body ? "worked-metal-beside-the-body" : "worked-metal");
  return m;
}

/** Layer of the aircraft's parts that cast its shadow on the ground. */
export const SHADOW_LAYER = 1;

export type AircraftMaterials = Record<MaterialKey, Material> & { readonly ghost: Material; readonly bodyMirror: BodyMirror };

export function createAircraftMaterials(paint: Paint, colours: PaintColours): AircraftMaterials {
  const bodyMirror: BodyMirror = { value: new Vector4(0, 1, -1, 1) };
  const mapped = (maps: Paint["body"], body: BodyMirror | null = null): MeshStandardMaterial =>
    worked(new MeshStandardMaterial({ map: maps.colour, roughnessMap: maps.surface, metalnessMap: maps.surface, normalMap: maps.relief, normalScale: new Vector2(1, 1), roughness: 1, metalness: BARE_METALNESS }), body);
  const light = (hex: number): MeshStandardMaterial => new MeshStandardMaterial({ color: 0x1a1a1a, emissive: new Color(hex), emissiveIntensity: 14, roughness: 0.3 });
  return {
    skinBody: mapped(paint.body),
    skinWing: mapped(paint.wing, bodyMirror),
    skinFin: mapped(paint.fin),
    skin: worked(new MeshStandardMaterial({ color: colours.aluminium, metalness: BARE_METALNESS, roughness: 0.33 })),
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
    bodyMirror,
  };
}

export function disposeAircraftMaterials(m: AircraftMaterials): void {
  for (const material of Object.values(m)) if (material instanceof Material) material.dispose();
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
  let gear = 1;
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
    if (part.material === "glass") {
      mesh.renderOrder = 2;
      mesh.layers.set(OVER_LAYER);
      mesh.layers.enable(SHADOW_LAYER);
    }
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
  const placeGear = (): void => {
    for (const { group, hinge } of hinges.values()) {
      group.setRotationFromAxisAngle(axis.set(hinge.axis[0], hinge.axis[1], hinge.axis[2]), (1 - gear) * hinge.stowed);
      group.visible = gear > 0.02 && !gearLost;
    }
  };

  return {
    object,
    layout,
    setGear(extension) {
      gear = Math.min(1, Math.max(0, extension));
      placeGear();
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
      placeGear();
      for (const mesh of wing) mesh.visible = !lost.wing;
    },
    dispose() {
      for (const g of geometries) g.dispose();
    },
  };
}
