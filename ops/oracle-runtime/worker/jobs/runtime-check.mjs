// Oracle infrastructure check for one agent (Khaneil, 2027-01-02: "get all my agents to run a test on oracle so
// we know that the infrastructure is set up for them to run"). The worker has already claimed this agent's job;
// it asks Atlas for the job's context (proving the site, its key and the database answer for this agent), then
// checks it has room to work. No tools, no model, no outside call besides Atlas. It says the infrastructure is
// ready for the agent, not that the agent's own work is good.
import { existsSync } from "node:fs";
import { sample } from "../metrics.mjs";
import { CREW_PYTHON } from "./product-intelligence.mjs";

/** Free memory and disk a job needs on the worker (MB, GB). The small VM has about 952 MB in all. */
export const NEEDS = { memFreeMb: 150, diskFreeGb: 2 };

const mb = (v) => (Number.isFinite(v) ? `${Math.round(v)} MB` : "unknown");
const gb = (v) => (Number.isFinite(v) ? `${v.toFixed(1)} GB` : "unknown");

/**
 * The checks and the report, from what the site answered and what the host measured. Pure, so it can be tested offline.
 * `tools` says which optional runtimes this worker has (crew, browser); they're reported, never required.
 */
export function checkReport(job, ctx, host, tools, meta = {}) {
  const free = Number.isFinite(host.mem_total_mb) && Number.isFinite(host.mem_used_mb) ? host.mem_total_mb - host.mem_used_mb : NaN;
  const disk = Number.isFinite(host.disk_total_gb) && Number.isFinite(host.disk_used_gb) ? host.disk_total_gb - host.disk_used_gb : NaN;
  const checks = [
    { name: "Job claimed by the cloud worker", ok: true, detail: `${meta.workerId ?? "?"} claimed job ${job.job_id}` },
    { name: "Atlas answered for this agent", ok: ctx?.work === job.work && ctx?.agent_id === job.agent_id, detail: ctx?.agent_id ? `context for ${ctx.agent_id} at ${ctx.generated_at ?? "?"}` : "no context" },
    { name: "Atlas's database reachable", ok: ctx?.database === "reachable", detail: ctx?.database ?? "not reported" },
    { name: "Free memory", ok: free >= NEEDS.memFreeMb, detail: `${mb(free)} free of ${mb(host.mem_total_mb)} (needs ${NEEDS.memFreeMb} MB)` },
    { name: "Free disk", ok: disk >= NEEDS.diskFreeGb, detail: `${gb(disk)} free of ${gb(host.disk_total_gb)} (needs ${NEEDS.diskFreeGb} GB)` },
  ];
  const failed = checks.filter((c) => !c.ok);
  const agent = job.agent_id;
  const lines = [
    `# Oracle check: ${agent}`,
    "",
    failed.length ? `${failed.length} of ${checks.length} checks failed, so the cloud worker isn't ready for ${agent} yet.` : `All ${checks.length} checks passed: the Oracle cloud worker is set up to run ${agent}'s work.`,
    "",
    `Run on cloud worker ${meta.workerId ?? "?"}, execution ${meta.executionId ?? "?"}, started ${meta.startedAt ?? "?"}, never on Khaneil's computers. No AI model, no tools, $0.`,
    "",
    "## Checks",
    ...checks.map((c) => `- ${c.ok ? "Passed" : "Failed"}: ${c.name} (${c.detail})`),
    "",
    "## Optional runtimes on this worker",
    `- CrewAI crews: ${tools.crew ? "installed" : "not installed"}`,
    `- Sandboxed browser: ${tools.browser ? "installed" : "not installed"}`,
    "",
    "This shows the infrastructure is ready for the agent. It says nothing about the quality of the agent's own work.",
  ];
  const findings = checks.map((c) => `${c.ok ? "Passed" : "Failed"}: ${c.name} for ${agent} (${c.detail})`);
  if (failed.length) return { error: `Oracle check for ${agent}: ${failed.map((c) => c.name).join(", ")} failed.`, findings, model_calls: 0 };
  return { summary: `Oracle check for ${agent}: all ${checks.length} checks passed on ${meta.workerId ?? "the cloud worker"}.`, findings, markdown: lines.join("\n"), model_calls: 0 };
}

export async function runtimeCheck({ job, api, meta }, env = process.env) {
  const ctx = await api("context", { job_id: job.job_id });
  const host = await sample().catch(() => ({}));
  const tools = {
    crew: String(env.ATLAS_CREW_RUNTIME ?? "").trim().toLowerCase() === "on" && existsSync(env.ATLAS_CREW_PYTHON || CREW_PYTHON),
    browser: String(env.ATLAS_WORKER_BROWSER ?? "").trim() === "on",
  };
  return checkReport(job, ctx, host, tools, meta);
}
