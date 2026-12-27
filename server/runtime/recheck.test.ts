import { describe, expect, it } from "vitest";
import { compareReview } from "./recheck";
import { review } from "../../ops/oracle-runtime/worker/jobs/operations-review.mjs";

// Atlas reruns the worker's own rules on the records it served (Khaneil 2026-12-22, "Recheck the numbers").
const ctx = {
  work: "operations.cloud_review",
  generated_at: "2026-12-22T09:00:00Z",
  records: {
    health: { checks: [{ id: "n8n", label: "n8n workflows", state: "healthy", detail: "ok" }, { id: "github", label: "GitHub API", state: "unknown", detail: "not proven" }], credentials: [{ id: "X", label: "X key", configured: false }], metrics: { workflowSuccessRate: 0.9, workflowFailures24h: 2 } },
    open_tasks: [{ state: "ready", n: 3 }],
    missions: [{ state: "RUNNING", n: 1 }],
    runtime: { workers: [{ online: true }], jobs: { queued: 0, running: 1, failed24h: 0, expired24h: 1 } },
  },
};
const meta = { workerId: "atlas-cloud-runtime-01", executionId: "oci-1", missionCode: "ATLAS-012" };

describe("compareReview", () => {
  it("matches the worker's own report, whatever the worker's host measured", () => {
    const worker = review(ctx, { mem_used_mb: 500, mem_total_mb: 1000, disk_used_gb: 45, disk_total_gb: 50, load_1m: 0.2 }, meta);
    expect(worker.findings.some((f) => f.startsWith("Worker disk is over 80% full"))).toBe(true);
    const r = compareReview(ctx, worker);
    expect(r).toEqual({ matched: true, detail: expect.stringMatching(/^status Ready with gaps and all \d+ record-based findings match/) });
  });

  it("refuses a report that hides a finding or changes the status", () => {
    const worker = review(ctx, {}, meta);
    expect(compareReview(ctx, { ...worker, findings: worker.findings.slice(1) })).toMatchObject({ matched: false, detail: expect.stringContaining("1 finding(s) missing") });
    expect(compareReview(ctx, { ...worker, summary: worker.summary.replace("Ready with gaps", "Ready") })).toMatchObject({ matched: false, detail: expect.stringContaining("status Ready, expected Ready with gaps") });
    expect(compareReview(ctx, { ...worker, findings: [...worker.findings, "Everything is fine."] })).toMatchObject({ matched: false, detail: expect.stringContaining("1 finding(s) not in the records") });
  });

  it("refuses a report checked against different records", () => {
    const worker = review(ctx, {}, meta);
    const other = { ...ctx, records: { ...ctx.records, open_tasks: [{ state: "blocked", n: 1 }] } };
    expect(compareReview(other, worker).matched).toBe(false);
  });
});
