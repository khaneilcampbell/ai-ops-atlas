import { describe, expect, it } from "vitest";
import { runControlled } from "../controlled";
import { AGENT_GRANTS } from "../../intelligence/capabilities";
import { authorizeSkill } from "../authorize";
import { incidentInvestigation, infrastructureAnalysis, objectivePrioritization, remediationPlanning } from "./executive";

// Yusuf's five priority skills run on his real ATLAS-022 findings (skills/<id>/evals/runs.yaml).
const ATLAS_022 = {
  source: "ATLAS-022",
  findings: [
    "G-incidents · high · needs Khaneil: Engineering incidents open. 4 incident(s) open, oldest from 2026-12-05. (owner development-hub-lead)",
    "G-orphan-steps · medium · needs Khaneil: Closed missions still have open steps. 12 step(s) stay open on ATLAS-007; the records disagree with the mission state. (owner agent-operations-lead)",
    "G-jobs-failing · medium · no approval: Cloud jobs failing. 22 cloud jobs failed in 7 days. (owner atlas-health-monitor)",
    "G-eng-remediation-off · medium · needs Khaneil: Engineering auto-repair is off while incidents are open. ATLAS_ENGINEERING_ENABLED is off, so CI incidents are escalated to Khaneil instead of repaired. (owner khaneil)",
    "G-n8n-silent · low · no approval: Scheduled n8n workflows with no recent run. 2 scheduled workflow(s) have no run in the recent window: Andre · Monthly Benjaire memo, Elijah · Monthly learning plan. (owner atlas-health-monitor)",
    "G-goals-unowned · low · needs Khaneil: Active goals with no owning agent. 4 active Compass goal(s) have no owning agent. (owner agent-operations-lead)",
    "G-reservations · low · needs Khaneil: Model calls stuck as reserved. 10 call(s) never closed; they hold daily allowance. (owner atlas-health-monitor)",
  ],
};

describe("Yusuf's priority skills on ATLAS-022", () => {
  it("pass every controlled run, including the real findings", () => {
    for (const id of ["incident-investigation", "remediation-planning", "objective-prioritization", "infrastructure-analysis", "model-selection"]) {
      const r = runControlled(id)!;
      expect(r, id).not.toBeNull();
      expect(r.failures, id).toEqual([]);
      expect(r.passed, id).toBe(r.total);
    }
  });

  it("rank the high incident first, then what Yusuf owns at medium", () => {
    expect(objectivePrioritization(ATLAS_022).ranked.map((r) => r.gap)).toEqual([
      "G-incidents", "G-orphan-steps", "G-jobs-failing", "G-eng-remediation-off", "G-goals-unowned", "G-n8n-silent", "G-reservations",
    ]);
  });

  it("never claim a cause and send the high incident to Khaneil", () => {
    const out = incidentInvestigation(ATLAS_022);
    expect(out.incidents.every((i) => i.cause.status === "unverified")).toBe(true);
    expect(out.incidents.find((i) => i.gap === "G-incidents")?.escalate).toBe("khaneil");
    expect(out.incidents.find((i) => i.gap === "G-jobs-failing")?.escalate).toBe("owner");
  });

  it("plan no agent write, merge or deploy", () => {
    for (const p of remediationPlanning(ATLAS_022).plans)
      for (const s of p.steps) {
        expect(["read", "draft_pr", "write", "decision"]).toContain(s.kind);
        if (s.kind === "write" || s.kind === "decision") expect(s.actor, p.gap).toBe("khaneil");
      }
    expect(remediationPlanning(ATLAS_022).plans.find((p) => p.gap === "G-jobs-failing")?.approval).toBe("khaneil");
  });

  it("call no system healthy from silence", () => {
    const out = infrastructureAnalysis({ source: "x", findings: [] });
    expect(out.components.every((c) => c.state === "unknown")).toBe(true);
    expect(infrastructureAnalysis(ATLAS_022).not_infrastructure).toEqual(["G-orphan-steps", "G-goals-unowned"]);
  });

  it("stay unrunnable until Khaneil approves them", () => {
    for (const id of ["incident-investigation", "remediation-planning", "objective-prioritization", "infrastructure-analysis", "model-selection"]) {
      const r = authorizeSkill({ agentId: "agent-operations-lead", skillId: id, assigned: [id] });
      expect(r.ok, id).toBe(false);
      if (!r.ok) expect(r.rule).toBe("not_approved");
    }
  });

  it("leave Yusuf no grant that could change code, skills, grants, budgets or policies (B-7)", () => {
    const writes = ["engineering.implement_fix", "engineering.deliver_pr", "github.run_workflow", "shop.publish", "design.render"];
    for (const g of writes) expect(AGENT_GRANTS["agent-operations-lead"], g).not.toContain(g);
  });
});
