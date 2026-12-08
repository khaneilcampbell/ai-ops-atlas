import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { EMPTY_DATA } from "../business/types";
import type { DashboardInput } from "./dashboard";
import { overviewSummary } from "./overview";
import { LIFE_STRATEGY_SEEDS } from "./seeds";
import { withStoredGoals } from "./stored";

const NOW = new Date("2026-12-05T15:00:00Z");
const input = (over: Partial<DashboardInput> = {}): DashboardInput => ({ seeds: LIFE_STRATEGY_SEEDS, measurements: [], business: EMPTY_DATA, tasks: [], agents: catalog.agents, now: NOW, ...over });
const row = (code: string, status = "active") => ({ id: "0b8f8a6e-6a51-4c1e-9d43-2f7c9e3b1a10", code, title: "x", description: null, status, target_date: "2027-06-30", target_value: "1000", baseline_value: "0", budget_limit_usd: null, owner_confirmed_at: "2026-12-01T00:00:00Z", archived_at: null, version: 1, updated_at: "2026-12-01T00:00:00Z" });

describe("Life Strategy standard overview", () => {
  it("with only drafts, says so and points at confirming first", () => {
    const s = overviewSummary(input(), 0);
    expect(s.stands.answer).toBe("0 of 10 objectives confirmed");
    expect(s.stands.detail).toMatch(/still drafts/);
    expect(s.next).toMatchObject({ answer: "Confirm your objectives", page: "Objectives" });
    expect(s.steps.map((x) => x.done)).toEqual([false, true, false, false]);
    expect(s.steps[2].status).toBe("After step 1");
  });

  it("puts decisions next once objectives are confirmed, and counts missing numbers", () => {
    const seeds = withStoredGoals(LIFE_STRATEGY_SEEDS, LIFE_STRATEGY_SEEDS.filter((x) => x.level === "annual").map((x) => row(x.code)));
    const s = overviewSummary(input({ seeds }), 2);
    expect(s.stands.answer).toBe("10 of 10 objectives confirmed");
    expect(s.next).toMatchObject({ answer: "Decide what's waiting for you", detail: "2 items waiting", page: "Decisions" });
    expect(s.steps[2].status).toMatch(/need a number this month/);
  });

  it("never invents work: no tasks means zero done and zero open", () => {
    const s = overviewSummary(input(), 0);
    expect(s.moving).toMatchObject({ answer: "0 agent tasks done in 30 days", detail: "0 open" });
  });
  it("adds a step for objectives saved from Mission Control while any wait (Atlas Intelligence 2.0 Phase 9)", () => {
    const s = overviewSummary(input({ objectives: [{ code: "OBJ-001", status: "proposed", target_date: null }, { code: "OBJ-002", status: "active", target_date: null }] }), 0);
    expect(s.steps.map((x) => [x.n, x.title])).toEqual([
      [1, "Confirm your objectives"],
      [2, "Confirm objectives saved from Mission Control"],
      [3, "Decide what's waiting for you"],
      [4, "Record this month's verified numbers"],
      [5, "Read the weekly review"],
    ]);
    expect(s.steps[1].status).toBe("1 objective waiting");
    expect(overviewSummary(input({ objectives: [{ code: "OBJ-002", status: "active", target_date: null }] }), 0).steps).toHaveLength(4);
  });
});
