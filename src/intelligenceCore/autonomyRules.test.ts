import { describe, expect, it } from "vitest";
import { ceilingRefusals, DEFAULT_SETTINGS, type AutonomySettings } from "./autonomyRules";

// The ceiling the site enforces on the missions engine: it only ever lowers what the engine allows.

const NOW = Date.parse("2026-12-10T12:00:00Z");
const at = (level: AutonomySettings["level"], over: Partial<AutonomySettings> = {}) => ({ ...DEFAULT_SETTINGS, level, ...over });
const live = { mode: "live" as const, autonomy: 2 as const, budgetUsd: 2, tasks: 6, deadline: null, now: NOW };

describe("autonomy ceiling", () => {
  it("lets Supervised execution run a live mission at engine level 2 inside the budget", () => {
    expect(ceilingRefusals(at(3), live)).toEqual([]);
  });

  it("holds live work below Supervised execution, and all work at Advisory", () => {
    expect(ceilingRefusals(at(2), live).join(" ")).toMatch(/live missions need Supervised/);
    expect(ceilingRefusals(at(2), { ...live, mode: "dry_run" })).toEqual([]);
    expect(ceilingRefusals(at(1), { ...live, mode: "dry_run" }).join(" ")).toMatch(/only advises/);
  });

  it("refuses a higher engine level, budget, plan size or deadline than the ceiling allows", () => {
    expect(ceilingRefusals(at(3), { ...live, autonomy: 3 }).join(" ")).toMatch(/engine level 3.*up to 2/);
    expect(ceilingRefusals(at(4), { ...live, autonomy: 3 })).toEqual([]);
    expect(ceilingRefusals(at(3, { budgetCeilingUsd: 1 }), live).join(" ")).toMatch(/over your live ceiling of \$1\.00/);
    expect(ceilingRefusals(at(3, { maxTasks: 4 }), live).join(" ")).toMatch(/6 steps; your limit is 4/);
    expect(ceilingRefusals(at(3), { ...live, deadline: new Date(NOW + 30 * 86_400_000).toISOString() }).join(" ")).toMatch(/14 days/);
  });

  it("can't be raised past the engine's own caps by a stored value", () => {
    expect(ceilingRefusals({ ...at(4), budgetCeilingUsd: 1_000 }, { ...live, budgetUsd: 50 }).join(" ")).toMatch(/\$10\.00/);
  });
});

describe("lowering the live budget", () => {
  it("names the running live missions it would pause, and none that are dry runs or finished", async () => {
    const { pausedByBudget } = await import("./autonomyRules");
    const missions = [
      { code: "ATLAS-002", mode: "live" as const, state: "RUNNING", budgetUsd: 5 },
      { code: "ATLAS-003", mode: "live" as const, state: "COMPLETED", budgetUsd: 8 },
      { code: "ATLAS-004", mode: "dry_run" as const, state: "RUNNING", budgetUsd: 9 },
      { code: "ATLAS-005", mode: "live" as const, state: "BLOCKED", budgetUsd: 2 },
    ];
    expect(pausedByBudget(missions, 3)).toEqual([{ code: "ATLAS-002", budgetUsd: 5 }]);
    expect(pausedByBudget(missions, 5)).toEqual([]);
  });
});
