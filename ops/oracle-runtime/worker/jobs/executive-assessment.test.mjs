import { describe, expect, it } from "vitest";
import { JOBS } from "../worker.mjs";
import { executiveAssessment, findingLine, toExecReport } from "./executive-assessment.mjs";

// The worker side of EXEC-ASSESS-001 (ATLAS-EXEC-002): it asks the site once (no retry, so no second model call)
// and writes the report. The site side is tested in server/runtime/executiveAssessment.test.ts.

const evidence = [{ id: "F-orphans", label: "Open steps on closed missions", value: "ATLAS-007 (CANCELLED) 12" }];
const answered = {
  state: "answered",
  model: "gemini-3.5-flash-lite",
  log_id: "log-1",
  usage: { input_tokens: 400, output_tokens: 200, cost_usd: 0 },
  facts: {
    collectedAt: "2026-12-30T10:00:00.000Z",
    facts: evidence,
    unavailable: ["github_ci"],
    tools: [
      { name: "mission_board", source: "Atlas database: missions and mission steps", state: "read", ms: 12, facts: ["F-orphans"] },
      { name: "github_ci", source: "GitHub", state: "not_connected", ms: 0, facts: [], note: "not connected" },
    ],
  },
  assessment: {
    summary: "Twelve steps are stranded on a cancelled mission.",
    findings: [
      { id: "G-orphan-steps", rank: 1, severity: "medium", problem: "ATLAS-007 still has open steps", evidence, impact: "Pending work is overstated.", action: "Fix the reject path", owner: "agent-operations-lead", approval: "khaneil", acceptance: "No closed mission has an open step.", dependsOn: [], rankedBy: "model", advice: "Close the\nsteps first" },
      { id: "G-goals-unowned", rank: 2, severity: "low", problem: "Active goals with no owning agent", evidence: [], impact: "i", action: "a", owner: "agent-operations-lead", approval: "khaneil", acceptance: "c", dependsOn: [], rankedBy: "code" },
    ],
    decisions: [{ text: "Fix the reject path", gap: "G-orphan-steps" }],
    unknowns: ["Why it wasn't started"],
    dropped: 1,
    duplicates: 0,
  },
};

describe("executive-assessment job (EXEC-ASSESS-001)", () => {
  it("writes finding lines in the shape Yusuf's profile reads (src/executive/yusufProfile.test.ts)", () => {
    expect(findingLine({ id: "G-approved-idle", severity: "high", approval: "khaneil", problem: "Approved missions never started", owner: "khaneil" })).toBe("G-approved-idle · high · needs Khaneil: Approved missions never started (owner khaneil)");
    expect(findingLine({ id: "G-goals-unowned", severity: "low", approval: "none", problem: "Active goals with no owner agent", owner: "agent-operations-lead" })).toBe("G-goals-unowned · low · no approval: Active goals with no owner agent (owner agent-operations-lead)");
    // A line break in the text would stop the profile parsing the line.
    expect(findingLine({ id: "G-a", severity: "low", approval: "none", problem: "Two\n lines  here", owner: "x" })).toBe("G-a · low · no approval: Two lines here (owner x)");
  });

  it("is the worker's job for operations.executive_assessment", () => {
    expect(JOBS["operations.executive_assessment"]).toBe(executiveAssessment);
  });

  it("writes every finding with its evidence, impact, action, owner, approval and acceptance, plus each tool's result", () => {
    const r = toExecReport(answered, { workerId: "atlas-cloud-runtime-01", executionId: "oci-x" });
    expect(r.model_calls).toBe(1);
    expect(r.summary).toBe("Executive assessment: 2 finding(s) (0 high), 1 ranked by gemini-3.5-flash-lite, $0.0000, on cloud worker atlas-cloud-runtime-01. Confidence: medium (Atlas computed the gaps from its records; a model only ranked them).");
    expect(r.findings).toEqual(["G-orphan-steps · medium · needs Khaneil: ATLAS-007 still has open steps (owner agent-operations-lead)", "G-goals-unowned · low · needs Khaneil: Active goals with no owning agent (owner agent-operations-lead)"]);
    expect(r.markdown).toContain("by 1 of 2 read-only tools. Run on cloud worker atlas-cloud-runtime-01, execution oci-x, never on Khaneil's computers. Nothing was changed.");
    for (const line of ["### 1. G-orphan-steps · Medium", "- Evidence: F-orphans (Open steps on closed missions: ATLAS-007 (CANCELLED) 12)", "- Impact: Pending work is overstated.", "- Recommended action: Fix the reject path", "- Yusuf's note (model wording, not a fact): Close the steps first", "- Owner: agent-operations-lead", "- Approval: Khaneil approves", "- Done when: No closed mission has an open step.", "- Ranked by: Atlas (not ranked by the model)"]) expect(r.markdown).toContain(line);
    expect(r.markdown).toContain("- github_ci (GitHub): not_connected, not connected, 0 ms");
    expect(r.markdown).toContain("1 ranked item(s) named a gap Atlas didn't compute");
  });

  it("fails with the site's reason, counting a call only when a model answered", () => {
    expect(toExecReport({ state: "dry_run", reason: "Dry run" })).toEqual({ error: expect.stringMatching(/dry_run/), model_calls: 0 });
    expect(toExecReport({ state: "failed", reason: "No model on Yusuf's route gave a usable answer." })).toEqual({ error: expect.stringMatching(/No model/), model_calls: 0 });
    expect(toExecReport({ state: "failed", reason: "not JSON", model: "gemini-3.5-flash-lite" })).toMatchObject({ model_calls: 1 });
    expect(toExecReport({ ...answered, model: null, assessment: { ...answered.assessment, findings: [] } })).toMatchObject({ model_calls: 0 });
  });

  it("asks for context, then one live infer with no retry", async () => {
    const calls = [];
    const api = async (path, body, opts) => {
      calls.push([path, body, opts]);
      return path === "infer" ? answered : {};
    };
    const r = await executiveAssessment({ job: { job_id: "j1" }, api, meta: { workerId: "w", executionId: "e" } });
    expect(calls).toEqual([["context", { job_id: "j1" }, undefined], ["infer", { job_id: "j1", live: true }, { attempts: 1 }]]);
    expect(r.model_calls).toBe(1);
  });
});
