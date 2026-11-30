import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { TERRACE_H } from "./scene";
import { Instanced, type PickHandlerSet, type useGeometries, type useMaterials } from "./models";
import { AIENG_KEY, aiEngCampusParts, type AiEngParts, type AiEngPlan } from "./aiEngineeringPlan";

type Mats = { panel: THREE.Material; glass: THREE.Material; glow: THREE.Material };
/** One building's (or the shared ground's) parts; every part selects its building. */
function Parts({ parts, keyOf, g, m, mats, pick }: { parts: AiEngParts; keyOf: string; g: ReturnType<typeof useGeometries>; m: ReturnType<typeof useMaterials>; mats: Mats; pick: PickHandlerSet }) {
  const keys = (n: number) => Array.from({ length: n }, () => keyOf);
  return <>
    <Instanced items={parts.solid} geometry={g.box} material={m.plain} pick={pick.of(keys(parts.solid.length))} />
    <Instanced items={parts.panels} geometry={g.box} material={mats.panel} pick={pick.of(keys(parts.panels.length))} />
    <Instanced items={parts.cyl} geometry={g.cyl} material={m.plain} />
    <Instanced items={parts.balls} geometry={g.ball} material={m.plain} />
    <Instanced items={parts.glass} geometry={g.box} material={mats.glass} shadow={false} pick={pick.of(keys(parts.glass.length))} />
    <Instanced items={parts.lights} geometry={g.box} material={mats.glow} shadow={false} />
  </>;
}

/**
 * AI Engineering Center on the map (aiEngineeringPlan.ts), one building: its tower block, the stepped west wing
 * and the low front hall (every part selects it), with their shared court, plaza, tunnel portals and light wells. Instanced on
 * the city's shared geometry, in the same standard materials as Business Operations Center's glass, so no new shader
 * programs. With the map's Inside toggle on, the tunnel loop is drawn through the ground as a warm glowing x-ray.
 */
export function AiEngineeringCenter({ plan, g, m, night, inside, hidden = false, pick }: { plan?: AiEngPlan; g: ReturnType<typeof useGeometries>; m: ReturnType<typeof useMaterials>; night: boolean; inside: boolean; hidden?: boolean; pick: PickHandlerSet }) {
  const parts = useMemo(() => plan ? aiEngCampusParts(plan, TERRACE_H) : undefined, [plan]);
  const mats = useMemo<Mats>(() => ({
    panel: new THREE.MeshStandardMaterial({ roughness: 0.12, metalness: 0.3, emissive: "#ffd89a", emissiveIntensity: night ? 0.35 : 0 }),
    glass: new THREE.MeshStandardMaterial({ color: "#ffffff", transparent: true, opacity: 0.45, depthWrite: false, roughness: 0.15, metalness: 0.3, emissive: night ? "#ffe2a6" : "#000000", emissiveIntensity: night ? 0.25 : 0 }),
    glow: new THREE.MeshStandardMaterial({ roughness: 0.6, emissive: "#ffe2a8", emissiveIntensity: night ? 1.1 : 0.35 }),
  }), [night]);
  // The tunnel x-ray: seen through the terrain (no depth test), warm and half-transparent.
  const xray = useMemo(() => new THREE.MeshStandardMaterial({ color: "#ffffff", transparent: true, opacity: 0.6, depthTest: false, depthWrite: false, emissive: "#ffcf7a", emissiveIntensity: 0.6 }), []);
  useEffect(() => () => { mats.panel.dispose(); mats.glass.dispose(); mats.glow.dispose(); }, [mats]);
  useEffect(() => () => xray.dispose(), [xray]);
  if (!parts) return null;
  return <group name="ai-engineering-center-campus">
    {/* `hidden`: Inside on, the building gives way to its interior cutaway (CenterCutaways); the grounds and tunnel stay. */}
    {!hidden && <><Parts parts={parts.anchor} keyOf={AIENG_KEY} g={g} m={m} mats={mats} pick={pick} />
    <Parts parts={parts.annex} keyOf={AIENG_KEY} g={g} m={m} mats={mats} pick={pick} />
    <Parts parts={parts.hall} keyOf={AIENG_KEY} g={g} m={m} mats={mats} pick={pick} /></>}
    <Parts parts={parts.shared} keyOf={AIENG_KEY} g={g} m={m} mats={mats} pick={pick} />
    {inside && <Instanced items={parts.xray} geometry={g.box} material={xray} shadow={false} />}
  </group>;
}
