import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TEMPLATE_CODE, parseMissionPlan } from "./graph";
import { TEMPLATES } from "./templates";

// PRODUCT-INTEL-001 was refused twice in production (2026-12-20/21): first by the database's
// missions_template_check, then by the plan check here, which still allowed one dash only.
describe("mission template codes", () => {
  const migration = readFileSync(new URL("../../db/migrations/0025_mission_template_codes.sql", import.meta.url), "utf8");
  const dbRule = new RegExp(/template ~ '([^']+)'/.exec(migration)![1]);

  it("uses the same rule as the database", () => {
    expect(TEMPLATE_CODE.source).toBe(dbRule.source.replace("[0-9]", "\\d"));
  });

  it("accepts every template Atlas ships, in code and in the database", () => {
    for (const id of Object.keys(TEMPLATES)) {
      expect(TEMPLATE_CODE.test(id), id).toBe(true);
      expect(dbRule.test(id), id).toBe(true);
    }
  });

  it("lets every template's own plan through the plan check", () => {
    for (const [id, t] of Object.entries(TEMPLATES)) {
      const r = parseMissionPlan(JSON.parse(JSON.stringify(t.build())));
      const bad = r.ok ? [] : r.problems.filter((p) => /template/i.test(p));
      expect(bad, id).toEqual([]);
    }
  });
});
