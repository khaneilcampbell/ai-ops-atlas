import { describe, expect, it } from "vitest";
import { assignAgents, rankBackups, type AssignContext } from "./assign";
import type { AgentReadiness } from "./agentReadiness";
import { checkMissionPlan } from "./graph";
import { planMission, validateMissionRequest } from "./planner";
import { recordKey } from "./strategy";
import type { MissionPlan } from "./types";

const atlas001 = (): MissionPlan => {
  const v = validateMissionRequest({ objective: "Research, design, validate and prepare to launch one Benjaire AI product.", template: "ATLAS-001" }, Date.parse("2026-11-30T12:00:00Z"));
  if (!v.ok) throw new Error(v.problems.join(" "));
  const p = planMission(v.value);
  if (!p.ok) throw new Error(p.reason);
  return p.value.plan;
};
const ctx = (paused: string[] = [], over: Partial<AssignContext> = {}): AssignContext => ({
  mode: "dry_run",
  rosterProjects: new Map(),
  readiness: (id): AgentReadiness => (paused.includes(id) ? "Paused" : "Available"),
  ...over,
});
const agentOf = (plan: MissionPlan, key: string) => plan.tasks.find((t) => t.key === key)!.agentId;

describe("smarter agent picking", () => {
  it("keeps every usual lead who can do the step: a plan with no problems is unchanged", () => {
    const plan = atlas001();
    const out = assignAgents(plan, ctx());
    expect(out.reassigned).toEqual([]);
    expect(out.plan.tasks.map((t) => t.agentId)).toEqual(plan.tasks.map((t) => t.agentId));
  });

  it("gives a step to a capable member of the same department when the lead is paused, and says why", () => {
    // Teams decide (Khaneil, 2026-12-11): Sofia leads Business Operations, and Claire on her team holds
    // every tool the commercial steps need.
    const plan = atlas001();
    expect(agentOf(plan, "pricing")).toBe("commerce-operations-manager");
    const out = assignAgents(plan, ctx(["commerce-operations-manager"]));
    expect(agentOf(out.plan, "pricing")).toBe("benjaire-inquiry-manager");
    expect(agentOf(out.plan, "launch-plan")).toBe("benjaire-inquiry-manager");
    expect(out.reassigned).toEqual([
      expect.objectContaining({ task: "pricing", work: "commercial.pricing", from: "commerce-operations-manager", to: "benjaire-inquiry-manager" }),
      expect.objectContaining({ task: "launch-plan", work: "commercial.strategy", from: "commerce-operations-manager", to: "benjaire-inquiry-manager" }),
    ]);
    expect(out.reassigned[0].reason).toMatch(/commerce-operations-manager is Paused; benjaire-inquiry-manager holds every tool/);
    // The input plan is never changed in place.
    expect(agentOf(plan, "pricing")).toBe("commerce-operations-manager");
    // The new plan still passes every check, and the decision shows the change.
    const checked = checkMissionPlan(out.plan, { budgetUsd: 50, rosterProjects: new Map(), reassigned: out.reassigned });
    expect(checked.ok).toBe(true);
    if (checked.ok) expect(checked.value.strategy?.reassigned).toHaveLength(2);
  });

  it("no longer borrows Leila for Claire's work: they are on different teams now", () => {
    const out = assignAgents(atlas001(), ctx(["benjaire-inquiry-manager"]));
    expect(agentOf(out.plan, "customer-requirements")).toBe("benjaire-inquiry-manager");
    expect(out.reassigned).toEqual([]);
  });

  it("leaves the step with its lead when no one else can do it, so the existing checks explain why", () => {
    const out = assignAgents(atlas001(), ctx(["development-hub-lead"]));
    expect(agentOf(out.plan, "prototype")).toBe("development-hub-lead");
    expect(out.reassigned).toEqual([]);
  });

  it("never gives work to the agent who reviews it", () => {
    const plan = atlas001();
    const reviewed: MissionPlan = {
      ...plan,
      tasks: [
        ...plan.tasks,
        { ...plan.tasks.find((t) => t.key === "quality-review")!, key: "requirements-check", reviews: "customer-requirements", dependsOn: ["customer-requirements"], agentId: "benjaire-product-lab" },
      ],
    };
    const out = assignAgents(reviewed, ctx(["benjaire-inquiry-manager"]));
    expect(agentOf(out.plan, "customer-requirements")).toBe("benjaire-inquiry-manager");
    expect(out.reassigned).toEqual([]);
  });

  it("prefers the best saved track record, then more scored steps, then the department's order", () => {
    const records = new Map([
      [recordKey("a", "research.market"), { scored: 2, avgScore: 70 }],
      [recordKey("b", "research.market"), { scored: 5, avgScore: 90 }],
      [recordKey("c", "research.market"), { scored: 9, avgScore: 70 }],
    ]);
    expect(rankBackups(["d", "a", "b", "c"], "research.market", records)).toEqual(["b", "c", "a", "d"]);
    // No record is never read as a bad one or a good one: order stays as the department lists it.
    expect(rankBackups(["x", "y"], "research.market")).toEqual(["x", "y"]);
  });

  it("shows each agent's saved track record in the assignment check", () => {
    const records = new Map([[recordKey("benjaire-product-lab", "research.market"), { scored: 3, avgScore: 82 }]]);
    const checked = checkMissionPlan(atlas001(), { budgetUsd: 50, rosterProjects: new Map(), records });
    if (!checked.ok) throw new Error(checked.problems.join(" "));
    const a = checked.value.strategy!.assignments.find((x) => x.task === "market-research")!;
    expect(a.trackRecord).toEqual({ scored: 3, avgScore: 82 });
    expect(checked.value.strategy!.assignments.find((x) => x.task === "prototype")!.trackRecord).toBeNull();
  });
});
