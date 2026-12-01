import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { galleriaCrowd } from "../views/office/GalleriaInterior";
import { ATRIUM_HANDRAIL, ATRIUM_SHOE, BASE, GALLERIA_IN, REAL_ROOM_COLUMN, REAL_ROOM_FLOOR, REAL_ROOM_FRONT, REAL_ROOM_WALL, STAIR_REAL } from "../views/office/galleriaFitout";
import { NPC_SCALE, SEATED_SCALE } from "../views/office/NpcCrowd";
import { cutawayArchitecture } from "./ccArchitecture";
import { REAL_ROOM_UNITS } from "./roomLayouts";
import { CC_STYLE } from "./designSystem";
import KIT from "../../assets/atlas-kit/plan.json";

/**
 * The Command Center and NPC design-consistency audit (Khaneil, 2026-11-30; docs/realism-engine/command-center-consistency-audit.md),
 * as tests, so what it fixed stays fixed.
 */
const K = GALLERIA_IN.k;
const crosses = (a: number[], b: number[], c: number[], d: number[]) => {
  const o = (p: number[], q: number[], r: number[]) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
};

describe("Command Center design consistency (audit, Nov 30)", () => {
  it("routes every NPC round the walls and glass: rooms are entered only through their doors", () => {
    const doorHalf = (KIT.cutaway.door.width + 0.1) / 2;
    for (const f of [0, 1, 2, 3]) {
      const edges = cutawayArchitecture(f, REAL_ROOM_UNITS).edges, bad: string[] = [];
      for (const p of galleriaCrowd(f, BASE[f], REAL_ROOM_UNITS)) {
        const pts = p.path.map((q) => [q[0] / K, q[2] / K]);
        pts.forEach((a, i) => {
          const b = pts[(i + 1) % pts.length];
          for (const e of edges) {
            if (!crosses(a, b, e.a, e.b)) continue;
            const den = (b[0] - a[0]) * (e.b[1] - e.a[1]) - (b[1] - a[1]) * (e.b[0] - e.a[0]);
            const t = ((e.a[0] - a[0]) * (e.b[1] - e.a[1]) - (e.a[1] - a[1]) * (e.b[0] - e.a[0])) / den;
            const hit = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
            // Through the door (it stands where the front is clear inside, not always in the middle).
            if (e.door && Math.hypot(hit[0] - e.door[0], hit[1] - e.door[1]) < doorHalf) continue;
            bad.push(`${p.id} through the ${e.kind} of ${e.unit}`);
          }
        });
      }
      expect(bad, `floor ${f}`).toEqual([]);
    }
  });

  it("draws walkers, seated agents and furniture at one scale: the cutaway's", () => {
    expect(NPC_SCALE).toBe(K);
    expect(SEATED_SCALE).toBe(K);
  });

  it("takes the cutaway's walnut, graphite and brass from the design system", () => {
    expect([REAL_ROOM_WALL, REAL_ROOM_COLUMN, REAL_ROOM_FRONT, REAL_ROOM_FLOOR]).toEqual([CC_STYLE.walnut, CC_STYLE.graphite, CC_STYLE.brass, CC_STYLE.graphiteLight]);
    expect([ATRIUM_HANDRAIL, ATRIUM_SHOE, STAIR_REAL.stringer, STAIR_REAL.rail]).toEqual([CC_STYLE.walnut, CC_STYLE.brass, CC_STYLE.walnut, CC_STYLE.brass]);
  });

  it("stands the rooms' furniture and seated agents on the raised stone floor, and the basement's on its concrete", () => {
    const cut = readFileSync("src/views/office/CutawayRooms.tsx", "utf8"), gi = readFileSync("src/views/office/GalleriaInterior.tsx", "utf8");
    expect(cut).toMatch(/lift=\{floor > 0 \? RUG_Y \* K : 0\}/);
    expect(gi).toMatch(/y:BASE\[f\]\+\(f>0\?RUG_Y\*GALLERIA_IN\.k:0\)/);
  });

  it("leaves no capsule figure where realism is on: walkers and seated agents are the realistic people", () => {
    const gi = readFileSync("src/views/office/GalleriaInterior.tsx", "utf8");
    expect(gi).toMatch(/return real\?<Suspense fallback=\{null\}><NpcCrowd/);
    expect(gi).toMatch(/realism\?<Suspense fallback=\{null\}><SeatedAgents/);
  });
});
