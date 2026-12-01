import { useEffect, useMemo } from "react";
import { useGLTF } from "@react-three/drei";
import { useThree, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { Swap } from "../office/models";
import { TERRACE_H } from "./scene";
import { BOH_FINISH } from "./bohFinish";
import { BOH_KEY, BOH_MODEL, SUPPLIER_HUB_KEY, type BusinessHqPlan } from "./businessHqPlan";
import { Instanced, type PickHandlerSet, type useGeometries, type useMaterials } from "./models";
import { WATERFRONT, waterfrontParts } from "./bohWaterfront";
import { bohCurtainTextures } from "./bohTextures";
import { windowFrames } from "./bohWindowFrames";

/**
 * Business Operations HQ with its Vendor & Supplier Hub annex: one Blender-built GLB
 * (public/models/map/business-operations-hq.glb, about 14 meshes, one per material per building).
 * Meshes named `hq_*` select the HQ, `annex_*` (the annex and its covered walkway) the Supplier Hub.
 * No Draco or Meshopt, so the strict CSP stays as it is. Plain massing stands in while it loads or if
 * it fails. The `boh_curtain_*` materials carry window UVs and get their window tile here (bohTextures.ts):
 * green-tinted glass with the lit interior showing through, brighter at night. The atrium front and the
 * walkway are real see-through glass (`boh_clear_glass`), so the lobby and planted balconies show inside.
 */
export const BOH_MODEL_URL = `${import.meta.env.BASE_URL}models/map/business-operations-hq.glb`;

const keyOf = (o: THREE.Object3D) => (o.name.startsWith("annex_") ? SUPPLIER_HUB_KEY : BOH_KEY);

function Model({ night, onPick }: { night: boolean; onPick: Handlers }) {
  const { scene } = useGLTF(BOH_MODEL_URL, false, false);
  const invalidate = useThree((t) => t.invalidate);
  const tex = useMemo(() => bohCurtainTextures(), []);
  useEffect(() => () => { tex.map.dispose(); tex.glow.dispose(); }, [tex]);
  // Unitized curtain wall (bohWindowFrames.ts, Nov 24): slim dark-bronze mullions and floor transoms, and
  // champagne-bronze vertical fins on every other bay line.
  const frameMats = useMemo(() => ({
    mullion: new THREE.MeshStandardMaterial({ color: BOH_FINISH.mullion, metalness: 0.5, roughness: 0.4 }),
    fin: new THREE.MeshStandardMaterial({ color: BOH_FINISH.mullion, metalness: 0.5, roughness: 0.4 }),
    blade: new THREE.MeshStandardMaterial({ color: BOH_FINISH.champagne, metalness: 0.45, roughness: 0.3 }),
  }), []);
  useEffect(() => () => { frameMats.mullion.dispose(); frameMats.fin.dispose(); frameMats.blade.dispose(); }, [frameMats]);
  const obj = useMemo(() => {
    const o = scene.clone(true);
    o.traverse((c) => {
      const m = c as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = m.receiveShadow = true;
      // The atrium front and the walkway glazing are see-through (alpha blend): let light into the atrium.
      if ((m.material as THREE.Material).transparent) m.castShadow = false;
      m.userData.pickKey = keyOf(m);
      // Each clone owns its materials so the night glow below doesn't leak into the cached model.
      const mat = (m.material as THREE.MeshStandardMaterial).clone();
      mat.userData.baseEmissive = mat.emissiveIntensity;
      if (mat.name.startsWith("boh_curtain")) {
        mat.map = tex.map; mat.emissiveMap = tex.glow; mat.emissive.set("#ffffff"); mat.emissiveIntensity = 0;
        mat.roughness = 0.08; mat.metalness = 0.25;                                   // low-E glass: crisp sun glints
        mat.userData.curtain = true; mat.needsUpdate = true;
      }
      m.material = mat;
    });
    const curtains: THREE.Mesh[] = [];
    o.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh && (m.material as THREE.Material).userData.curtain) curtains.push(m); });
    for (const m of curtains) for (const f of windowFrames(m.geometry, frameMats)) { f.userData.pickKey = m.userData.pickKey; m.add(f); }
    return o;
  }, [scene, tex, frameMats]);
  // Offices, atrium and lobby glow warm after dark.
  useEffect(() => {
    obj.traverse((c) => {
      const mat = (c as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      // Golden-lit offices show through the green glass by day too (reference sheet), brighter at night.
      if (mat?.userData.curtain) mat.emissiveIntensity = night ? 0.7 : 0.04;                 // restrained: low-E glass, Nov 24
      else if (mat?.emissive && mat.emissive.getHex() !== 0) mat.emissiveIntensity = (mat.userData.baseEmissive ?? 1) * (night ? 2.2 : 0.7);
    });
    invalidate();
  }, [obj, night, invalidate]);
  return <primitive object={obj} {...onPick} />;
}

/** Plain stand-in massing (HQ podium + tower, annex), same footprint as the model. */
function Massing({ onPick }: { onPick: Handlers }) {
  const { podium, tower, annex } = BOH_MODEL;
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#2f6b57", roughness: 0.4 }), []);
  useEffect(() => () => mat.dispose(), [mat]);
  return (
    <group {...onPick}>
      <mesh material={mat} position={[0, podium.h / 2, -(podium.back - podium.front) / 2]} userData={{ pickKey: BOH_KEY }}><boxGeometry args={[podium.w, podium.h, podium.d]} /></mesh>
      <mesh material={mat} position={[0, tower.top / 2, -tower.back]} userData={{ pickKey: BOH_KEY }}><boxGeometry args={[tower.w, tower.top, tower.d]} /></mesh>
      <mesh material={mat} position={[annex.dx, annex.h / 2, annex.dz]} userData={{ pickKey: SUPPLIER_HUB_KEY }}><boxGeometry args={[annex.w, annex.h, annex.d]} /></mesh>
    </group>
  );
}

type Handlers = { onPointerOver: (e: ThreeEvent<PointerEvent>) => void; onPointerOut: () => void; onClick: (e: ThreeEvent<MouseEvent>) => void };

export function BusinessHq({ plan, night, pick }: { plan?: BusinessHqPlan; night: boolean; pick: PickHandlerSet }) {
  const handlers = useMemo<Handlers>(() => {
    const p = pick.of([BOH_KEY, SUPPLIER_HUB_KEY]);
    const key = (e: ThreeEvent<PointerEvent | MouseEvent>) => (e.object.userData.pickKey as string | undefined) ?? BOH_KEY;
    return {
      onPointerOver: (e) => { e.stopPropagation(); p.over(key(e), e); },
      onPointerOut: () => p.out(),
      onClick: (e) => { e.stopPropagation(); p.click(key(e), e); },
    };
  }, [pick]);
  if (!plan) return null;
  return (
    <group name="business-operations-hq" position={[plan.x, TERRACE_H, plan.z]}>
      <Swap fallback={<Massing onPick={handlers} />}>
        <Model night={night} onPick={handlers} />
      </Swap>
    </group>
  );
}

/**
 * The Center's waterfront additions around the model (bohWaterfront.ts, Nov 25 concept render): wave terraces on the
 * Investment Operations wing, its top deck with the two round towers, the pool, the glass canopy and the sunken garden.
 * Instanced on the city's shared box, cylinder and sphere; they select the Center like the model does.
 */
export function BohWaterfront({ plan, g, m, night, pick }: { plan?: BusinessHqPlan; g: ReturnType<typeof useGeometries>; m: ReturnType<typeof useMaterials>; night: boolean; pick: PickHandlerSet }) {
  const parts = useMemo(() => plan ? waterfrontParts(plan.x, plan.z, TERRACE_H) : undefined, [plan]);
  // The same transparent standard glass as the city's other light glazing, so no new shader program.
  const glass = useMemo(() => new THREE.MeshStandardMaterial({ color: WATERFRONT.colors.towerGlass, transparent: true, opacity: 0.45, depthWrite: false, roughness: 0.15, metalness: 0.3, emissive: night ? "#ffe2a6" : "#000000", emissiveIntensity: night ? 0.25 : 0 }), [night]);
  useEffect(() => () => glass.dispose(), [glass]);
  // The towers' drums: the Center's glass, its offices glowing warm at night as the curtain wall's do. Their balcony
  // rings light up after dark. Both standard materials, so they share the city's program.
  const drum = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.12, metalness: 0.3, emissive: "#ffd89a", emissiveIntensity: night ? 0.35 : 0 }), [night]);
  const ring = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.6, emissive: "#ffe2a8", emissiveIntensity: night ? 1.1 : 0 }), [night]);
  useEffect(() => () => { drum.dispose(); ring.dispose(); }, [drum, ring]);
  // A smoother round than the city's shared 14-sided cylinder, for the towers only (a few hundred triangles).
  const round = useMemo(() => new THREE.CylinderGeometry(0.5, 0.5, 1, 40).translate(0, 0.5, 0), []);
  useEffect(() => () => round.dispose(), [round]);
  if (!parts) return null;
  const keys = (n: number) => Array.from({ length: n }, () => BOH_KEY);
  return <group name="business-operations-center-waterfront">
    <Instanced items={parts.solid} geometry={g.box} material={m.plain} pick={pick.of(keys(parts.solid.length))} />
    <Instanced items={parts.cyl} geometry={g.cyl} material={m.plain} pick={pick.of(keys(parts.cyl.length))} />
    <Instanced items={parts.balls} geometry={g.ball} material={m.plain} />
    <Instanced items={parts.water} geometry={g.box} material={m.plain} shadow={false} />
    <Instanced items={parts.glass} geometry={g.box} material={glass} shadow={false} />
    <Instanced items={parts.drums} geometry={round} material={drum} pick={pick.of(keys(parts.drums.length))} />
    <Instanced items={parts.panels} geometry={g.box} material={drum} pick={pick.of(keys(parts.panels.length))} />
    <Instanced items={parts.rings} geometry={round} material={ring} pick={pick.of(keys(parts.rings.length))} />
  </group>;
}
