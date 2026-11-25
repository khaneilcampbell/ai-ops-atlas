import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { TERRACE_H } from "./scene";
import { Instanced, type PickHandlerSet, type useGeometries, type useMaterials } from "./models";
import { AIENG_KEY, aiEngParts, type AiEngPlan } from "./aiEngineeringPlan";

/**
 * Atlas AI Engineering Center on the map (aiEngineeringPlan.ts): instanced boxes, cylinders and spheres on the
 * city's shared geometry. Its glazing glows warm after dark like Business Operations Center's offices, and the
 * atrium's back wall, doors and swirl light sculpture light up. Every part selects the building.
 */
export function AiEngineeringCenter({ plan, g, m, night, pick }: { plan?: AiEngPlan; g: ReturnType<typeof useGeometries>; m: ReturnType<typeof useMaterials>; night: boolean; pick: PickHandlerSet }) {
  const parts = useMemo(() => plan ? aiEngParts(plan, TERRACE_H) : undefined, [plan]);
  // The same standard materials as the Center's round towers and glass canopy, so no new shader programs.
  const panel = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.12, metalness: 0.3, emissive: "#ffd89a", emissiveIntensity: night ? 0.35 : 0 }), [night]);
  const glass = useMemo(() => new THREE.MeshStandardMaterial({ color: "#ffffff", transparent: true, opacity: 0.45, depthWrite: false, roughness: 0.15, metalness: 0.3, emissive: night ? "#ffe2a6" : "#000000", emissiveIntensity: night ? 0.25 : 0 }), [night]);
  const glow = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.6, emissive: "#ffe2a8", emissiveIntensity: night ? 1.1 : 0.35 }), [night]);
  useEffect(() => () => { panel.dispose(); glass.dispose(); glow.dispose(); }, [panel, glass, glow]);
  if (!parts) return null;
  const keys = (n: number) => Array.from({ length: n }, () => AIENG_KEY);
  return <group name="atlas-ai-engineering-center">
    <Instanced items={parts.solid} geometry={g.box} material={m.plain} pick={pick.of(keys(parts.solid.length))} />
    <Instanced items={parts.panels} geometry={g.box} material={panel} pick={pick.of(keys(parts.panels.length))} />
    <Instanced items={parts.cyl} geometry={g.cyl} material={m.plain} />
    <Instanced items={parts.balls} geometry={g.ball} material={m.plain} />
    <Instanced items={parts.glass} geometry={g.box} material={glass} shadow={false} pick={pick.of(keys(parts.glass.length))} />
    <Instanced items={parts.lights} geometry={g.box} material={glow} shadow={false} />
  </group>;
}
