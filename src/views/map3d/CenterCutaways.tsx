import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { KitPieces } from "../office/KitPieces";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { Instanced, type Inst, type PickHandlerSet, type useGeometries, type useMaterials } from "./models";
import { BOH_KEY, type BusinessHqPlan } from "./businessHqPlan";
import { AIENG_KEY, TUNNEL, type AiEngPlan } from "./aiEngineeringPlan";
import { HQ_LEVELS, K as HK, LEVEL as HL, hqLevel, seatBohAgents } from "../office/businessHqInteriorPlan";
import { AIENG_INTERIOR_LEVELS, K as AK, LEVEL as AL, aiEngLevel, campusCentre, seatAiEngAgents } from "../office/aiEngineeringInteriorPlan";
import type { Agent } from "../../catalog/types";
import { agencyCutaway, cutawayParts, financialCutaways, galleriaCutaway, mallCutaway, stadiumCutaway, stationCutaway, type CutawayBuilding } from "./centerCutawayPlan";
import type { RailStop } from "./perimeterRailPlan";
/**
 * The Inside toggle's cutaways for the two Centers (Khaneil, Nov 28: "make the button shows the interior of all Atlas
 * buildings while viewing the exterior"). Their exteriors give way to their own interiors (businessHqInteriorPlan,
 * aiEngineeringInteriorPlan) drawn at map scale where they stand: every level stacked, with the agents at their desks,
 * when the camera is near; the ground floor's plan, desks and agents only, from further off. Instanced on the city's
 * box and cylinder, so a few draws each. Clicking any part still selects the building.
 */
export function CenterCutaways({ on, boh, ai, station, agency, mall, galleria, stadium, financial, agents, base, nearDist, g, m, night, pick }: { on: boolean; boh?: BusinessHqPlan; ai?: AiEngPlan; station?: Pick<RailStop, "point" | "yaw">; agency?: { cx: number; cz: number }; mall?: { cx: number; cz: number; rx: number; rz: number }; galleria?: Parameters<typeof galleriaCutaway>[0]; stadium?: Parameters<typeof stadiumCutaway>[0]; financial?: Parameters<typeof financialCutaways>[0]; agents: readonly Agent[]; base: number; nearDist: number; g: ReturnType<typeof useGeometries>; m: ReturnType<typeof useMaterials>; night: boolean; pick: PickHandlerSet }) {
  const buildings = useMemo<CutawayBuilding[]>(() => {
    if (!on) return [];
    const out: CutawayBuilding[] = [];
    if (boh) {
      const levels = HQ_LEVELS.map(hqLevel);
      out.push({ key: BOH_KEY, levels, seats: seatBohAgents(agents, levels).map((s) => s.seat), origin: { x: boh.x, z: boh.z }, k: HK, levelH: HL, storey: 1.25, ground: 0 });
    }
    if (ai) {
      const levels = AIENG_INTERIOR_LEVELS.map(aiEngLevel), [cx, cz] = campusCentre("anchor");
      out.push({ key: AIENG_KEY, levels, seats: seatAiEngAgents(agents, levels).map((s) => s.seat), origin: { x: ai.x + cx, z: ai.z + cz }, k: AK, levelH: AL, storey: 1.25, ground: 1, below: TUNNEL.depth });
    }
    if (station) out.push(stationCutaway(station));
    if (agency) out.push(agencyCutaway(agency, agents));
    if (mall) out.push(mallCutaway(mall));
    if (galleria) out.push(galleriaCutaway(galleria));
    if (stadium) out.push(stadiumCutaway(stadium));
    if (financial) out.push(...financialCutaways(financial, base));
    return out;
  }, [on, boh, ai, station, agency, mall, galleria, stadium, financial, base, agents]);
  // Near or far, by the camera's distance to each building, checked a few times a second; it holds a little past the edge.
  const [near, setNear] = useState<Record<string, boolean>>({});
  const tick = useRef(0);
  useFrame(({ camera }, dt) => {
    if (!buildings.length) return;
    tick.current += dt; if (tick.current < 0.25) return; tick.current = 0;
    let changed = false; const next = { ...near };
    for (const b of buildings) { const d = camera.position.distanceTo(new THREE.Vector3(b.origin.x, base, b.origin.z)), was = !!near[b.key], now = d <= nearDist * (was ? 1.15 : 1); if (now !== was) { next[b.key] = now; changed = true; } }
    if (changed) setNear(next);
  });
  const parts = useMemo(() => cutawayParts(buildings, base, near), [buildings, base, near]);
  const glass = useMemo(() => new THREE.MeshStandardMaterial({ color: "#d9e6df", transparent: true, opacity: 0.28, depthWrite: false, roughness: 0.15, metalness: 0.2 }), []);
  const glow = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.6, emissive: "#ffe2a8", emissiveIntensity: night ? 1.1 : 0.35 }), [night]);
  // The floors, furniture and frames: the city's plain look by day; after dark the offices glow warm (emissive, no lights).
  const room = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.7, emissive: "#ffcf8a", emissiveIntensity: night ? 0.09 : 0 }), [night]);
  useEffect(() => () => room.dispose(), [room]);
  useEffect(() => () => glass.dispose(), [glass]);
  useEffect(() => () => glow.dispose(), [glow]);
  const pieces = useMemo(() => parts.flatMap((p) => p.pieces), [parts]);
  if (!on) return null;
  return <group name="center-cutaways">
    {parts.map((p) => <group key={p.key}>
      <Instanced items={p.solid} geometry={g.box} material={night ? room : m.plain} pick={pick.of(p.solid.map(() => p.key))} />
      <Instanced items={p.round} geometry={g.cyl} material={night ? room : m.plain} pick={pick.of(p.round.map(() => p.key))} />
      <Instanced items={p.glass} geometry={g.box} material={glass} shadow={false} pick={pick.of(p.glass.map(() => p.key))} />
      <Instanced items={p.lights} geometry={g.box} material={glow} shadow={false} />
      <Instanced items={p.people} geometry={g.cyl} material={m.plain} pick={pick.of(p.people.map(() => p.key))} />
    </group>)}
    {pieces.length > 0 && <Suspense fallback={null}><KitPieces pieces={pieces} shadow={false} glow={night ? 0.06 : 0} /></Suspense>}
  </group>;
}
export type { Inst };
