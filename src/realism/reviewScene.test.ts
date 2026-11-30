import { describe, expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { buildingLayouts, floorOf, REAL_ROOM_UNITS, roomToPlan } from "./roomLayouts";
import { cutawayArchitecture, floorMetres, roomFloors } from "./ccArchitecture";
import { BASE, GALLERIA_IN, plateOf } from "../views/office/galleriaFitout";
import { GALLERIA_ATRIUM_LINE, GALLERIA_FLOORS, GALLERIA_UNITS, glassOutline } from "../views/map3d/galleriaPlan";
import { galleriaCrowd } from "../views/office/GalleriaInterior";
import { npcBase } from "../views/office/NpcCrowd";
import { PEOPLE_ASSETS } from "./assets";
import { poseAt } from "../views/office/agencyCrowdPlan";
import { floorNavigator, floorObjects } from "../interaction/commandCenterObjects";

/**
 * The whole Command Center as plain data, for the Blender review scene (assets/command-center/build_review.py): every
 * floor's height, plate, atrium, glass line, furnished rooms' stone floors, the cutaway's kit architecture and every
 * furniture placement, all in floor metres (the cutaway's frame without its scale). The same functions the app draws
 * from, so the review .blend is the app's building, not a copy of it.
 *
 * Write it: ATLAS_REVIEW_OUT=path npx vitest run src/realism/reviewScene.test.ts
 */
type Placement = { dir: string; name: string; p: [number, number, number]; yaw: number; s?: [number, number, number] };

export function reviewScene() {
  const layouts = buildingLayouts({ mission: 0, workstations: 0 });
  const floors = [0, 1, 2, 3].map((f) => {
    const placements: Placement[] = [];
    for (const l of layouts.filter((x) => floorOf(x) === f)) {
      for (const q of l.pieces.filter((x) => x.detail === "all")) {
        for (const it of q.items) {
          // Room metres to plan metres to floor metres; a room's +x is already the floor's +x.
          const [fx, fz] = floorMetres(roomToPlan(l.centre, [it.p[0], it.p[2]]));
          placements.push({ dir: q.dir, name: q.name, p: [fx, it.p[1], fz], yaw: it.yaw ?? 0, ...(it.s ? { s: it.s } : {}) });
        }
      }
    }
    for (const q of cutawayArchitecture(f, REAL_ROOM_UNITS).pieces) for (const it of q.items) placements.push({ dir: "atlas-kit", name: q.name, p: it.p, yaw: it.yaw, ...(it.s ? { s: it.s } : {}) });
    // The roaming NPCs where they stand at the start of their loops (interior units back to metres), facing their way.
    galleriaCrowd(f, 0, REAL_ROOM_UNITS).forEach((person, i) => { const q = poseAt(person, 0); placements.push({ dir: "cc-people", name: PEOPLE_ASSETS[npcBase(f, i)], p: [q.x / GALLERIA_IN.k, q.y / GALLERIA_IN.k, q.z / GALLERIA_IN.k], yaw: q.yaw + Math.PI }); });
    const info = GALLERIA_FLOORS.find((x) => x.floor === f);
    return {
      floor: f,
      label: f === 0 ? "Basement" : info?.label ?? `Floor ${f}`,
      y: BASE[f] / GALLERIA_IN.k,
      height: GALLERIA_IN.heights[f] / GALLERIA_IN.k,
      plate: plateOf(f).map(floorMetres),
      glass: f >= 1 ? glassOutline(f - 1).map(floorMetres) : [],
      rooms: roomFloors(f, REAL_ROOM_UNITS),
      // The Interaction Engine's objects on this floor (phase 4 review): where each is used and where people step in.
      anchors: floorObjects(f, [], floorNavigator(f)).map((o) => ({ id: o.id, type: o.type, at: o.anchor.position, approach: o.anchor.approach })),
      otherRooms: GALLERIA_UNITS.filter((u) => u.floor === f && !REAL_ROOM_UNITS.includes(u.id)).map((u) => ({ id: u.id, name: u.name, poly: u.poly.map(floorMetres) })),
      placements,
    };
  });
  return { units: "metres, +y up, floor frame: plan (px, py) -> (40 - px, py - 30)", atrium: GALLERIA_ATRIUM_LINE.map(floorMetres), floors };
}

describe("Command Center review scene export", () => {
  it("covers every floor, and every furnished room's furniture and architecture", () => {
    const s = reviewScene();
    expect(s.floors).toHaveLength(4);
    for (const f of s.floors.slice(1)) {
      expect(f.placements.some((p) => p.name === "partition_low")).toBe(true);
      expect(f.placements.some((p) => p.name === "door_low")).toBe(true);
    }
    expect(s.floors[3].placements.filter((p) => p.name === "workstation").length).toBeGreaterThan(20);
    for (const f of s.floors) expect(f.placements.some((p) => p.dir === "cc-people"), `floor ${f.floor} NPCs`).toBe(true);
    if (process.env.ATLAS_REVIEW_OUT) writeFileSync(process.env.ATLAS_REVIEW_OUT, JSON.stringify(s));
  });
});
