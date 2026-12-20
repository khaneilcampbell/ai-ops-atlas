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
    // Every PASSION-001 work kind has a live adapter (2026-12-17); the steps the template gives to agents with
    // no model grant (Mateo, the commerce operations manager) still run in a dry run only.
    // The make step (2026-12-17) runs in a dry run only until its n8n step is published.
    expect(dryOnly).toBe("Recommend a commerce platform and digital fulfillment plan | Consolidate the recommendation and implementation roadmap | Make the product file and listing images");
    expect(ready.tasks).toEqual([
      "Shortlist product opportunities with demand evidence",
      "Compare existing listings: price, reviews and positioning",
      "Turn customer inquiries, reviews and questions into requirements",
      "Model startup costs, unit economics, break-even and revenue scenarios",
      "Review the money assumptions and financial exposure (read-only)",
      "Assess commercial viability and rank go/no-go",
      "Draft the listing, product file plan, 30-day checklist and outreach",
    ]);
    expect(h.limits).toMatch(/^Mission limits: /);
  });

  it("calls the live steps that won't be sent blocked, and carries the warning", () => {
    const h = howItRuns(plan("ATLAS-001", "live"))!;
    expect(h.groups.map((g) => g.status)).toEqual(["ready", "blocked"]);
    expect(h.warnings.some((w) => /won't be sent/.test(w))).toBe(true);
  });

  it("lists a step given to a backup with who couldn't do it", () => {
    const h = howItRuns(plan("ATLAS-001", "dry_run", ["commerce-operations-manager"]))!;
    expect(h.backups).toEqual([
      expect.objectContaining({ from: "commerce-operations-manager", to: "benjaire-inquiry-manager", avgScore: null }),
      expect.objectContaining({ from: "commerce-operations-manager", to: "benjaire-inquiry-manager", avgScore: null }),
    ]);
    expect(h.backups[0].task).not.toBe("pricing");
  });
});
