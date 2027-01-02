import { describe, expect, it } from "vitest";
import { causeOf, diagnose, fingerprint, normalizeError, RETRY_CAP, type FailureRecord } from "./diagnosis";

// Sanitized fixtures shaped like the runtime_jobs and n8n failures in RUNTIME-001 (Dec 26) and the
// Dec 31 engineering analysis. Ids and times are made up.
const job = (n: number, error: string, work = "crew.research", at = `2027-01-01T0${n}:00:00Z`): FailureRecord => ({ source: "runtime", subject: work, at, error, executionId: `job-${work}-${n}`, url: null });

describe("failure diagnosis", () => {
  it("groups many failures into their few causes", () => {
    const failures = [
      job(1, "Gemini 429 RESOURCE_EXHAUSTED: quota exceeded for requests per day"),
      job(2, "google.api_core: Quota exceeded (free tier), retry in 41s"),
      job(3, "ModuleNotFoundError: No module named 'atlas_crews'"),
      job(4, "ModuleNotFoundError: No module named 'atlas_crews'"),
      job(5, "503 Service Unavailable from Hyperdrive"),
    ];
    const d = diagnose(failures, []);
    expect(d.map((x) => [x.cause.id, x.count])).toEqual([["database-unavailable", 1], ["module-missing", 2], ["free-model-quota", 2]]);
  });

  it("deduplicates the same execution and fingerprints the same failure the same way", () => {
    const a = job(1, "Timed out after 110000 ms (run 8d2340917523b6aa)");
    const b = { ...job(2, "Timed out after 95000 ms (run 11aa2340917523b6)"), executionId: "job-other" };
    expect(fingerprint(a)).toBe(fingerprint(b));
    expect(diagnose([a, a, b], [])[0].count).toBe(2);
    expect(fingerprint({ ...a, subject: "crew.other" })).not.toBe(fingerprint(a));
  });

  it("redacts secrets and emails from the excerpt and the task", () => {
    const d = diagnose([job(1, "401 Unauthorized for key sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789 sent by someone@example.com")], [])[0];
    expect(d.excerpt).not.toContain("sk-ant");
    expect(d.excerpt).not.toContain("someone@example.com");
    expect(d.task.description).not.toContain("sk-ant");
    expect(normalizeError("a@b.co 2027-01-01T01:02:03Z 12345")).toBe("[email] <time> <n>");
  });

  it("classifies with fixed rules and never auto-retries what a retry can't fix", () => {
    expect(causeOf("No module named x")).toMatchObject({ id: "module-missing", cls: "config", retries: 0 });
    expect(causeOf("403 Forbidden")).toMatchObject({ id: "credential", cls: "auth", owner: "khaneil", retries: 0 });
    expect(causeOf("No report before the claim ran out.")).toMatchObject({ id: "lease-expired", cls: "uncertain" });
    const quota = diagnose([job(1, "RESOURCE_EXHAUSTED")], [])[0];
    expect(quota.retry).toMatchObject({ eligible: false, maxAttempts: 0, waitFor: "the provider's daily reset" });
    const unknown = diagnose([job(1, "Something odd happened in step 4")], [])[0];
    expect(unknown.cause.id).toBe("unknown-permanent");
    expect(unknown.retry.eligible).toBe(false);
  });

  it("bounds retries for transient causes", () => {
    const d = diagnose([job(1, "503 Service Unavailable")], [])[0];
    expect(d.retry.eligible).toBe(true);
    expect(d.retry.maxAttempts).toBeLessThanOrEqual(RETRY_CAP);
  });

  it("makes one approval-only task per cause, deduplicated by intake key", () => {
    const d = diagnose([job(1, "No module named x"), job(2, "No module named x")], []);
    expect(d).toHaveLength(1);
    expect(d[0].task).toMatchObject({ requiresApproval: true, source: "system", intakeKey: `self-heal:${d[0].fingerprint}`, maxAttempts: 1 });
    expect(d[0].task.description).toContain("No agent changes a live workflow");
  });

  it("verifies a fix only by later successes with no recurrence", () => {
    const f = [job(1, "No module named x")];
    const fp = diagnose(f, [])[0].fingerprint;
    const ok = (h: number) => ({ source: "runtime" as const, subject: "crew.research", at: `2027-01-01T1${h}:00:00Z` });
    expect(diagnose(f, [])[0].verification.state).toBe("unverified");
    expect(diagnose(f, [ok(1)], { [fp]: "2027-01-01T05:00:00Z" })[0].verification).toMatchObject({ state: "verifying", successesSinceFix: 1 });
    expect(diagnose(f, [ok(1), ok(2), ok(3)], { [fp]: "2027-01-01T05:00:00Z" })[0].verification.state).toBe("fixed");
    const again = [...f, job(9, "No module named x", "crew.research", "2027-01-01T12:30:00Z")];
    expect(diagnose(again, [ok(1), ok(2), ok(3)], { [fp]: "2027-01-01T05:00:00Z" })[0].verification.state).toBe("recurring");
  });

  it("keeps only https run links without query strings", () => {
    const d = diagnose([{ ...job(1, "503"), url: "https://khancam15.app.n8n.cloud/workflow/x/executions/1?token=abc" }, { ...job(2, "503"), url: "https://khancam15.app.n8n.cloud/workflow/x/executions/2" }], [])[0];
    expect(d.executions.map((e) => e.url)).toEqual(["https://khancam15.app.n8n.cloud/workflow/x/executions/2", null]);
  });
});

describe("record mappers", () => {
  it("reads runtime jobs: failed and claimed-then-expired count, queue deadlines and cancels don't", async () => {
    const { fromRuntimeJobs } = await import("./diagnosis");
    const r = fromRuntimeJobs([
      { id: "1", work: "w", state: "failed", finished_at: "2027-01-01T01:00:00Z", error: "503" },
      { id: "2", work: "w", state: "expired", finished_at: "2027-01-01T02:00:00Z", error: "No report before the claim ran out." },
      { id: "3", work: "w", state: "expired", finished_at: "2027-01-01T03:00:00Z", error: "Not claimed before the task deadline." },
      { id: "4", work: "w", state: "cancelled", finished_at: "2027-01-01T04:00:00Z", error: null },
      { id: "5", work: "w", state: "reported", finished_at: "2027-01-01T05:00:00Z", error: null },
      { id: "6", work: "w", state: "queued", finished_at: null, error: null },
    ]);
    expect(r.failures.map((f) => f.executionId)).toEqual(["1", "2"]);
    expect(r.successes).toHaveLength(1);
  });

  it("reads n8n executions with a run link per failure", async () => {
    const { fromN8nExecutions } = await import("./diagnosis");
    const r = fromN8nExecutions([
      { id: "9", workflowId: "abc", status: "error", stoppedAt: "2027-01-01T01:00:00Z", lastNodeExecuted: "Ask Claude", error: "401" },
      { id: "10", workflowId: "abc", status: "success", stoppedAt: "2027-01-01T02:00:00Z" },
    ]);
    expect(r.failures[0]).toMatchObject({ step: "Ask Claude", url: "https://khancam15.app.n8n.cloud/workflow/abc/executions/9" });
    expect(r.successes).toHaveLength(1);
  });
});

describe("real failures, 2026-12-30 to 2027-01-02", () => {
  it("maps every real runtime failure to a known cause and groups them", async () => {
    const { fromRuntimeJobs } = await import("./diagnosis");
    const data = (await import("./fixtures/runtime-failures-2027-01-02.json")).default as unknown as { rows: [string, string, string, string | null][] };
    const rows = data.rows.map(([work, state, finished_at, error], n) => ({ id: `row-${n + 1}`, work, state, finished_at, error }));
    const { failures, successes } = fromRuntimeJobs(rows);
    expect(failures).toHaveLength(49);
    expect(successes).toHaveLength(6);
    const d = diagnose(failures, successes);
    expect(d.filter((x) => x.cause.id.startsWith("unknown-"))).toEqual([]);
    const byCause: Record<string, number> = {};
    for (const x of d) byCause[x.cause.id] = (byCause[x.cause.id] ?? 0) + x.count;
    expect(byCause).toEqual({ "free-model-quota": 20, "quality-checks": 9, "no-evidence": 4, "model-busy": 5, "budget-stop": 3, "route-policy": 3, "bad-output": 2, "privacy-guard": 1, "run-limit": 1, "lease-expired": 1 });
    // No quality or quota cause is ever auto-retried.
    expect(d.filter((x) => x.retry.eligible).every((x) => x.cause.id === "model-busy")).toBe(true);
  });
});
