import { describe, expect, it } from "vitest";
import { JOBS } from "../worker.mjs";
import { repoHealth, toRepoReport } from "./repo-health.mjs";

// The worker side of ENG-REPO-001: it asks the site once (no retry, so no second paid call) and writes the report.

const answered = {
  state: "answered",
  repo: "khaneilcampbell/ai-ops-atlas",
  model: "claude-sonnet-5-5",
  log_id: "log-1",
  usage: { input_tokens: 2000, output_tokens: 600, cost_usd: 0.015 },
  facts: {
    collectedAt: "2026-12-21T12:00:00.000Z",
    requests: 8,
    facts: [{ id: "F-ci", label: "CI on the default branch", value: "5 recent completed runs, 1 failed" }],
    findings: [
      { id: "C-ci-red", severity: "high", title: "Latest CI run failed", detail: '"CI" ended failure.', facts: ["F-ci"] },
      { id: "C-no-license", severity: "low", title: "No license", detail: "Others can't tell how they may use the code.", facts: ["F-docs"] },
    ],
    unavailable: ["Dependabot alerts (the site's key can't read them)"],
  },
  assessment: {
    summary: "Active app; the latest CI run failed.",
    maturity: "active_development",
    strengths: [{ text: "Recent pushes", cites: ["F-push"] }],
    risks: [{ text: "Latest CI run failed", severity: "high", cites: ["C-ci-red"] }],
    recommendations: [{ text: "Fix the failing CI run", effort: "small", cites: ["C-ci-red"] }],
    unknowns: ["Dependabot alerts"],
    dropped: 2,
  },
};

describe("repo-health job (ENG-REPO-001)", () => {
  it("is the worker's job for engineering.repo_health", () => {
    expect(JOBS["engineering.repo_health"]).toBe(repoHealth);
  });

  it("writes a cited report with the cost and the cloud execution", () => {
    const r = toRepoReport(answered, { workerId: "atlas-cloud-runtime-01", executionId: "oci-x" });
    expect(r.model_calls).toBe(1);
    expect(r.summary).toBe("khaneilcampbell/ai-ops-atlas: active_development. 2 code finding(s) (1 high), 1 recommendation(s). One Claude call, $0.0150, on cloud worker atlas-cloud-runtime-01.");
    expect(r.findings).toEqual(["Latest CI run failed (C-ci-red)", "Fix the failing CI run"]);
    expect(r.markdown).toContain("execution oci-x, never on Khaneil's computers");
    expect(r.markdown).toContain("- Fix the failing CI run (effort: small) _(C-ci-red)_");
    expect(r.markdown).toContain("2 claim(s) cited nothing Atlas read");
    expect(r.markdown).toContain("Not readable this run: Dependabot alerts");
  });

  it("fails with the site's reason, counting a call only when Claude answered", () => {
    expect(toRepoReport({ state: "dry_run", reason: "Dry run" })).toEqual({ error: expect.stringMatching(/dry_run/), model_calls: 0 });
    expect(toRepoReport({ state: "refused", reason: "No key" })).toEqual({ error: expect.stringMatching(/No key/), model_calls: 0 });
    expect(toRepoReport({ state: "failed", reason: "not JSON", model: "claude-sonnet-5-5" })).toMatchObject({ model_calls: 1 });
  });

  it("asks for context, then one live infer with no retry", async () => {
    const calls = [];
    const api = async (path, body, opts) => {
      calls.push([path, body, opts]);
      return path === "infer" ? answered : {};
    };
    const r = await repoHealth({ job: { job_id: "j1" }, api, meta: { workerId: "w", executionId: "e" } });
    expect(calls).toEqual([["context", { job_id: "j1" }, undefined], ["infer", { job_id: "j1", live: true }, { attempts: 1 }]]);
    expect(r.model_calls).toBe(1);
  });
});
