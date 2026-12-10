import { describe, expect, it } from "vitest";
import { assignAgents } from "./assign";
import type { AgentReadiness } from "./agentReadiness";
import { howItRuns } from "./howItRuns";
import { planMission, validateMissionRequest } from "./planner";
import { selectStrategy } from "./strategy";
import type { MissionMode, MissionPlan } from "./types";

const plan = (template: string, mode: MissionMode, paused: string[] = []): MissionPlan => {
  const v = validateMissionRequest({ objective: "Find, price and plan one digital product to sell on Etsy.", template, budgetUsd: 3 }, Date.parse("2026-12-10T12:00:00Z"));
  if (!v.ok) throw new Error(v.problems.join(" "));
  const p = planMission(v.value);
  if (!p.ok) throw new Error(p.reason);
  const { plan: assigned, reassigned } = assignAgents(p.value.plan, {
    mode,
    rosterProjects: new Map(),
    readiness: (id): AgentReadiness => (paused.includes(id) ? "Paused" : "Available"),
  });
  return { ...assigned, strategy: selectStrategy(assigned, { mode, reassigned }) };
};

describe("How it will run, above Approve", () => {
  it("shows nothing for a plan made before strategies were saved", () => {
    expect(howItRuns(null)).toBeNull();
    const old = plan("PASSION-001", "dry_run");
    delete old.strategy;
    expect(howItRuns(old)).toBeNull();
  });

  it("names the strategy, the steps that can run and the ones that only run in a dry run, by title", () => {
    const h = howItRuns(plan("PASSION-001", "dry_run"))!;
    expect(h.strategy).toBe("Hierarchical mission");
    expect(h.why).not.toBe("");
    expect(h.whyNot.length).toBeGreaterThan(0);
    const ready = h.groups.find((g) => g.status === "ready")!;
    expect(h.groups.map((g) => g.status)).toEqual(["ready", "dry_run_only"]);
    const dryOnly = h.groups.find((g) => g.status === "dry_run_only")!.tasks.join(" | ");
    expect(dryOnly).toBe("Work out fees, margin and break-even inside the $50 ceiling | Recommend a launch price | Plan the launch for Khaneil to approve");
    expect(ready.tasks).toEqual([
      "Research demand for digital-first Etsy products in Benjaire's niche",
      "Compare existing listings: price, reviews and positioning",
      "Turn buyer reviews and questions into product requirements",
    ]);
    expect(h.limits).toMatch(/^Mission limits: /);
  });

  it("calls the live steps that won't be sent blocked, and carries the warning", () => {
    const h = howItRuns(plan("PASSION-001", "live"))!;
    expect(h.groups.map((g) => g.status)).toEqual(["ready", "blocked"]);
    expect(h.warnings.some((w) => /won't be sent/.test(w))).toBe(true);
  });

  it("lists a step given to a backup with who couldn't do it", () => {
    const h = howItRuns(plan("ATLAS-001", "dry_run", ["benjaire-inquiry-manager"]))!;
    expect(h.backups).toEqual([expect.objectContaining({ from: "benjaire-inquiry-manager", to: "benjaire-product-lab", avgScore: null })]);
    expect(h.backups[0].task).not.toBe("customer-requirements");
  });
});
