import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { rosterFromFiles } from "../../server/executive/roster";
import { checkMissionPlan } from "./graph";
import { readyMade } from "./readyMade";
import { TEMPLATES } from "./templates";

// Every Ready-made chip must plan: EXEC-ASSESS-001 shipped with an estimate of $0 against a $0.01 step, so
// Atlas refused its plan live (ATLAS-020, 2026-12-30: "The plan's cost estimate doesn't match its tasks").
const catalogDir = new URL("../../catalog/", import.meta.url).pathname;
const files = Object.fromEntries(readdirSync(catalogDir).filter((f) => f.endsWith(".yaml")).map((f) => [f, readFileSync(join(catalogDir, f), "utf8")]));
const PROJECTS = new Map(rosterFromFiles(files).map((a) => [a.id, a.projectId]));

describe("Ready-made missions", () => {
  for (const r of readyMade()) {
    it(`${r.template} passes Atlas's plan checks inside its budget, live and as a dry run`, () => {
      const t = TEMPLATES[r.template]!;
      for (const mode of ["live", "dry_run"] as const) {
        const c = checkMissionPlan(t.build(), { budgetUsd: t.budgetUsd, rosterProjects: PROJECTS, mode });
        expect(c.ok ? [] : c.problems).toEqual([]);
      }
    });
  }
});
