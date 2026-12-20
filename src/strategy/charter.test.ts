import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CHARTER_PILLAR_IDS, CHARTER_VERSION, parseCharter } from "./charter";
import { CHARTER, CHARTER_PROBLEMS, pillarForDomain, pillarsForProgram, principle } from "./charterFile";
import { LIFE_DOMAIN_IDS } from "./types";

const text = readFileSync(join(__dirname, "../../catalog/organization/charter.yaml"), "utf8");

describe("Atlas Organizational Charter (Khaneil, 2026-12-11)", () => {
  it("ships valid", () => {
    expect(CHARTER_PROBLEMS).toEqual([]);
    expect(CHARTER?.version).toBe(CHARTER_VERSION);
    expect(CHARTER?.pillars.map((p) => p.id)).toEqual([...CHARTER_PILLAR_IDS]);
  });

  it("has Khaneil's five pillars and nine principles in order", () => {
    expect(CHARTER?.pillars.map((p) => p.name)).toEqual([
      "Career acceleration",
      "Entrepreneurship",
      "Financial independence",
      "Technological innovation",
      "Personal freedom",
    ]);
    expect(CHARTER?.principles).toHaveLength(9);
    expect(principle("human-authority")?.text).toBe("Human authority over consequential decisions.");
  });

  it("puts every life domain under exactly one pillar and every program under a pillar", () => {
    for (const d of LIFE_DOMAIN_IDS) expect(pillarForDomain(d)).toBeDefined();
    expect(pillarForDomain("business")?.id).toBe("entrepreneurship");
    expect(pillarsForProgram("frontier").map((p) => p.id)).toEqual(["technological-innovation"]);
    const dup = text.replace("domains: [business]", "domains: [business, career]");
    expect(parseCharter(dup).problems).toContain("domain career is in pillars career-acceleration and entrepreneurship");
  });

  it("keeps the mission sentence and pillar details out of the public repo", () => {
    expect(CHARTER?.mission).toBe("private");
    const wording = text.replace(/^mission: private$/m, "mission: Develop and operate an intelligent digital ecosystem");
    expect(parseCharter(wording).charter).toBeNull();
    const detail = text.replace("    name: Entrepreneurship\n", "    name: Entrepreneurship\n    description: Grow the business\n");
    expect(parseCharter(detail).problems.join(" ")).toMatch(/unknown key description/);
  });

  it("never lets agents write the charter", () => {
    expect(CHARTER?.authority).toMatchObject({ edit: "owner_only", agents: "propose" });
    expect(parseCharter(text.replace("edit: owner_only", "edit: agents")).problems).toContain("authority.edit must be owner_only: only Khaneil changes the charter");
    expect(parseCharter(text.replace("agents: propose", "agents: write")).charter).toBeNull();
    expect(parseCharter(text.replace("    - change_principles\n", "")).problems).toContain("authority.never must list change_principles");
  });

  it("matches the pillar list migration 0016 allows for programs", () => {
    const mig = readFileSync(join(__dirname, "../../db/migrations/0016_strategic_foundation.sql"), "utf8");
    const allowed = /pillar text NOT NULL CHECK \(pillar IN \(([^)]*)\)\)/.exec(mig)?.[1].match(/'([^']+)'/g)?.map((x) => x.slice(1, -1));
    expect(allowed).toEqual(CHARTER?.pillars.map((p) => p.id));
  });

  it("refuses unknown programs and broken yaml", () => {
    expect(parseCharter(text.replace("programs: [genesis]", "programs: [genesis, orbit]")).problems).toContain("pillar entrepreneurship: unknown program orbit");
    expect(parseCharter("pillars: [").charter).toBeNull();
  });
});
