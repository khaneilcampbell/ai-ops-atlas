import { Suspense, useEffect, useMemo } from "react";
import { RealismAsset, type FurnitureAsset, type MissionAsset, type StrategyAsset } from "../../realism/assets";
import { buildMaterialLibrary } from "../../realism/materials";
import type { GraphicsSpec } from "../../realism/graphics";
import { meetingLayout, missionLayout, quietLayout, reviewLayout, strategyLayout, workstationsLayout, type RoomLayout } from "../../realism/roomLayouts";
import { GALLERIA_IN } from "./galleriaFitout";
import { CC_DESK_ROOMS, seatCommandCenterAgents } from "./commandCenterInteriorPlan";
import type { Agent } from "../../catalog/types";
import type { Pt } from "../map3d/roads";

/**
 * Floor 2's realistic rooms seen from above in the building cutaway (Khaneil, 2026-11-30): the very furniture and layout
 * the Strategy Center and Mission Control draw inside (realism/roomLayouts.ts), at the cutaway's scale, using the
 * medium-detail models (far chairs, no table planting). The models are the same cached GLBs, so entering a room
 * afterwards downloads nothing new.
 */
const K = GALLERIA_IN.k;
/** A room's origin in the interior: plan (cx, cy) goes through toIn, and room metres scale by k (+x is already the map's way). */
export const roomOrigin = (centre: Pt): [number, number] => [-(centre[0] - 40) * K, (centre[1] - 30) * K];
/** A room point (metres) in interior units. */
export const roomToInterior = (centre: Pt, [x, z]: readonly [number, number]): [number, number] => { const o = roomOrigin(centre); return [o[0] + x * K, o[1] + z * K]; };

const FAR: Record<string, StrategyAsset | MissionAsset> = { exec_chair: "exec_chair_lod1", task_chair: "task_chair_lod1" };

function Room({ layout, y, lib, shadow }: { layout: RoomLayout; y: number; lib: ReturnType<typeof buildMaterialLibrary>; shadow: boolean }) {
  const [ox, oz] = roomOrigin(layout.centre);
  return (
    <group position={[ox, y, oz]} scale={K} name={`cutaway-${layout.unit}`}>
      {layout.pieces.filter((q) => q.detail === "all").map((q) => (
        <RealismAsset key={q.name} dir={q.dir} name={(FAR[q.name] ?? q.name) as StrategyAsset | MissionAsset | FurnitureAsset} items={q.items} lib={lib} cast={shadow} receive={false} />
      ))}
    </group>
  );
}

/** How many desks each room has taken, as everywhere else: seatCommandCenterAgents fills desks in order, Mission Control first. */
export function busyDesks(agents: readonly Agent[]) {
  const seats = seatCommandCenterAgents(agents);
  const of = (room: string) => seats.filter((s) => s.room === room).length;
  return { mission: of(CC_DESK_ROOMS[0].room), workstations: of(CC_DESK_ROOMS[1].room) };
}

export default function CutawayRooms({ y, spec, night, agents }: { y: number; spec: GraphicsSpec; night: boolean; agents: readonly Agent[] }) {
  const lib = useMemo(() => buildMaterialLibrary(spec, night), [spec, night]);
  useEffect(() => () => lib.dispose(), [lib]);
  const layouts = useMemo(() => {
    const busy = busyDesks(agents);
    return [strategyLayout("some"), missionLayout((i) => i < busy.mission), workstationsLayout((i) => i < busy.workstations), meetingLayout(), reviewLayout(), quietLayout()];
  }, [agents]);
  const shadow = spec.shadowMap > 0;
  return (
    <Suspense fallback={null}>
      {layouts.map((l) => <Room key={l.unit} layout={l} y={y} lib={lib} shadow={shadow} />)}
    </Suspense>
  );
}
