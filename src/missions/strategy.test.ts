import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { rosterFromFiles } from "../../server/executive/roster";
import { checkMissionPlan, parseMissionPlan } from "./graph";
import { planMission, validateMissionRequest } from "./planner";
import { checkAssignment, selectStrategy } from "./strategy";
import { TEMPLATES } from "./templates";
import { EXECUTION_STRATEGIES, type MissionMode, type MissionPlan, type MissionTaskPlan } from "./types";

const catalogDir = new URL("../../catalog/", import.meta.url).pathname;
const files = Object.fromEntries(
  readdirSync(catalogDir)
    .filter((f) => f.endsWith(".yaml"))
    .map((f) => [f, readFileSync(join(catalogDir, f), "utf8")]),
);
const PROJECTS = new Map(rosterFromFiles(files).map((a) => [a.id, a.projectId]));
const NOW = Date.parse("2026-12-10T12:00:00Z");

/** Plan an objective the way the engine does: planner, then Atlas's checks (which add the strategy). */
function planned(objective: string, mode: MissionMode = "dry_run"): MissionPlan {
  const v = validateMissionRequest({ objective, mode }, NOW);
  if (!v.ok) throw new Error(v.problems.join(" "));
  const p = planMission(v.value);
  if (!p.ok) throw new Error(p.reason);
  const c = checkMissionPlan(p.value.plan, { budgetUsd: v.value.budgetUsd, rosterProjects: PROJECTS, mode });
  if (!c.ok) throw new Error(c.problems.join(" "));
  return c.value;
}
const strategyOf = (objective: string, mode: MissionMode = "dry_run") => planned(objective, mode).strategy!;

const task = (key: string, work: string, agentId: string, department: MissionTaskPlan["department"], dependsOn: string[] = [], extra: Partial<MissionTaskPlan> = {}): MissionTaskPlan => ({
  key,
  title: key,
  kind: "work",
  department,
  work,
  agentId,
  dependsOn,
  deliverables: [],
  acceptance: ["done"],
  maxCostUsd: 0,
  ...extra,
});
const bare = (tasks: MissionTaskPlan[]): MissionPlan => ({
  schema: "atlas-mission-plan/1",
  template: null,
  summary: "test",
  departments: [...new Set(tasks.map((t) => t.department))],
  tasks,
  successCriteria: ["done"],
  deliverables: [],
  estimatedCostUsd: 0,
  risk: { level: "low", items: [] },
});

describe("execution strategy: the simplest strategy the plan needs", () => {
  it("one agent's research stays with that agent, even across two steps", () => {
    const s = strategyOf("Research the market and competitors for a consumer tech accessory.");
    expect(s.selected).toBe("single_agent");
    expect(s.signals.agents).toBe(1);
  });
  it("independent work for different agents runs in parallel", () => {
    const s = strategyOf("Research the market and customer requirements for a desk organizer.");
    expect(s.selected).toBe("parallel_workers");
    expect(s.signals.maxParallel).toBe(2);
  });
  it("work that needs an earlier step's output is a sequential pipeline", () => {
    const s = strategyOf("Research the market, then work out the unit economics for a digital planner.");
    expect(s.selected).toBe("sequential_pipeline");
    expect(s.signals.longestChain).toBe(2);
  });
  it("a reviewed piece of work across two departments is generator and verifier", () => {
    const p = bare([
      task("plan", "mission.plan", "agent-operations-lead", "agent_operations"),
      task("health", "monitor.health", "atlas-health-monitor", "command_center", ["plan"]),
      task("security", "review.security", "soc-detection-lead", "security_infrastructure", ["health"], { kind: "review", reviews: "health" }),
    ]);
    expect(selectStrategy(p, { mode: "dry_run" }).selected).toBe("generator_verifier");
  });
  it("three departments need a hierarchical mission", () => {
    expect(strategyOf("Build a prototype of a habit tracker and check it is reliable.").selected).toBe("hierarchical_mission");
    for (const id of ["ATLAS-001", "WEB-001"]) {
      const c = checkMissionPlan(TEMPLATES[id].build(), { budgetUsd: TEMPLATES[id].budgetUsd, rosterProjects: PROJECTS });
      expect(c.ok && c.value.strategy?.selected).toBe("hierarchical_mission");
    }
  });
  it("a plan with nothing that needs reasoning is a deterministic workflow", () => {
    const p = bare([
      task("plan", "mission.plan", "agent-operations-lead", "agent_operations"),
      task("report", "mission.report", "agent-operations-lead", "agent_operations", ["plan"], { kind: "report" }),
    ]);
    const s = selectStrategy(p, { mode: "live" });
    expect(s.selected).toBe("deterministic_workflow");
    expect(s.estimatedModelCalls).toBe(0);
  });
  it("records every other strategy with a reason, the dependencies and the limits", () => {
    const s = strategyOf("Research the market, then work out the unit economics for a digital planner.");
    expect(s.alternatives.map((a) => a.strategy).sort()).toEqual(EXECUTION_STRATEGIES.filter((x) => x !== s.selected).sort());
    for (const a of s.alternatives) expect(a.whyNot.length).toBeGreaterThan(10);
    expect(s.alternatives.find((a) => a.strategy === "hierarchical_mission")?.whyNot).toMatch(/More than this plan needs/);
    expect(s.alternatives.find((a) => a.strategy === "single_agent")?.whyNot).toMatch(/^Not enough/);
    expect(s.dependencies.length).toBeGreaterThan(0);
    expect(s.policies.join(" ")).toMatch(/16 model calls/);
    expect(s.policies.join(" ")).toMatch(/Dry run: nothing leaves Atlas/);
  });
  it("is deterministic", () => {
    const o = "Research the market and customer requirements for a desk organizer.";
    expect(strategyOf(o)).toEqual(strategyOf(o));
  });
});

describe("assignments are checked against real capability", () => {
  it("live work without a verified adapter or grants is blocked; in a dry run it is dry-run only", () => {
    const live = strategyOf("Research the market, then work out the unit economics for a digital planner.", "live");
    const unit = live.assignments.find((a) => a.work === "finance.unit_economics")!;
    expect(unit.status).toBe("blocked");
    expect(unit.liveAdapter).toBe(false);
    expect(live.warnings.join(" ")).toMatch(/won't be sent: unit-economics/);
    const dry = strategyOf("Research the market, then work out the unit economics for a digital planner.");
    expect(dry.assignments.find((a) => a.work === "finance.unit_economics")!.status).toBe("dry_run_only");
    expect(dry.warnings).toEqual([]);
  });
  it("work with a verified adapter and the agent's grants is ready", () => {
    const s = strategyOf("Research the market and competitors for a consumer tech accessory.", "live");
    for (const a of s.assignments) {
      expect(a.status).toBe("ready");
      expect(a.liveAdapter).toBe(true);
      expect(a.toolsHeld.length).toBeGreaterThan(0);
    }
  });
  it("an agent with no grants is never ready for live work", () => {
    const a = checkAssignment(task("x", "research.market", "not-a-real-agent", "business_operations"), { mode: "live" });
    expect(a.status).toBe("blocked");
    expect(a.reason).toMatch(/no tool grants/);
  });
  it("lists capable department members as alternates without reassigning", () => {
    const s = strategyOf("Research the market and customer requirements for a desk organizer.");
    const customer = s.assignments.find((a) => a.work === "requirements.customer")!;
    expect(customer.agentId).toBe("benjaire-inquiry-manager");
    // Leila is on Product & Growth now (teams decide, 2026-12-11), so she is no longer Claire's backup.
    expect(customer.capableAlternates).not.toContain("benjaire-product-lab");
    const market = s.assignments.find((a) => a.work === "research.market")!;
    expect(market.agentId).toBe("benjaire-product-lab");
  });
  it("reliability is unknown, not zero, when Atlas has no record", () => {
    const p = planned("Research the market and competitors for a consumer tech accessory.");
    expect(p.strategy!.assignments.every((a) => a.reliability === null)).toBe(true);
    const s = selectStrategy(p, { mode: "dry_run", reliability: new Map([["research.market", { sent: 3, succeeded: 2 }]]) });
    expect(s.assignments.find((a) => a.work === "research.market")!.reliability).toBe(0.67);
    expect(s.rationale.join(" ")).toMatch(/known for 1 of 2/);
  });
});

describe("ready-made templates", () => {
  // Every template's plan passes the plan check, so a multi-word code (PRODUCT-INTEL-001) isn't refused as
  // "Bad template id" while the database accepts it (migration 0025).
  it("each builds a plan that parses", () => {
    for (const [code, t] of Object.entries(TEMPLATES)) {
      const parsed = parseMissionPlan(t.build());
      expect(parsed.ok ? [] : parsed.problems, code).toEqual([]);
    }
  });
});

describe("governance of the strategy record", () => {
  it("a submitted strategy is ignored and worked out again by Atlas", () => {
    const p = planned("Research the market and competitors for a consumer tech accessory.");
    const forged = { ...p, strategy: { ...p.strategy!, selected: "hierarchical_mission", warnings: [] } };
    const parsed = parseMissionPlan(forged);
    expect(parsed.ok && "strategy" in parsed.value).toBe(false);
    const c = checkMissionPlan(forged, { budgetUsd: 3, rosterProjects: PROJECTS });
    expect(c.ok && c.value.strategy?.selected).toBe("single_agent");
  });
  it("a review by the agent that did the work is flagged as not independent", () => {
    const p = bare([
      task("plan", "mission.plan", "agent-operations-lead", "agent_operations"),
      task("health", "monitor.health", "atlas-health-monitor", "command_center", ["plan"]),
      task("check", "review.reliability", "atlas-health-monitor", "command_center", ["health"], { kind: "review", reviews: "health" }),
    ]);
    expect(selectStrategy(p, { mode: "dry_run" }).warnings.join(" ")).toMatch(/isn't independent/);
  });
});

describe("pilot fixture: Benjaire Commercial Initiative 001 (Passion Product)", () => {
  // Synthetic objective only; nothing here runs live or spends.
  const objective =
    "Identify and validate a commercially viable passion product aligned with Benjaire's commerce strategy: market research, competitors, customer requirements, unit economics and pricing for a digital-first Etsy product under a $50 budget.";
  it("needs a hierarchical mission across three departments", () => {
    const s = strategyOf(objective);
    expect(s.selected).toBe("hierarchical_mission");
    expect(s.signals.departments).toBe(3);
  });
  it("shows which steps could not run live today", () => {
    const s = strategyOf(objective, "live");
    const blocked = s.assignments.filter((a) => a.status === "blocked").map((a) => a.work).sort();
    expect(blocked).toEqual(["commercial.pricing", "commercial.strategy", "finance.unit_economics"]);
    expect(s.assignments.filter((a) => a.status === "ready").map((a) => a.work).sort()).toEqual([
      "requirements.customer",
      "research.competitors",
      "research.market",
    ]);
  });
});
