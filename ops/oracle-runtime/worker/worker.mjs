// Atlas cloud runtime worker (Oracle Cloud, Always Free). Pulls approved mission work from Atlas over
// outbound HTTPS, runs it, reports back. Holds one key (ATLAS_RUNTIME_TOKEN), which opens only
// /api/hooks/runtime/* on the Atlas site. No inbound port, no model keys, no access to Khaneil's computers.
//
// Durable state lives in Atlas (Postgres); this process keeps none. If it dies, its claims run out and the
// mission engine retries or blocks the task. SIGTERM drains: no new claims, running jobs finish or are
// reported as failed before exit.
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { review } from "./jobs/operations-review.mjs";
import { browserVerify } from "./jobs/browser-verify.mjs";
import { publicExtract } from "./jobs/public-extract.mjs";
import { CREW_PYTHON, runCrew, toReport } from "./jobs/product-intelligence.mjs";
import { repoHealth } from "./jobs/repo-health.mjs";
import { executiveAssessment } from "./jobs/executive-assessment.mjs";
import { runtimeCheck } from "./jobs/runtime-check.mjs";
import { sample } from "./metrics.mjs";

export const VERSION = "atlas-runtime-worker/1";

/**
 * The version this worker reports in every heartbeat: VERSION plus the commit and UTC time the image was built
 * from, e.g. "atlas-runtime-worker/1+59a01fe2c1d4.20261224T0243Z". The VM's service passes both into the image
 * build (host/atlas-runtime.service, compose.yaml build args). A worker built any other way reports "+unknown",
 * so Atlas never shows a build it cannot prove (ATLAS-RUNTIME-001).
 */
export function buildVersion(env) {
  const commit = String(env.ATLAS_BUILD_COMMIT ?? "").trim().toLowerCase();
  const time = String(env.ATLAS_BUILD_TIME ?? "").trim();
  if (!/^[0-9a-f]{7,40}$/.test(commit)) return `${VERSION}+unknown`;
  return /^\d{8}T\d{4}Z$/.test(time) ? `${VERSION}+${commit.slice(0, 12)}.${time}` : `${VERSION}+${commit.slice(0, 12)}`;
}
export const HEARTBEAT_MS = 5 * 60_000;
export const POLL_MS = 60_000;
export const MAX_JOB_MS = 10 * 60_000;

/** Job modules by work kind. Must match src/missions/adapters.ts RUNTIME_ADAPTERS. */
export const JOBS = {
  "operations.cloud_review": async ({ job, api, meta }) => {
    const ctx = await api("context", { job_id: job.job_id });
    const host = await sample();
    return review(ctx, host, { ...meta, missionCode: job.envelope.mission_code, finishedAt: new Date().toISOString() });
  },
  // ATLAS-EXEC-001. Firecrawl runs on the site during "context"; this only files the result.
  "research.public_extract": async ({ job, api, meta }) => publicExtract(await api("context", { job_id: job.job_id }, { attempts: 1 }), { ...meta, missionCode: job.envelope.mission_code }),
  "qa.browser_verify": async ({ job, api, meta }) => browserVerify(await api("context", { job_id: job.job_id }), { ...meta, missionCode: job.envelope.mission_code }),
  // ATLAS-INTEL-001: Leila's CrewAI crew. Needs the crew image and ATLAS_CREW_RUNTIME=on here and on the
  // site; otherwise the job fails with the reason and nothing is spent.
  "research.product_intelligence": async ({ job, api, meta }) => {
    const ctx = await api("context", { job_id: job.job_id });
    return toReport(await runCrew({ job, context: ctx }, { timeoutMs: meta.budgetMs ?? MAX_JOB_MS }));
  },
  // ATLAS-INTEL-001: Andre + Connor operations crew, same runtime and gates. The site reads Atlas's records
  // on each model call; this worker never receives them.
  "operations.crew_health": async ({ job, api, meta }) => {
    const ctx = await api("context", { job_id: job.job_id });
    return toReport(await runCrew({ job, context: ctx }, { timeoutMs: meta.budgetMs ?? MAX_JOB_MS }));
  },
  // ENG-REPO-001: Samuel's repository health report. The site reads GitHub and makes the one Claude call.
  "engineering.repo_health": repoHealth,
  // ATLAS-EXEC-002: Yusuf's executive assessment. The site reads Atlas's records and makes the one Gemini free-tier call.
  "operations.executive_assessment": executiveAssessment,
  // Oracle infrastructure check for any agent (Khaneil, 2027-01-02). No model, no tools.
  "operations.runtime_check": (args) => runtimeCheck(args),
};

/** Job kinds this worker asks for. Browser checks only on a worker built with a browser (ATLAS_WORKER_BROWSER=on). */
export function worksFor(env, jobs = JOBS) {
  return Object.keys(jobs).filter((w) => w !== "qa.browser_verify" || String(env.ATLAS_WORKER_BROWSER ?? "").trim() === "on");
}

export function config(env) {
  const token = (env.ATLAS_RUNTIME_TOKEN ?? "").trim();
  const site = (env.ATLAS_SITE_URL ?? "").replace(/\/+$/, "");
  const workerId = env.ATLAS_WORKER_ID ?? "";
  const concurrency = Math.max(1, Math.min(2, Number(env.ATLAS_WORKER_CONCURRENCY) || 2));
  if (token.length < 32) throw new Error("ATLAS_RUNTIME_TOKEN is missing or shorter than 32 characters.");
  if (!/^https:\/\//.test(site)) throw new Error("ATLAS_SITE_URL must be an https address.");
  if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(workerId)) throw new Error("ATLAS_WORKER_ID must be a lowercase id.");
  // Reported in each heartbeat (metric crew_runtime) so Atlas only proposes crew work this host can run.
  const crew = (env.ATLAS_CREW_RUNTIME ?? "").trim().toLowerCase() === "on" && existsSync(env.ATLAS_CREW_PYTHON || CREW_PYTHON);
  return { token, site, workerId, concurrency, crew, version: buildVersion(env) };
}

export function client(cfg, fetcher = fetch) {
  return async function api(path, body, { attempts = 3 } = {}) {
    let last;
    for (let i = 0; i < attempts; i++) {
      try {
        const res = await fetcher(`${cfg.site}/api/hooks/runtime/${path}`, {
          method: "POST",
          headers: { authorization: `Bearer ${cfg.token}`, "content-type": "application/json", "user-agent": cfg.version ?? VERSION },
          body: JSON.stringify({ worker_id: cfg.workerId, ...body }),
          signal: AbortSignal.timeout(30_000),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok) return data;
        last = new Error(`${path}: ${res.status} ${data.message ?? ""}`.trim());
        if (res.status < 500) throw last; // a refusal won't change on retry
      } catch (e) {
        last = e;
        if (/: 4\d\d /.test(String(e?.message))) throw e;
      }
      await new Promise((r) => setTimeout(r, 2_000 * 2 ** i));
    }
    throw last;
  };
}

const log = (event, detail = {}) => console.log(JSON.stringify({ at: new Date().toISOString(), event, ...detail }));

export function createWorker(cfg, { api = client(cfg), jobs = JOBS, now = () => Date.now(), works = worksFor(process.env, jobs) } = {}) {
  const active = new Map();
  const counts = { completed_jobs: 0, failed_jobs: 0 };
  let state = "running";
  let stop = null;

  async function beat() {
    const metrics = await sample({ active_jobs: active.size, ...counts }).catch(() => ({ active_jobs: active.size, ...counts }));
    const r = await api("heartbeat", { state, version: cfg.version ?? VERSION, concurrency: cfg.concurrency, metrics: { ...metrics, crew_runtime: cfg.crew ? 1 : 0 } });
    stop = r.stop ?? null;
    return r;
  }

  async function run(job) {
    const executionId = `oci-${cfg.workerId}-${randomUUID().slice(0, 12)}`;
    const startedAt = new Date(now()).toISOString();
    const handler = jobs[job.work];
    const budget = Math.max(5_000, Math.min(MAX_JOB_MS, Date.parse(job.lease_until) - now() - 30_000));
    const before = await sample().catch(() => ({}));
    let result;
    try {
      if (!handler) throw new Error(`This worker has no job for "${job.work}".`);
      result = await Promise.race([
        handler({ job, api, meta: { workerId: cfg.workerId, executionId, startedAt, budgetMs: budget } }),
        new Promise((_, no) => setTimeout(() => no(new Error(`Timed out after ${Math.round(budget / 1000)} s.`)), budget).unref?.()),
      ]);
    } catch (e) {
      result = { error: e instanceof Error ? e.message : String(e) };
    }
    const after = await sample().catch(() => ({}));
    const body = result.error
      ? { job_id: job.job_id, execution_id: executionId, status: "failed", summary: result.error, findings: Array.isArray(result.findings) && result.findings.length ? result.findings : [result.error], resources: pick(after, before), model_calls: result.model_calls ?? 0 }
      : { job_id: job.job_id, execution_id: executionId, status: "completed", summary: result.summary, findings: result.findings, report_markdown: result.markdown, resources: pick(after, before), model_calls: result.model_calls ?? 0, ...(result.screenshot ? { screenshot_base64: result.screenshot.base64, screenshot_sha256: result.screenshot.sha256 } : {}) };
    const r = await api("report", body);
    if (result.error || !r.accepted) counts.failed_jobs++;
    else counts.completed_jobs++;
    log("job.reported", { job: job.job_id, work: job.work, executionId, status: body.status, accepted: r.accepted, output: r.output_id ?? null });
  }

  async function poll() {
    if (state !== "running" || stop) return 0;
    const free = cfg.concurrency - active.size;
    if (free <= 0) return 0;
    const r = await api("claim", { max: free, works });
    stop = r.stop ?? null;
    for (const job of r.jobs ?? []) {
      log("job.claimed", { job: job.job_id, work: job.work, agent: job.agent_id });
      const p = run(job).catch((e) => log("job.report_failed", { job: job.job_id, error: String(e?.message ?? e) })).finally(() => active.delete(job.job_id));
      active.set(job.job_id, p);
    }
    return (r.jobs ?? []).length;
  }

  async function drain(ms = 100_000) {
    state = "draining";
    await beat().catch(() => undefined);
    await Promise.race([Promise.allSettled([...active.values()]), new Promise((r) => setTimeout(r, ms))]);
  }

  return { beat, poll, drain, get active() { return active.size; }, get stop() { return stop; }, get state() { return state; } };
}

function pick(after, before) {
  const out = {};
  for (const k of ["cpu_pct", "mem_used_mb", "mem_total_mb", "load_1m", "disk_used_gb"]) if (Number.isFinite(after[k])) out[k] = after[k];
  if (Number.isFinite(after.net_rx_bytes) && Number.isFinite(before.net_rx_bytes)) out.net_rx_bytes = Math.max(0, after.net_rx_bytes - before.net_rx_bytes);
  if (Number.isFinite(after.net_tx_bytes) && Number.isFinite(before.net_tx_bytes)) out.net_tx_bytes = Math.max(0, after.net_tx_bytes - before.net_tx_bytes);
  return out;
}

async function main() {
  const cfg = config(process.env);
  const w = createWorker(cfg);
  let quitting = false;
  const quit = async (sig) => {
    if (quitting) return;
    quitting = true;
    log("worker.draining", { signal: sig, active: w.active });
    await w.drain();
    log("worker.stopped");
    process.exit(0);
  };
  process.on("SIGTERM", () => void quit("SIGTERM"));
  process.on("SIGINT", () => void quit("SIGINT"));
  log("worker.started", { workerId: cfg.workerId, site: cfg.site, concurrency: cfg.concurrency, version: cfg.version });
  let nextBeat = 0;
  for (;;) {
    if (quitting) return;
    try {
      if (Date.now() >= nextBeat) {
        await w.beat();
        nextBeat = Date.now() + HEARTBEAT_MS;
        if (w.stop) log("worker.stopped_by_atlas", { reason: w.stop });
      }
      await w.poll();
    } catch (e) {
      log("worker.error", { error: String(e?.message ?? e) });
    }
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main();
