import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useGLTF } from "@react-three/drei";
import type { MaterialLibrary } from "./materials";

/**
 * Loads the Realism Engine's Blender GLBs and draws them instanced. useGLTF caches each file for the whole app, so
 * a model is fetched and parsed once however many scenes or chairs use it, and only when a scene that needs it
 * opens (the scene itself is a lazily loaded chunk). The GLBs are quantized (KHR_mesh_quantization): their vertex
 * data stays as small integers on the GPU too, and the node's scale and offset turn it back into metres, so each
 * instance's matrix is the placement times that node matrix.
 */
export const STRATEGY_ASSETS = ["shell", "table", "table_planting", "exec_chair", "exec_chair_lod1", "screen_frame", "planter_tree"] as const;
export type StrategyAsset = (typeof STRATEGY_ASSETS)[number];
/** Mission Control's own models; its corner trees reuse the Strategy Center's planter_tree (one furniture library). */
export const MISSION_ASSETS = ["mc_shell", "workstation", "task_chair", "task_chair_lod1", "ops_wall_frame"] as const;
export type MissionAsset = (typeof MISSION_ASSETS)[number];
/** The building's shared furniture library (assets/cc-furniture): lounge pieces for the quiet room, atrium and reception. */
export const FURNITURE_ASSETS = ["lounge_chair", "sofa", "coffee_table", "side_table", "bookshelf", "bookshelf_lod1", "reading_table", "reception_desk"] as const;
export type FurnitureAsset = (typeof FURNITURE_ASSETS)[number];
/**
 * The shared architectural kit (assets/atlas-kit): fluted wall panel (0.3 m), curtain-wall bay (2.8 m) and linear LED
 * (1.2 m), each one module; and the floor cutaway's pieces at its cut height: walnut partition (0.3 m), outer glazing
 * (2.8 m), atrium glass front (1.4 m), bronze double door, and the area rug under seating groups.
 */
export const KIT_ASSETS = ["wall_panel", "window_bay", "ceiling_light", "partition_low", "glazing_low", "glass_front_low", "door_low", "area_rug"] as const;
export type KitAsset = (typeof KIT_ASSETS)[number];
/** The service rooms and the car park (assets/cc-service): WC cubicle, vanity, storage shelving, server rack, sedan. */
export const SERVICE_ASSETS = ["wc_cubicle", "vanity", "storage_shelf", "server_rack", "sedan", "coffee_machine"] as const;
export type ServiceAsset = (typeof SERVICE_ASSETS)[number];
/** The Command Center's NPCs (assets/cc-people): six generic base people, Higgsfield-generated, decimated and colour-baked in Blender. */
export const PEOPLE_ASSETS = ["npc_a", "npc_b", "npc_c", "npc_d", "npc_e", "npc_f"] as const;
export type PeopleAsset = (typeof PEOPLE_ASSETS)[number];
/** Which folder a model lives in (public/models/<dir>/), built by that folder's Blender script. */
export type AssetDir = "strategy-center" | "mission-control" | "cc-furniture" | "atlas-kit" | "cc-service" | "cc-people";
export const assetUrl = (name: string, dir: AssetDir = "strategy-center") => `${import.meta.env.BASE_URL}models/${dir}/${name}.glb`;

/** Starts fetching the models before the scene opens (on hover or focus of the way in). */
export function preloadStrategyAssets() {
  for (const a of STRATEGY_ASSETS) useGLTF.preload(assetUrl(a));
  for (const a of KIT_ASSETS) useGLTF.preload(assetUrl(a, "atlas-kit"));
}
export function preloadMissionAssets() {
  for (const a of MISSION_ASSETS) useGLTF.preload(assetUrl(a, "mission-control"));
  useGLTF.preload(assetUrl("planter_tree"));
}

export interface Primitive { geometry: THREE.BufferGeometry; material: string; matrix: THREE.Matrix4 }

/** Every mesh in a loaded model: its geometry, the Blender material name and its matrix in the model. */
export function primitivesOf(root: THREE.Object3D): Primitive[] {
  root.updateMatrixWorld(true);
  const out: Primitive[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mat = Array.isArray(m.material) ? m.material[0] : m.material;
    out.push({ geometry: m.geometry, material: mat?.name ?? "", matrix: m.matrixWorld.clone() });
  });
  return out;
}

/** Triangles a model draws once. */
export const trianglesOf = (prims: readonly Primitive[]) => prims.reduce((n, p) => n + (p.geometry.index ? p.geometry.index.count : p.geometry.attributes.position.count) / 3, 0);

/** Where one copy stands: position, turn about y, and an optional scale (a kit module stretched to fill a wall run). */
export interface Placement { p: readonly [number, number, number]; yaw?: number; s?: readonly [number, number, number] }

function InstancedPrimitive({ prim, items, lib, cast, receive, onPick }: { prim: Primitive; items: readonly Placement[]; lib: MaterialLibrary; cast: boolean; receive: boolean; onPick?: (i: number) => void }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  // The material is a prop, not a constructor argument: swapping presets swaps materials without rebuilding the
  // mesh, which would reset its instance matrices to identity behind this effect's back.
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const o = new THREE.Object3D(), m = new THREE.Matrix4();
    items.forEach((it, i) => {
      o.position.set(...it.p); o.rotation.set(0, it.yaw ?? 0, 0); o.scale.set(...(it.s ?? [1, 1, 1])); o.updateMatrix();
      m.multiplyMatrices(o.matrix, prim.matrix); mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [items, prim]);
  return (
    <instancedMesh
      key={items.length}
      ref={ref}
      args={[prim.geometry, undefined, items.length]}
      material={lib.get(prim.material)}
      castShadow={cast}
      receiveShadow={receive}
      onClick={onPick ? (e) => { e.stopPropagation(); if (e.instanceId !== undefined) onPick(e.instanceId); } : undefined}
    />
  );
}

/** One Blender model at every placement given: one draw per material, whatever the number of placements. */
export function RealismAsset({ name, dir, items, lib, cast = true, receive = true, onPick }: { name: StrategyAsset | MissionAsset | FurnitureAsset | KitAsset | ServiceAsset; dir?: AssetDir; items: readonly Placement[]; lib: MaterialLibrary; cast?: boolean; receive?: boolean; onPick?: (i: number) => void }) {
  const { scene } = useGLTF(assetUrl(name, dir));
  const prims = useMemo(() => primitivesOf(scene), [scene]);
  if (!items.length) return null;
  return <group name={`realism-${name}`}>{prims.map((p, i) => <InstancedPrimitive key={i} prim={p} items={items} lib={lib} cast={cast} receive={receive} onPick={onPick} />)}</group>;
}
