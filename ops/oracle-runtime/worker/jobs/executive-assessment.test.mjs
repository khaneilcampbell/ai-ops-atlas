import { describe, expect, it } from "vitest";
import { JOBS } from "../worker.mjs";
import { executiveAssessment, toExecReport } from "./executive-assessment.mjs";

// The worker side of EXEC-ASSESS-001 (ATLAS-EXEC-002): it asks the site once (no retry, so no second paid call)
// and writes the report. The site side is tested in server/runtime/executiveAssessment.test.ts.

const answered = {
  state: "answered",
  model: "claude-haiku-5-5",
  log_id: "log-1",
  usage: { input_tokens: 1200, output_tokens: 500, cost_usd: 0.0037 },
  facts: {
    collectedAt: "2026-12-30T10:00:00.000Z",
    facts: [{ id: "F-approved", label: "Approved missions with no start time", value: "ATLAS-018 approved 48 h ago" }],
    gaps: [
      { id: "G-approved-idle", severity: "medium", title: "Approved missions not started", detail: "ATLAS-018 approved over 24 h ago.", facts: ["F-approved"] },
      { id: "G-incidents", severity: "high", title: "Engineering incidents open", detail: "4 incident(s) open.", facts: ["F-incidents"] },
      { id: "G-reservations", severity: "low", title: "Model calls stuck as reserved", detail: "10 call(s) never closed.", facts: ["F-reservations"] },
    ],
    unavailable: ["cloud jobs"],
  },
  assessment: {
    summary: "Two approved missions wait on Khaneil.",
    priorities: [{ text: "Start ATLAS-018", severity: "medium", owner: "khaneil", nextAction: "Start it in Mission Control", cites: ["G-approved-idle"] }],
    decisions: [{ text: "Start ATLAS-018?", cites: ["F-approved"] }],
    unknowns: ["Why it wasn't started"],
    dropped: 3,
  },
};

describe("executive-assessment job (EXEC-ASSESS-001)", () => {
  it("is the worker's job for operations.executive_assessment", () => {
    expect(JOBS["operations.executive_assessment"]).toBe(executiveAssessment);
  });

  it("writes a cited report with the cost and the cloud execution", () => {
    const r = toExecReport(answered, { workerId: "atlas-cloud-runtime-01", executionId: "oci-x" });
    expect(r.model_calls).toBe(1);
    expect(r.summary).toBe("Executive assessment: 3 gap(s) found in code (1 high), 1 ranked priority. One Claude call, $0.0037, on cloud worker atlas-cloud-runtime-01.");
    expect(r.findings).toEqual(["Start ATLAS-018 (owner khaneil)", "Approved missions not started (G-approved-idle)", "Engineering incidents open (G-incidents)"]);
    expect(r.markdown).toContain("execution oci-x, never on Khaneil's computers. Nothing was changed.");
    expect(r.markdown).toContain("- Medium: Start ATLAS-018 Owner: khaneil. Next: Start it in Mission Control _(G-approved-idle)_");
    expect(r.markdown).toContain("3 item(s) cited nothing Atlas read");
    expect(r.markdown).toContain("Not readable this run: cloud jobs.");
  });

  it("fails with the site's reason, counting a call only when Claude answered", () => {
    expect(toExecReport({ state: "dry_run", reason: "Dry run" })).toEqual({ error: expect.stringMatching(/dry_run/), model_calls: 0 });
    expect(toExecReport({ state: "refused", reason: "No key" })).toEqual({ error: expect.stringMatching(/No key/), model_calls: 0 });
    expect(toExecReport({ state: "failed", reason: "not JSON", model: "claude-haiku-5-5" })).toMatchObject({ model_calls: 1 });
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
