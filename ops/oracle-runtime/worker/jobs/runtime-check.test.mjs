import { describe, expect, it } from "vitest";
import { JOBS } from "../worker.mjs";
import { checkReport, runtimeCheck } from "./runtime-check.mjs";

// The worker side of the Oracle infrastructure check (Khaneil, 2027-01-02): no model, no tools, one context call.

const job = { job_id: "j1", work: "operations.runtime_check", agent_id: "site-builder", envelope: { mission_code: "ATLAS-030" } };
const ctx = { work: "operations.runtime_check", agent_id: "site-builder", generated_at: "2027-01-02T07:00:00.000Z", database: "reachable" };
const host = { mem_total_mb: 952, mem_used_mb: 320, disk_total_gb: 50.9, disk_used_gb: 10.7 };
const meta = { workerId: "atlas-cloud-runtime-01", executionId: "oci-atlas-cloud-runtime-01-abc", startedAt: "2027-01-02T07:00:00.000Z" };

describe("Oracle check on the worker", () => {
  it("passes when Atlas answered for this agent and the worker has room, and files a report", () => {
    const r = checkReport(job, ctx, host, { crew: true, browser: false }, meta);
    expect(r.error).toBeUndefined();
    expect(r.model_calls).toBe(0);
    expect(r.summary).toBe("Oracle check for site-builder: all 5 checks passed on atlas-cloud-runtime-01.");
    expect(r.markdown).toContain("execution oci-atlas-cloud-runtime-01-abc");
    expect(r.markdown).toContain("CrewAI crews: installed");
    expect(r.findings).toHaveLength(5);
  });

  it("fails, naming the check, when Atlas answered for another agent or the worker is short of memory", () => {
    expect(checkReport(job, { ...ctx, agent_id: "trade-desk" }, host, {}, meta).error).toBe("Oracle check for site-builder: Atlas answered for this agent failed.");
    expect(checkReport(job, ctx, { ...host, mem_used_mb: 900 }, {}, meta).error).toContain("Free memory");
    expect(checkReport(job, ctx, {}, {}, meta).error).toContain("Free memory, Free disk");
  });

  it("is a worker job that asks the site only for the job's context", async () => {
    expect(Object.keys(JOBS)).toContain("operations.runtime_check");
    const calls = [];
    const api = async (path, body) => (calls.push([path, body]), ctx);
    const r = await runtimeCheck({ job, api, meta }, {});
    expect(calls).toEqual([["context", { job_id: "j1" }]]);
    expect(r.model_calls).toBe(0);
  });
});
