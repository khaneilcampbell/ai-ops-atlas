import { Suspense, useEffect, useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RealismAsset, type FurnitureAsset, type KitAsset, type MissionAsset, type StrategyAsset } from "../../realism/assets";
import { cutawayArchitecture, roomFloors } from "../../realism/ccArchitecture";
import { buildMaterialLibrary } from "../../realism/materials";
import type { GraphicsSpec } from "../../realism/graphics";
import { REAL_ROOM_UNITS, RUG_Y, buildingLayouts, floorOf, type RoomLayout } from "../../realism/roomLayouts";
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

type AnyAsset = StrategyAsset | MissionAsset | FurnitureAsset | KitAsset;
const FAR: Record<string, AnyAsset> = { exec_chair: "exec_chair_lod1", task_chair: "task_chair_lod1", bookshelf: "bookshelf_lod1" };

function Room({ layout, y, lib, shadow }: { layout: RoomLayout; y: number; lib: ReturnType<typeof buildMaterialLibrary>; shadow: boolean }) {
  const [ox, oz] = roomOrigin(layout.centre);
  return (
    <group position={[ox, y, oz]} scale={K} name={`cutaway-${layout.unit}`}>
      {layout.pieces.filter((q) => q.detail === "all").map((q) => (
        <RealismAsset key={q.name} dir={q.dir} name={(FAR[q.name] ?? q.name) as AnyAsset} items={q.items} lib={lib} cast={shadow && q.name !== "area_rug"} receive={q.name === "area_rug"} />
      ))}
    </group>
  );
}

/** The Strategy Center's polished stone under every furnished room on a floor: one merged mesh, UVs in metres as the models'. */
function stoneFloor(floor: number) {
  const geos = roomFloors(floor, REAL_ROOM_UNITS).map((poly) => {
    // Floor metres (x, z) to a shape in x/y; turned flat below, so shape y becomes z.
    const g = new THREE.ShapeGeometry(new THREE.Shape(poly.map(([x, z]) => new THREE.Vector2(x, -z))));
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position, uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) { uv[i * 2] = pos.getX(i) / 32 + 0.5; uv[i * 2 + 1] = pos.getZ(i) / 32 + 0.5; }
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    return g;
  });
  if (!geos.length) return null;
  const merged = mergeGeometries(geos);
  for (const g of geos) g.dispose();
  return merged;
}

/**
 * The Strategy Center's architecture on every furnished room of a floor (realism/ccArchitecture.ts, Blender kit pieces):
 * walnut partitions, outer glazing on the curtain wall's grid, the atrium glass front and its bronze door, and the
 * stone floor. One group for the whole floor, so each model is one draw per material however many rooms there are.
 */
function FloorArchitecture({ floor, y, lib, shadow }: { floor: number; y: number; lib: ReturnType<typeof buildMaterialLibrary>; shadow: boolean }) {
  const arch = useMemo(() => cutawayArchitecture(floor, REAL_ROOM_UNITS), [floor]);
  const stone = useMemo(() => stoneFloor(floor), [floor]);
  useEffect(() => () => stone?.dispose(), [stone]);
  // The Strategy Center's polished stone and its veining, one step lighter than inside the room (REAL_ROOM_FLOOR), so
  // the furniture still reads from above: the code-drawn stone's ground (#303238) brightened to about #4a4f53.
  const stoneMat = useMemo(() => new THREE.MeshStandardMaterial({ map: lib.stoneMap, color: new THREE.Color().setScalar(2.4), roughness: 0.3, metalness: 0.05 }), [lib]);
  useEffect(() => () => stoneMat.dispose(), [stoneMat]);
  return (
    <group position={[0, y, 0]} scale={K} name={`cutaway-architecture-${floor}`}>
      {stone && <mesh geometry={stone} material={stoneMat} position={[0, RUG_Y, 0]} receiveShadow />}
      {/* Only the walnut walls cast shadows: glass doesn't, and every shadow caster is one more draw per material. */}
      {arch.pieces.map((q) => <RealismAsset key={q.name} dir="atlas-kit" name={q.name} items={q.items} lib={lib} cast={shadow && q.name === "partition_low"} receive={false} />)}
    </group>
  );
}

/** How many desks each room has taken, as everywhere else: seatCommandCenterAgents fills desks in order, Mission Control first. */
export function busyDesks(agents: readonly Agent[]) {
  const seats = seatCommandCenterAgents(agents);
  const of = (room: string) => seats.filter((s) => s.room === room).length;
  return { mission: of(CC_DESK_ROOMS[0].room), workstations: of(CC_DESK_ROOMS[1].room) };
}

export default function CutawayRooms({ floor, y, spec, night, agents }: { floor: number; y: number; spec: GraphicsSpec; night: boolean; agents: readonly Agent[] }) {
  const lib = useMemo(() => buildMaterialLibrary(spec, night), [spec, night]);
  useEffect(() => () => lib.dispose(), [lib]);
  const layouts = useMemo(() => {
    return buildingLayouts(busyDesks(agents)).filter((l) => floorOf(l) === floor);
  }, [agents, floor]);
  const shadow = spec.shadowMap > 0;
  return (
    <Suspense fallback={null}>
      <FloorArchitecture floor={floor} y={y} lib={lib} shadow={shadow} />
      {layouts.map((l) => <Room key={l.unit} layout={l} y={y} lib={lib} shadow={shadow} />)}
    </Suspense>
  );
}
