import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { TERRACE_H } from "./scene";
import { Instanced, type PickHandlerSet, type useGeometries, type useMaterials } from "./models";
import { ISC_KEY, innovationParts, type IscPlan } from "./innovationCenterPlan";

/**
 * Atlas Agent Innovation & Simulation Center on the map (innovationCenterPlan.ts): the courtyard pavilion, its plaza,
 * courtyard planting and the skybridge to AI Engineering Center. Instanced on the city's shared geometry with the same
 * standard glass and glow materials as AI Engineering Center, so no new shader programs. Every part selects it.
 */
export function InnovationCenter({ plan, g, m, night, hidden = false, pick }: { plan?: IscPlan; g: ReturnType<typeof useGeometries>; m: ReturnType<typeof useMaterials>; night: boolean; hidden?: boolean; pick: PickHandlerSet }) {
  const parts = useMemo(() => (plan ? innovationParts(plan, TERRACE_H) : undefined), [plan]);
  const mats = useMemo(() => ({
    glass: new THREE.MeshStandardMaterial({ color: "#ffffff", transparent: true, opacity: 0.45, depthWrite: false, roughness: 0.15, metalness: 0.3, emissive: night ? "#ffe2a6" : "#000000", emissiveIntensity: night ? 0.25 : 0 }),
    glow: new THREE.MeshStandardMaterial({ roughness: 0.6, emissive: "#ffe2a8", emissiveIntensity: night ? 1.1 : 0.35 }),
  }), [night]);
  useEffect(() => () => { mats.glass.dispose(); mats.glow.dispose(); }, [mats]);
  if (!parts || hidden) return null;
  const keys = (n: number) => Array.from({ length: n }, () => ISC_KEY);
  return <group name="innovation-simulation-center">
    <Instanced items={parts.solid} geometry={g.box} material={m.plain} pick={pick.of(keys(parts.solid.length))} />
    <Instanced items={parts.frames} geometry={g.box} material={m.plain} pick={pick.of(keys(parts.frames.length))} />
    <Instanced items={parts.glass} geometry={g.box} material={mats.glass} shadow={false} pick={pick.of(keys(parts.glass.length))} />
    <Instanced items={parts.cyl} geometry={g.cyl} material={m.plain} />
    <Instanced items={parts.balls} geometry={g.ball} material={m.plain} />
    <Instanced items={parts.lights} geometry={g.box} material={mats.glow} shadow={false} />
  </group>;
}
