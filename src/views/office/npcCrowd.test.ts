import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { galleriaCrowd, npcLabel } from "./GalleriaInterior";
import { NPC_BASES, npcBase } from "./NpcCrowd";
import { BASE } from "./galleriaFitout";
import { REAL_ROOM_UNITS } from "../../realism/roomLayouts";
import { PEOPLE_ASSETS } from "../../realism/assets";
import BUILD from "../../../assets/cc-people/build.json";
import PLAN from "../../../assets/cc-people/plan.json";
import SOURCES from "../../../assets/cc-people/SOURCES.json";

describe("Command Center NPCs (Nov 30)", () => {
  it("labels every person roaming the Command Center an NPC, with what they are doing", () => {
    for (const f of [0, 1, 2, 3]) for (const rooms of [[], REAL_ROOM_UNITS]) {
      const people = galleriaCrowd(f, BASE[f], rooms);
      expect(people.length).toBeGreaterThan(0);
      for (const p of people) {
        expect(p.role, p.id).toBe("npc");
        expect(p.label, p.id).toBeTruthy();
      }
    }
    expect(npcLabel("st0")).toBe("Driver");
    expect(npcLabel("s3")).toBe("Walking the gallery");
  });

  it("shares six base people: one in the basement, three on each other floor, all six seen", () => {
    expect(NPC_BASES[0]).toHaveLength(1);
    for (const f of [1, 2, 3]) expect(NPC_BASES[f]).toHaveLength(3);
    expect(new Set(Object.values(NPC_BASES).flat())).toEqual(new Set([0, 1, 2, 3, 4, 5]));
    for (let i = 0; i < 20; i++) expect(NPC_BASES[2]).toContain(npcBase(2, i));
    expect(PEOPLE_ASSETS).toHaveLength(PLAN.people.length);
  });

  it("ships small, colour-baked models with their walk and sit poses, rebuilt from the plan and the Higgsfield sources", () => {
    const A = BUILD.assets as Record<string, { triangles: number; bytes: number; materials: string[]; morphTargets: string[] }>;
    for (const n of PEOPLE_ASSETS) {
      expect(A[n].triangles).toBeLessThanOrEqual(3000);
      expect(A[n].materials).toEqual(["npc"]);
      expect(A[n].morphTargets).toEqual(["stride_l", "stride_r", "sit", "relax", "browse", "coffee"]);
      // The GLB itself carries both morph targets on its one primitive, and no embedded image (the CSP blocks those).
      const buf = readFileSync(`public/models/cc-people/${n}.glb`), json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString("utf8"));
      expect(json.meshes[0].primitives[0].targets).toHaveLength(6);
      expect(json.images ?? []).toHaveLength(0);
    }
    // About 200 KB each with six poses (unquantized, morph targets carry positions only); loaded only by the cutaway.
    expect(Object.values(A).reduce((s, a) => s + a.bytes, 0)).toBeLessThan(1_300_000);
    for (const [f, sha] of Object.entries(BUILD.inputs as Record<string, string>)) {
      const now = createHash("sha256").update(readFileSync(`assets/cc-people/${f}`, "utf8").replace(/\r\n/g, "\n")).digest("hex");
      expect(now, `assets/cc-people/${f} changed: rerun build_cc_people.py in Blender`).toBe(sha);
    }
  });

  it("seats the desk agents as the realistic people under their own names, not as capsules, with realism on", () => {
    const src = readFileSync("src/views/office/GalleriaInterior.tsx", "utf8");
    expect(src).toMatch(/realism\?<Suspense fallback=\{null\}><SeatedAgents/);
    expect(src).toMatch(/name:s\.agent\.name/);
  });

  it("records every generation, and stays within Khaneil's low-credit budget (about one credit a person)", () => {
    expect(SOURCES.people).toHaveLength(6);
    for (const p of SOURCES.people) { expect(p.image_job).toMatch(/^[0-9a-f-]{36}$/); expect(p.mesh_job).toMatch(/^[0-9a-f-]{36}$/); }
    expect(SOURCES.credits.total / SOURCES.people.length).toBeLessThan(1.2);
  });
});
