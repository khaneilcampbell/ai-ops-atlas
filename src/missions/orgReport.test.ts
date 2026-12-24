import { describe, expect, it } from "vitest";
import { buildOrgReport, outcomeOf, type OrgInputs } from "./orgReport";

// Shaped like ATLAS-008's real records (Dec 16-19, 2026), shortened.
const T = (id: string, plan_key: string, agent_id: string, cost_usd: number, extra: Partial<OrgInputs["tasks"][number]> = {}) => ({
  id, plan_key, title: `Step ${plan_key}`, kind: "work", department: "business_operations", work: plan_key, agent_id, state: "completed",
  attempts: 1, revisions: 0, cost_usd, started_at: "2026-12-17T01:12:58Z", finished_at: "2026-12-17T06:33:40Z", external_execution_id: "3477", error: null, reviews: null, ...extra,
});
const inputs = (): OrgInputs => ({
  mission: { code: "ATLAS-008", title: "Benjaire · Path to First Revenue", objective: "Find a product under $50.", state: "COMPLETED", mode: "live", budget_usd: 3, spent_usd: 2.2916, created_at: "2026-12-16T15:00:42Z", completed_at: "2026-12-19T07:15:17Z", state_reason: "Accepted by Khaneil" },
  tasks: [T("t1", "economics", "benjaire-ops-monitor", 0.5245, { revisions: 1, attempts: 2 }), T("t2", "consolidate", "benjaire-inquiry-manager", 0.354), T("t3", "requirements", "owner", 0)],
  events: [
    { created_at: "2026-12-16T15:02:01Z", kind: "mission.owner.approved", actor: "Khaneil (Mac app)", detail: "Approved", task_id: null },
    { created_at: "2026-12-17T06:32:45Z", kind: "message.failure_notification", actor: "benjaire-ops-monitor", detail: "The answer was cut off (max tokens). Model claude-sonnet-5-5, 81748 input and 6069 output tokens, 3 web searches, about $0.2542.", task_id: "t1" },
    { created_at: "2026-12-17T06:40:21Z", kind: "message.refused", actor: "benjaire-ops-monitor", detail: "failure_notification: business_operations isn't connected to agent_operations in this mission.", task_id: "t1" },
    { created_at: "2026-12-17T06:33:40Z", kind: "message.completion_report", actor: "benjaire-ops-monitor", detail: "Computed by Atlas from the inputs below (code, not the model).", task_id: "t1" },
    { created_at: "2026-12-19T07:15:17Z", kind: "mission.owner.accepted", actor: "Khaneil (Mac app)", detail: "Accepted by Khaneil", task_id: null },
  ],
  deliverables: [
    { deliverable_key: "unit-economics", title: "Product pricing and unit economics", version: 1, task_id: "t1", summary: "Workflow pack: net $16.00 a sale [S1].", verified: false, reason: "Sources were cited but not fact-checked.", evidence: [{ kind: "url", ref: "https://help.etsy.com/fees", title: "Etsy fees" }] },
    { deliverable_key: "commercial-launch-plan", title: "Commercial launch plan", version: 1, task_id: "t2", summary: "Recommendation: test the media kit.\n\nAtlas check: The recommendation picks \"creator media kit\", which the earlier viability result (benjaire-ops-monitor) marked NO-GO, and doesn't say why it overrides that call.", verified: false, reason: "Khaneil decides which call stands.", evidence: [] },
  ],
  reviews: [{ deliverable_key: "unit-economics", reviewer: "atlas-rules", verdict: "verification_failed", checks: [{ id: "distinct", status: "fail", detail: "Same content" }, { id: "calculations", status: "pass", detail: "ok" }], created_at: "2026-12-17T08:49:17Z" }],
});

describe("organization mission report", () => {
  it("says accepted but not verified when you accepted work that didn't pass Atlas's checks", () => {
    expect(outcomeOf(inputs())).toMatchObject({ verdict: "Accepted, not verified" });
    expect(outcomeOf(inputs()).detail).toMatch(/2 of 2 deliverables are unverified, 1 failed review/);
  });

  it("shows the team, the handoffs, the breakdowns, the checks, your decisions and every event", () => {
    const md = buildOrgReport(inputs(), "2026-12-22T12:00:00Z");
    expect(md).toContain("Andre Thompson · Business Performance Analyst");
    expect(md).toContain("Claire Dubois");
    expect(md).toContain("$2.29 of $3.00");
    expect(md).toMatch(/Cut-off answers report about \$0\.25 more; the records don't show whether/);
    expect(md).toMatch(/Pick contradicts an earlier ranking/);
    expect(md).toMatch(/1 message was refused/);
    expect(md).toMatch(/1 answer was cut off/);
    expect(md).toContain("atlas-rules: verification_failed (failed: distinct)");
    expect(md).toContain("Etsy fees: https://help.etsy.com/fees");
    expect(md).toMatch(/accepted: Accepted by Khaneil/);
    expect(md.split("## 7. Full record")[1].match(/^\| .* \| (mission|message)\./gm)).toHaveLength(5);
    expect(md).toContain("### Product pricing and unit economics (v1)");
  });

  it("labels a dry run and never calls it verified", () => {
    const i = inputs();
    i.mission.mode = "dry_run";
    expect(outcomeOf(i).verdict).toBe("Dry run: simulated, not verified");
    expect(buildOrgReport(i, "2026-12-22T12:00:00Z")).toContain("DRY RUN (simulated)");
  });

  it("says when nothing went wrong instead of leaving the section empty", () => {
    const i = inputs();
    i.events = [];
    i.deliverables = i.deliverables.map((d) => ({ ...d, summary: "Fine." }));
    expect(buildOrgReport(i, "2026-12-22T12:00:00Z")).toMatch(/## 3\. Where the team disagreed or broke down\n\n- None recorded\./);
  });

  it("takes the outcome from the Mission Receipt when it can read it, never its own guess", () => {
    const i = inputs();
    i.receipt = { outcomeLabel: "Unverified", reasons: ["11 of 12 deliverables are unverified."] };
    expect(outcomeOf(i)).toEqual({ verdict: "Unverified", detail: "11 of 12 deliverables are unverified." });
    expect(buildOrgReport(i, "2026-12-22T12:00:00Z")).toContain("**Did the team succeed?** Unverified. 11 of 12 deliverables are unverified.");
  });
});
