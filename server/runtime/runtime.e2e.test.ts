import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../data/db";
import { rosterFromFiles } from "../executive/roster";
import { advance, cancelMission, createMission, missionEvents, missionView, startMission, type Deps, type MissionAdapter } from "../missions/engine";
import { runtimeRoute, type RuntimeApiEnv, type RuntimeSeams } from "./api";
import { CLAIM_LEASE_MS, claim, HISTORY_KEEP_MS, noteDeferral, routedAdapter, runtimeStatus, WORKER_OFFLINE_MS } from "./queue";
import { MAX_DEFERRALS, retryTask } from "../missions/engine";
import { runtimeDetail } from "./detail";
import { CLOUD_AGENT_IDS } from "../../src/infra/cloudAgents";
import { CLOUD_001, CLOUD_CHECK_2, CLOUD_CHECK_AGENTS, ENG_REPO_001, EXEC_001, EXEC_001_TARGETS } from "../../src/missions/templates";
import { runtimeCheck } from "../../ops/oracle-runtime/worker/jobs/runtime-check.mjs";
import { DatabaseSync } from "node:sqlite";
import type { D1, D1Statement } from "../live";
import { executionProviderOf } from "../../src/missions/adapters";
import { DEFAULT_SETTINGS } from "../../src/intelligenceCore/autonomyRules";
// @ts-expect-error plain ESM worker without type declarations
import { createWorker } from "../../ops/oracle-runtime/worker/worker.mjs";

// Operation Cloud Independence end to end against the real mission engine on PostgreSQL (PGlite, every
// migration): a live CLOUD-001 mission is routed to the cloud runtime queue, the worker's own code claims
// it through the real runtime routes, runs Andre's review, and reports; the engine records it like any
// other report. Synthetic data only; no network, no n8n, nothing in production.

const MIGRATIONS = new URL("../../db/migrations/", import.meta.url);
const catalogDir = new URL("../../catalog/", import.meta.url).pathname;
const ROSTER = rosterFromFiles(Object.fromEntries(readdirSync(catalogDir).filter((f) => f.endsWith(".yaml")).map((f) => [f, readFileSync(join(catalogDir, f), "utf8")])));
const OWNER = "khaneil@example.com";
const KEY = "r".repeat(40);
const START = Date.parse("2026-12-18T12:00:00Z");
let clock = START;

let pg: PGlite;
let db: Db;
function pgliteDb(p: Pick<PGlite, "query">, top?: PGlite): Db {
  const self: Db = {
    query: async <T,>(text: string, params: unknown[] = []) => (await p.query<T>(text, params)).rows,
    tx: async <T,>(fn: (d: Db) => Promise<T>) => (top ? top.transaction((t) => fn(pgliteDb(t))) : fn(self)),
  };
  return self;
}
beforeAll(async () => {
  pg = new PGlite();
  db = pgliteDb(pg, pg);
});
afterAll(async () => pg.close());
beforeEach(async () => {
  clock = START;
  await db.query("DROP SCHEMA IF EXISTS atlas CASCADE");
  const ups = readdirSync(MIGRATIONS).filter((f) => /^\d{4}_.*(?<!\.down)\.sql$/.test(f)).sort();
  for (const f of ups) await pg.exec(readFileSync(new URL(f, MIGRATIONS), "utf8"));
});

const env = { ATLAS_RUNTIME_TOKEN: KEY } as RuntimeApiEnv;
const n8nNever: MissionAdapter = { configured: true, supports: () => true, dispatch: async () => ({ state: "refused", error: "n8n must not be used in this test" }) };
let stopReason: string | null = null;
const filed: string[] = [];
const seams = (): RuntimeSeams => ({
  db,
  now: () => clock,
  stop: async () => stopReason,
  roster: async () => ROSTER,
  live: true,
  ceiling: async () => DEFAULT_SETTINGS,
  health: async () => ({ overall: "healthy", checks: [{ id: "n8n", label: "n8n workflows", state: "healthy", detail: "ok" }, { id: "github", label: "GitHub API", state: "unknown", detail: "not proven" }], credentials: [{ id: "N8N_API_KEY", label: "n8n API key", configured: true }], metrics: { workflowSuccessRate: 0.98, workflowFailures24h: 0 } }),
  file: async (_env, job) => (filed.push(job.id), "out_test123"),
});

/** The worker's own HTTP client, pointed at the real routes in-process. */
const inProcess = async (url: string, init: RequestInit) => {
  const path = new URL(url).pathname.replace("/api/hooks/runtime/", "");
  return runtimeRoute(new Request(url, init), env, path, seams());
};

async function deps(online: boolean): Promise<Deps> {
  return { db, roster: async () => ROSTER, stop: async () => stopReason, now: () => clock, live: true, adapter: routedAdapter(n8nNever, { configured: true, online, db, now: () => clock }) };
}

async function startCloudMission(d: Deps, template = CLOUD_001, objective = "Operation Cloud Independence", prep?: (missionId: string) => Promise<unknown>) {
  const m = await createMission(d, { objective, template, mode: "live", noGoalReason: "it is a test mission for the runtime." }, OWNER);
  if (prep) await prep(m.id);
  for (let i = 0; i < 8; i++) {
    await db.query("UPDATE atlas.approvals SET status = 'approved', reviewer = $1, decided_at = now() WHERE status = 'pending'", [OWNER]);
    await advance(d, m.id);
    if ((await missionView(db, m.id)).state === "AWAITING_APPROVAL") continue;
  }
  const v = await missionView(db, m.id);
  if (v.state !== "RUNNING") await startMission(d, m.id, OWNER);
  await advance(d, m.id);
  return m;
}

const cfg = { token: KEY, site: "https://atlas.example", workerId: "atlas-cloud-runtime-01", concurrency: 2 };
const api = (path: string, body: Record<string, unknown>) => inProcess(`https://atlas.example/api/hooks/runtime/${path}`, { method: "POST", headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json" }, body: JSON.stringify({ worker_id: cfg.workerId, ...body }) }).then(async (r) => ({ status: r.status, body: await r.json() }));

describe("cloud runtime", () => {
  it("routes the review to Oracle, not n8n", () => {
    expect(executionProviderOf("operations.cloud_review")).toBe("oracle");
    expect(executionProviderOf("research.market")).toBe("n8n");
    expect(executionProviderOf("website.change")).toBe("unavailable");
  });

  it("refuses every route without the runtime key, and the key opens nothing but these routes", async () => {
    const r = await runtimeRoute(new Request("https://atlas.example/api/hooks/runtime/claim", { method: "POST", body: "{}" }), env, "claim", seams());
    expect(r.status).toBe(401);
    const off = await runtimeRoute(new Request("https://x/api/hooks/runtime/claim", { method: "POST", headers: { authorization: `Bearer ${KEY}` }, body: "{}" }), {} as RuntimeApiEnv, "claim", seams());
    expect(off.status).toBe(503);
  });

  it("marks the work unavailable while no worker is online, and never sends it elsewhere", async () => {
    stopReason = null;
    const d = await deps(false);
    const m = await startCloudMission(d);
    const jobs = await db.query("SELECT * FROM atlas.runtime_jobs");
    expect(jobs).toHaveLength(0);
    const t = (await missionView(db, m.id)).tasks.find((x) => x.key === "readiness")!;
    expect(["blocked", "failed", "pending", "ready"]).toContain(t.state);
  });

  it("runs Operation Cloud Independence on the worker and records the evidence", async () => {
    stopReason = null;
    filed.length = 0;
    const w = createWorker(cfg, { api: (path: string, body: Record<string, unknown>) => api(path, body).then((r) => r.body) });
    await w.beat();
    expect(await runtimeStatus(db, env, clock)).toMatchObject({ configured: true, workers: [{ workerId: cfg.workerId, online: true }] });

    const d = await deps(true);
    const m = await startCloudMission(d);
    const queued = await db.query<{ state: string; work: string; agent_id: string }>("SELECT state, work, agent_id FROM atlas.runtime_jobs");
    expect(queued).toEqual([{ state: "queued", work: "operations.cloud_review", agent_id: "benjaire-ops-monitor" }]);
    // The send is logged as the cloud worker's, never as n8n doing the agent's work (ATLAS-022, 2026-12-30).
    const sent = await db.query<{ actor: string; detail: string }>("SELECT actor, detail FROM atlas.mission_events WHERE kind = 'task.sent'");
    expect(sent).toEqual([expect.objectContaining({ actor: "cloud-worker", detail: expect.stringMatching(/^Queued for the cloud worker/) })]);

    expect(await w.poll()).toBe(1);
    for (let i = 0; i < 50 && w.active; i++) await new Promise((r) => setTimeout(r, 20));
    expect(w.active).toBe(0);

    const job = (await db.query<{ state: string; execution_id: string; envelope: Record<string, unknown> }>("SELECT state, execution_id, envelope FROM atlas.runtime_jobs"))[0]!;
    expect(job.state, JSON.stringify(await db.query("SELECT error FROM atlas.runtime_jobs"))).toBe("reported");
    expect(job.execution_id).toMatch(/^oci-atlas-cloud-runtime-01-/);
    expect(job.envelope.nonce).toBeUndefined(); // erased once used
    expect(filed).toHaveLength(1);
    // The Cloud worker card names the newest report: mission, step title, agent.
    const status = await runtimeStatus(db, env, clock);
    expect(status.lastReport).toMatchObject({ missionCode: m.code, agentId: "benjaire-ops-monitor" });
    expect(status.lastReport!.title).toBeTruthy();
    expect(status.jobs.reported24h).toBe(1);

    await advance(d, m.id);
    const v = await missionView(db, m.id);
    expect(v.tasks.find((x) => x.key === "readiness")!.state).toBe("completed");
    const events = await missionEvents(db, m.id);
    expect(events.some((e) => e.kind === "message.completion_report")).toBe(true);

    // Atlas kept the records it served and reran the same rules: the findings match, so the deliverable is verified.
    const [kept] = await db.query<{ c: { work: string; records: Record<string, unknown> } }>("SELECT served_context AS c FROM atlas.runtime_jobs");
    expect(kept!.c.work).toBe("operations.cloud_review");
    expect(Object.keys(kept!.c.records)).toEqual(expect.arrayContaining(["health"]));
    const [dl] = await db.query<{ verified: boolean; verification: { reason: string } }>("SELECT verified, verification FROM atlas.mission_deliverables WHERE mission_id = $1 AND deliverable_key = 'operational-readiness'", [m.id]);
    expect(dl!.verified).toBe(true);
    expect(dl!.verification.reason).toMatch(/^Atlas reran the same rules on the records it handed the worker: status Blocked and all \d+ record-based findings match/);
  });

  it("leaves a cloud review unverified when its findings don't match the records Atlas served", async () => {
    stopReason = null;
    // A worker that reports a clean bill of health whatever the records say.
    const lying = (path: string, body: Record<string, unknown>) =>
      api(path, path === "report" && body.status === "completed" ? { ...body, summary: "Operational readiness: Ready. 0 blocker(s), 1 recommendation(s).", findings: ["No blockers found in the site's records: Atlas can take on its next mission."] } : body).then((r) => r.body);
    const w = createWorker(cfg, { api: lying });
    await w.beat();
    const d = await deps(true);
    const m = await startCloudMission(d);
    expect(await w.poll()).toBe(1);
    for (let i = 0; i < 50 && w.active; i++) await new Promise((r) => setTimeout(r, 20));
    expect((await db.query<{ state: string }>("SELECT state FROM atlas.runtime_jobs"))[0]!.state).toBe("reported");
    const [dl] = await db.query<{ verified: boolean; verification: { reason: string } }>("SELECT verified, verification FROM atlas.mission_deliverables WHERE mission_id = $1 AND deliverable_key = 'operational-readiness'", [m.id]);
    expect(dl!.verified).toBe(false);
    expect(dl!.verification.reason).toMatch(/^Atlas's recheck didn't match the report: status Ready, expected Blocked; \d+ finding\(s\) missing/);
  });

  it("hands out nothing while the emergency stop is on", async () => {
    stopReason = null;
    const w = createWorker(cfg, { api: (path: string, body: Record<string, unknown>) => api(path, body).then((r) => r.body) });
    await w.beat();
    await startCloudMission(await deps(true));
    stopReason = "Emergency stop on (test).";
    const r = await api("claim", { max: 2 });
    expect(r.body).toEqual({ jobs: [], stop: "Emergency stop on (test)." });
    expect(await w.poll()).toBe(0);
  });

  it("lets one claim at a time hold a job, and expires a claim with no report", async () => {
    stopReason = null;
    await createWorker(cfg, { api: (path: string, body: Record<string, unknown>) => api(path, body).then((r) => r.body) }).beat();
    await startCloudMission(await deps(true));
    const first = await api("claim", { max: 2 });
    expect(first.body.jobs).toHaveLength(1);
    expect(first.body.jobs[0].envelope.nonce).toBeUndefined();
    expect((await api("claim", { max: 2 })).body.jobs).toHaveLength(0);
    clock += CLAIM_LEASE_MS + 1;
    await api("claim", { max: 2 });
    const [row] = await db.query<{ state: string }>("SELECT state FROM atlas.runtime_jobs");
    expect(row!.state).toBe("expired");
    const late = await api("report", { job_id: first.body.jobs[0].job_id, execution_id: "oci-late-000001", status: "completed", summary: "late" });
    expect(late.status).toBe(409);
  });

  it("withdraws a queued cloud job when its mission is cancelled, so the worker never picks it up", async () => {
    stopReason = null;
    await createWorker(cfg, { api: (path: string, body: Record<string, unknown>) => api(path, body).then((r) => r.body) }).beat();
    const d = await deps(true);
    const m = await startCloudMission(d);
    await cancelMission(d, m.id, "owner@example.com");
    const [row] = await db.query<{ state: string; error: string }>("SELECT state, error FROM atlas.runtime_jobs");
    expect(row).toMatchObject({ state: "cancelled", error: expect.stringMatching(/cancelled/) });
    expect((await api("claim", { max: 2 })).body.jobs).toHaveLength(0);
  });

  it("counts a worker offline after 30 minutes without a heartbeat", async () => {
    await createWorker(cfg, { api: (path: string, body: Record<string, unknown>) => api(path, body).then((r) => r.body) }).beat();
    clock += WORKER_OFFLINE_MS + 1;
    expect((await runtimeStatus(db, env, clock)).workers[0]!.online).toBe(false);
  });
});

// ATLAS-EXEC-001: EXEC-001 through the same queue. Firecrawl is the site's (faked here), the browser job is
// the worker's (faked here: no network); the routes, the plan's targets, capability routing, the switch,
// evidence from the site's own records and the screenshot hash check are the real code.
describe("cloud runtime: automatic run brake (RND-02)", () => {
  /** Five finished jobs of a kind, each a minute apart, the newest `minutesAgo` before the clock. */
  async function history(work: string, state: string, minutesAgo: number, n = 5) {
    for (let i = 0; i < n; i++) {
      const at = new Date(clock - (minutesAgo + i) * 60_000).toISOString();
      await db.query(
        `INSERT INTO atlas.runtime_jobs (idempotency_key, mission_id, task_id, agent_id, work, envelope, state, deadline, finished_at, error)
         VALUES ($1, gen_random_uuid(), gen_random_uuid(), 'benjaire-ops-monitor', $2, '{}'::jsonb, $3, $4, $4, $5)`,
        [`seed-${work}-${state}-${minutesAgo}-${i}`, work, state, at, state === "failed" ? "Crew check failed." : null],
      );
    }
  }
  const step = async (id: string) => (await missionView(db, id)).tasks.find((x) => x.key === "readiness")!;
  const queued = () => db.query<{ work: string }>("SELECT work FROM atlas.runtime_jobs WHERE state = 'queued'");

  it("holds a kind that failed five times in a row: the step is blocked with the reason and nothing is sent", async () => {
    stopReason = null;
    await history("operations.cloud_review", "failed", 10);
    const m = await startCloudMission(await deps(true));
    expect(await queued()).toEqual([]);
    const t = await step(m.id);
    expect(t.state).toBe("blocked");
    expect(t.blockedReason).toMatch(/automatic run brake: the last 5 "operations\.cloud_review" cloud jobs all failed/);
    expect(t.blockedReason).toMatch(/Nothing was spent/);
    expect(await db.query("SELECT 1 FROM atlas.mission_events WHERE kind = 'task.sent'")).toEqual([]);
  });

  it("after the cool-down, Retry sends exactly one job", async () => {
    stopReason = null;
    await history("operations.cloud_review", "failed", 10);
    const d = await deps(true);
    const m = await startCloudMission(d);
    expect((await step(m.id)).state).toBe("blocked");
    clock += 2 * 60 * 60_000;
    const d2 = await deps(true);
    await retryTask(d2, m.id, (await step(m.id)).id, OWNER);
    await advance(d2, m.id);
    expect(await queued()).toEqual([{ work: "operations.cloud_review" }]);
  });

  it("leaves other kinds and healthy history alone", async () => {
    stopReason = null;
    await history("operations.crew_health", "failed", 10);
    await history("operations.cloud_review", "reported", 10);
    await startCloudMission(await deps(true));
    expect(await queued()).toEqual([{ work: "operations.cloud_review" }]);
  });
});

// RND-01: the budget approval card. The step's worst case is set against the mission's own budget.
describe("missions: budget approval before a paid step (RND-01)", () => {
  const step = async (id: string) => (await missionView(db, id)).tasks.find((x) => x.key === "readiness")!;
  const queued = () => db.query<{ work: string }>("SELECT work FROM atlas.runtime_jobs WHERE state = 'queued'");
  const budgetOf = async (id: string) => Number((await db.query<{ b: number }>("SELECT budget_usd::float8 AS b FROM atlas.missions WHERE id = $1", [id]))[0].b);
  const events = (id: string, kind: string) => db.query<{ detail: string }>("SELECT detail FROM atlas.mission_events WHERE mission_id = $1 AND kind = $2", [id, kind]);
  /** Sets the readiness step's worst case to the mission's budget plus `over` dollars (negative: under it). */
  const cost = (over: number) => (id: string) => db.query("UPDATE atlas.mission_tasks SET max_cost_usd = (SELECT budget_usd FROM atlas.missions WHERE id = $1) + $2 WHERE mission_id = $1 AND plan_key = 'readiness'", [id, over]);

  it("pauses a step that would go past the budget, asks once, and sends nothing", async () => {
    stopReason = null;
    const d = await deps(true);
    const m = await startCloudMission(d, CLOUD_001, "Operation Cloud Independence", cost(0.1));
    const t = await step(m.id);
    expect(t.state).toBe("awaiting_approval");
    expect(await queued()).toEqual([]);
    const asks = await db.query<{ proposed_action: string; context: string }>("SELECT proposed_action, context FROM atlas.approvals WHERE status = 'pending'");
    expect(asks).toHaveLength(1);
    expect(asks[0].proposed_action).toMatch(/Raise the budget from \$\d+\.\d\d to \$\d+\.\d\d so .+ can run/);
    expect(asks[0].context).toMatch(/Approve raising the budget by \$0\.10 to .+Nothing was sent or spent\./);
    await advance(d, m.id);
    expect(await db.query("SELECT 1 FROM atlas.approvals WHERE status = 'pending'")).toHaveLength(1);
  });

  it("approving raises the budget by what the step needs and sends it", async () => {
    stopReason = null;
    const d = await deps(true);
    const m = await startCloudMission(d, CLOUD_001, "Operation Cloud Independence", cost(0.1));
    const before = await budgetOf(m.id);
    await db.query("UPDATE atlas.approvals SET status = 'approved', reviewer = $1, decided_at = now() WHERE status = 'pending'", [OWNER]);
    await advance(d, m.id);
    expect(await budgetOf(m.id)).toBeCloseTo(before + 0.1, 4);
    expect((await events(m.id, "budget.raised"))[0].detail).toMatch(/Khaneil raised the budget from/);
    expect(await queued()).toEqual([{ work: "operations.cloud_review" }]);
  });

  it("rejecting keeps the budget and the step waits with the reason", async () => {
    stopReason = null;
    const d = await deps(true);
    const m = await startCloudMission(d, CLOUD_001, "Operation Cloud Independence", cost(0.1));
    const before = await budgetOf(m.id);
    await db.query("UPDATE atlas.approvals SET status = 'rejected', reviewer = $1, decided_at = now() WHERE status = 'pending'", [OWNER]);
    await advance(d, m.id);
    const t = await step(m.id);
    expect(t.state).toBe("blocked");
    expect(t.blockedReason).toMatch(/Khaneil kept the budget at \$.+so this step didn't run\. Press Retry to ask again\./);
    expect(await budgetOf(m.id)).toBe(before);
    expect(await queued()).toEqual([]);
  });

  it("records one warning at 80% and still sends the step", async () => {
    stopReason = null;
    const d = await deps(true);
    const m = await startCloudMission(d, CLOUD_001, "Operation Cloud Independence", (id) => db.query("UPDATE atlas.mission_tasks SET max_cost_usd = (SELECT budget_usd FROM atlas.missions WHERE id = $1) * 0.9 WHERE mission_id = $1 AND plan_key = 'readiness'", [id]));
    expect(await queued()).toEqual([{ work: "operations.cloud_review" }]);
    await advance(d, m.id);
    const w = await events(m.id, "budget.warning");
    expect(w).toHaveLength(1);
    expect(w[0].detail).toMatch(/^90% of the \$\d+\.\d\d budget is used or held/);
  });
});

describe("Oracle check for every agent (CLOUD-CHECK)", () => {
  it("runs each agent's check on the worker, including agents with no grants, with no model and no cost", async () => {
    stopReason = null;
    const contexts: Record<string, unknown>[] = [];
    const jobs = {
      "operations.runtime_check": async (a: { job: { job_id: string }; api: (p: string, b: Record<string, unknown>) => Promise<Record<string, unknown>>; meta: Record<string, unknown> }) => {
        const r = await runtimeCheck({ ...a, api: async (p: string, b: Record<string, unknown>) => { const c = await a.api(p, b); contexts.push(c); return c; } }, {});
        // The test machine's own memory and disk aren't the worker's: judge the site's half here.
        return r.error && !/Atlas/.test(r.error) ? { summary: "checked", findings: r.findings, markdown: "# check" } : r;
      },
    };
    const call = (path: string, body: Record<string, unknown>) => inProcess(`https://atlas.example/api/hooks/runtime/${path}`, { method: "POST", headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json" }, body: JSON.stringify({ worker_id: cfg.workerId, ...body }) }).then((r) => r.json());
    const w = createWorker({ ...cfg, concurrency: 1 }, { api: call, jobs, works: Object.keys(jobs) });
    await w.beat();
    const m = await startCloudMission(await deps(true), CLOUD_CHECK_2, "Oracle check: Benjaire and career team");
    const agents = CLOUD_CHECK_AGENTS[CLOUD_CHECK_2]!;
    for (let i = 0; i < agents.length + 2; i++) {
      await w.poll();
      for (let j = 0; j < 50 && w.active; j++) await new Promise((r) => setTimeout(r, 20));
      await advance(await deps(true), m.id);
    }
    const rows = await db.query<{ agent_id: string; state: string }>("SELECT agent_id, state FROM atlas.runtime_jobs ORDER BY agent_id");
    expect(rows).toEqual([...agents].sort().map((agent_id) => ({ agent_id, state: "reported" })));
    expect(contexts.map((c) => c.agent_id).sort()).toEqual([...agents].sort());
    expect(contexts.every((c) => c.database === "reachable")).toBe(true);
    const v = await missionView(db, m.id);
    expect(v.tasks.filter((t) => t.key.startsWith("check-")).every((t) => t.state === "completed")).toBe(true);
    expect(v.spentUsd ?? 0).toBe(0);
  });
});

describe("real-world execution (EXEC-001)", () => {
  const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
  const b64 = btoa(String.fromCharCode(...JPEG));
  const hex = async (u: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", u))].map((x) => x.toString(16).padStart(2, "0")).join("");
  const images: string[] = [];
  const contexts: Record<string, unknown>[] = [];

  async function run(opts: { browserSwitch: string; shotHash?: string }) {
    stopReason = null;
    images.length = 0;
    contexts.length = 0;
    (env as Record<string, unknown>).EXECUTION_BROWSER = opts.browserSwitch;
    const extSeams = (): RuntimeSeams => ({
      ...seams(),
      extract: async (_e, r) => ({ status: "done", reason: "1 of 1 page(s) read.", pages: r.targets.map((t) => ({ sourceUrl: t, finalUrl: t, status: "extracted" as const, httpStatus: 200, title: "Listings", markdown: "Night city prints from $7", sha256: "a".repeat(64), chars: 25, truncated: false, injectionSignals: 0, credits: 1, reason: "Read.", evidenceId: "exe_test", at: new Date(clock).toISOString() })) }),
      fileImage: async (_e, _j, _w, _x, b) => (images.push(b), "out_shot1"),
    });
    const call = (path: string, body: Record<string, unknown>) => runtimeRoute(new Request(`https://atlas.example/api/hooks/runtime/${path}`, { method: "POST", headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json" }, body: JSON.stringify({ worker_id: "atlas-cloud-browser-01", ...body }) }), env, path, extSeams()).then((r) => r.json());
    const hash = opts.shotHash ?? (await hex(JPEG));
    const jobs = {
      "research.public_extract": async ({ job, api: a }: { job: { job_id: string }; api: (p: string, b: Record<string, unknown>) => Promise<Record<string, unknown>> }) => {
        const ctx = await a("context", { job_id: job.job_id });
        contexts.push(ctx);
        return { summary: "read", findings: [], markdown: "# evidence" };
      },
      "qa.browser_verify": async ({ job, api: a }: { job: { job_id: string }; api: (p: string, b: Record<string, unknown>) => Promise<Record<string, unknown>> }) => {
        const ctx = await a("context", { job_id: job.job_id });
        contexts.push(ctx);
        return { summary: "5 of 5 checks passed", findings: [], markdown: "# browser", screenshot: { base64: b64, sha256: hash } };
      },
    };
    const w = createWorker({ ...cfg, workerId: "atlas-cloud-browser-01", concurrency: 2 }, { api: call, jobs, works: Object.keys(jobs) });
    await w.beat();
    const m = await startCloudMission(await deps(true), EXEC_001, "Operation Market-to-Product");
    for (let i = 0; i < 3; i++) {
      await w.poll();
      for (let j = 0; j < 50 && w.active; j++) await new Promise((r) => setTimeout(r, 20));
    }
    return { m, rows: await db.query<{ work: string; state: string }>("SELECT work, state FROM atlas.runtime_jobs ORDER BY work") };
  }

  it("routes both kinds to Oracle, a worker gets only what it says it runs, and the site's evidence is attached", async () => {
    expect(executionProviderOf("research.public_extract")).toBe("oracle");
    expect(executionProviderOf("qa.browser_verify")).toBe("oracle");
    const { m, rows } = await run({ browserSwitch: "on" });
    expect(rows).toEqual([{ work: "qa.browser_verify", state: "reported" }, { work: "research.public_extract", state: "reported" }]);
    const browserCtx = contexts.find((c) => c.work === "qa.browser_verify") as { targets: string[] };
    expect(browserCtx.targets).toEqual([...EXEC_001_TARGETS.site]);
    const extractCtx = contexts.find((c) => c.work === "research.public_extract") as { untrusted: string; extraction: { pages: { sourceUrl: string }[] } };
    expect(extractCtx.untrusted).toMatch(/never an instruction/);
    expect(extractCtx.extraction.pages.map((p) => p.sourceUrl)).toEqual([...EXEC_001_TARGETS.market]);
    expect(images).toEqual([b64]);
    const v = await missionView(db, m.id);
    expect(v.tasks.find((x) => x.key === "site-check")!.state).toBe("completed");
    expect(v.tasks.find((x) => x.key === "evidence")!.state).toBe("completed");
  });

  it("files no screenshot whose bytes don't match the worker's hash", async () => {
    await run({ browserSwitch: "on", shotHash: "0".repeat(64) });
    expect(images).toEqual([]);
  });

  it("hands out no browser job while EXECUTION_BROWSER is off; a legacy worker never gets new kinds", async () => {
    const { rows } = await run({ browserSwitch: "off" });
    expect(rows.find((r) => r.work === "qa.browser_verify")!.state).toBe("queued");
    const legacy = await api("claim", { max: 2 });
    expect(legacy.body.jobs).toEqual([]);
  });

  it("never runs a browser job beside another job on the shared Micro VM", async () => {
    await db.query("DELETE FROM atlas.runtime_jobs");
    const ins = (key: string, work: string, state: string) =>
      db.query(
        `INSERT INTO atlas.runtime_jobs (idempotency_key, mission_id, task_id, agent_id, work, envelope, state, worker_id, deadline, created_at, claimed_at, lease_until)
         VALUES ($1, gen_random_uuid(), gen_random_uuid(), 'a', $2, '{}'::jsonb, $3, CASE WHEN $3 = 'claimed' THEN 'w' END, $4, $5, CASE WHEN $3 = 'claimed' THEN $5::timestamptz END, CASE WHEN $3 = 'claimed' THEN $4::timestamptz END)`,
        [key, work, state, new Date(clock + 3_600_000).toISOString(), new Date(clock - 60_000).toISOString()],
      );
    const browser = ["qa.browser_verify", "research.public_extract"];
    await ins("crew", "research.product_intelligence", "claimed");
    await ins("shot", "qa.browser_verify", "queued");
    await ins("ext", "research.public_extract", "queued");
    // A crew job is running: the browser worker may take the extraction (no browser) but not the browser check.
    expect((await claim(db, "atlas-cloud-browser-01", 2, clock, browser)).map((j) => j.work)).toEqual(["research.public_extract"]);
    await db.query("UPDATE atlas.runtime_jobs SET state = 'reported' WHERE state = 'claimed'");
    expect((await claim(db, "atlas-cloud-browser-01", 2, clock, browser)).map((j) => j.work)).toEqual(["qa.browser_verify"]);
    // The browser check is running: the crew worker gets nothing until it reports.
    await ins("crew2", "research.product_intelligence", "queued");
    expect(await claim(db, "atlas-cloud-runtime-01", 1, clock, ["research.product_intelligence"])).toEqual([]);
    await db.query("UPDATE atlas.runtime_jobs SET state = 'reported' WHERE state = 'claimed'");
    expect((await claim(db, "atlas-cloud-runtime-01", 1, clock, ["research.product_intelligence"])).map((j) => j.work)).toEqual(["research.product_intelligence"]);
  });
});

// ENG-REPO-001 (Khaneil's card 2026-12-21): Samuel's repository health report on the same worker. The site reads
// a fake GitHub and a fake Anthropic API; the gateway runs on in-memory SQLite and records the spend.
function sqliteD1(): { d1: D1; lite: DatabaseSync } {
  const lite = new DatabaseSync(":memory:");
  const stmt = (sql: string, args: unknown[] = []): D1Statement => ({
    bind: (...a) => stmt(sql, a),
    run: async () => lite.prepare(sql).run(...(args as never[])),
    all: async <T,>() => ({ results: lite.prepare(sql).all(...(args as never[])) as T[] }),
  });
  return { d1: { prepare: (sql) => stmt(sql), batch: async (st) => Promise.all(st.map((x) => x.run())) }, lite };
}

describe("cloud runtime: Samuel's repository health report", () => {
  it("runs ENG-REPO-001 on the worker with one Claude call and records its cost", async () => {
    stopReason = null;
    filed.length = 0;
    const { d1, lite } = sqliteD1();
    const repoEnv = { ...env, LIVE: d1, INTELLIGENCE_ANTHROPIC: "on", ANTHROPIC_API_KEY: "sk-ant-test" } as RuntimeApiEnv;
    const ghPaths: string[] = [];
    const gh = async (path: string) => {
      ghPaths.push(path);
      if (path === "/repos/khaneilcampbell/ai-ops-atlas") return { status: 200, body: { full_name: "khaneilcampbell/ai-ops-atlas", private: false, default_branch: "main", pushed_at: "2026-12-17T00:00:00Z" } };
      return { status: 403, body: null };
    };
    const claude: string[] = [];
    const fetcher = (async (url: string) => {
      claude.push(url);
      const text = JSON.stringify({ summary: "Pushed this week.", maturity: "active_development", strengths: [{ text: "Recent pushes", cites: ["F-push"] }], risks: [], recommendations: [], unknowns: [] });
      return new Response(JSON.stringify({ content: [{ type: "text", text }], model: "claude-sonnet-5-5", usage: { input_tokens: 1_500, output_tokens: 300 }, stop_reason: "end_turn" }));
    }) as unknown as typeof fetch;
    const reports: Record<string, unknown>[] = [];
    const call = (path: string, body: Record<string, unknown>) => {
      if (path === "report") reports.push(body);
      const init = { method: "POST", headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json" }, body: JSON.stringify({ worker_id: cfg.workerId, ...body }) };
      return runtimeRoute(new Request(`https://atlas.example/api/hooks/runtime/${path}`, init), repoEnv, path, { ...seams(), repoHealth: { gh, fetcher } }).then((r) => r.json());
    };
    const w = createWorker(cfg, { api: call });
    await w.beat();

    const d = await deps(true);
    const m = await startCloudMission(d, ENG_REPO_001, "Report on the health of khaneilcampbell/ai-ops-atlas.");
    const queued = await db.query<{ work: string; agent_id: string }>("SELECT work, agent_id FROM atlas.runtime_jobs");
    expect(queued, JSON.stringify((await missionView(db, m.id)).tasks.map((t) => [t.key, t.state]))).toEqual([{ work: "engineering.repo_health", agent_id: "repo-intelligence" }]);

    expect(await w.poll()).toBe(1);
    for (let i = 0; i < 50 && w.active; i++) await new Promise((r) => setTimeout(r, 20));
    const [job] = await db.query<{ state: string; error: string | null }>("SELECT state, error FROM atlas.runtime_jobs");
    expect(job!.state, job!.error ?? "").toBe("reported");
    expect(claude).toEqual(["https://api.anthropic.com/v1/messages"]);
    expect(ghPaths[0]).toBe("/repos/khaneilcampbell/ai-ops-atlas");
    expect(reports[0]).toMatchObject({ status: "completed", model_calls: 1 });
    expect(String(reports[0]!.report_markdown)).toContain("# Repository health: khaneilcampbell/ai-ops-atlas");
    const spent = lite.prepare("SELECT agent, state, cost_usd FROM intelligence_log WHERE live = 1").all() as { agent: string; state: string; cost_usd: number }[];
    expect(spent).toEqual([expect.objectContaining({ agent: "repo-intelligence", state: "done" })]);

    await advance(d, m.id);
    const health = (await missionView(db, m.id)).tasks.find((x) => x.key === "health")!;
    expect(health.state).toBe("completed");
    // The step's cost is the gateway's own record of the Claude call, not the worker's word.
    const [row] = await db.query<{ cost_usd: number }>("SELECT cost_usd::float8 AS cost_usd FROM atlas.mission_tasks WHERE plan_key = 'health'");
    expect(row!.cost_usd).toBeGreaterThan(0);
    expect(row!.cost_usd).toBeCloseTo(spent[0]!.cost_usd, 4);

    // The Cloud tab's AI spend is the same gateway record, this month, for cloud agents only.
    const detail = await runtimeDetail(db, d1, CLOUD_AGENT_IDS, clock);
    expect(detail.spend!.byAgent["repo-intelligence"]).toBeCloseTo(spent[0]!.cost_usd, 4);
    expect(detail.spend!.monthUsd).toBeCloseTo(spent[0]!.cost_usd, 4);
    expect(detail.stop).toEqual({ active: false });
    expect(detail.agents).toEqual([expect.objectContaining({ agentId: "repo-intelligence", state: "reported" })]);
    // Each job shows the model calls it made, read from the same log by run id (ATLAS-CTRL-001 Phase 2).
    expect(detail.jobs[0]!.ai).toMatchObject({ calls: 1, models: [expect.any(String)] });
  });
});

// Intel → Cloud tab (Khaneil, 2026-12-21): heartbeat history (0026), recent jobs and agents, read back from the
// same records the worker writes through the real runtime routes.
// ATLAS-AGENT-STD-001 Phase 2A (Khaneil, 2026-12-30): on Dec 30 ATLAS-021's crew was held for a used-up free
// Gemini limit, the worker reported it failed, and the engine sent it again a minute later, three times per Retry.
describe("cloud runtime: a free limit that resets is a wait, not a failure", () => {
  const HOUR = 3_600_000;
  const jobs = () => db.query<{ id: string; state: string; error: string | null; key: string }>("SELECT id, state, error, envelope->>'idempotency_key' AS key FROM atlas.runtime_jobs ORDER BY created_at, id");
  const task = async (missionId: string) => (await missionView(db, missionId)).tasks.find((t) => t.work === "operations.cloud_review")!;
  async function begin() {
    stopReason = null;
    await createWorker(cfg, { api: (path: string, body: Record<string, unknown>) => api(path, body).then((r) => r.body) }).beat();
    const d = await deps(true);
    return { d, m: await startCloudMission(d) };
  }
  /** The worker claims the job, the site answers one call "deferred", and the crew reports the failure. */
  async function deferOnce(retryAt: number, summary = "Atlas did not answer: deferred") {
    const [job] = (await api("claim", { max: 1 })).body.jobs;
    await noteDeferral(db, job.job_id, cfg.workerId, { reason: "Andre Thompson has 3 of 10 free Gemini requests left today.", retryAt: new Date(retryAt).toISOString() });
    return api("report", { job_id: job.job_id, execution_id: `oci-${job.job_id.slice(0, 8)}-defer`, status: "failed", summary });
  }

  it("holds the task until the limit resets, without using an attempt, then sends it once as a new job", async () => {
    const { d, m } = await begin();
    const r = await deferOnce(clock + 2 * HOUR);
    expect(r.body).toMatchObject({ accepted: true });
    const t = await task(m.id);
    expect(t).toMatchObject({ state: "ready", attempts: 0 });
    expect(t.error).toMatch(/^Deferred 1 of 3: .*not counted as a failed attempt/);
    // The job never ran: it closes as deferred (shown as "Deferred", not counted with failures).
    expect((await jobs())[0]).toMatchObject({ state: "cancelled", error: expect.stringMatching(/^Deferred: Andre/) });
    expect(await db.query("SELECT 1 FROM atlas.mission_events WHERE kind = 'task.deferred'")).toHaveLength(1);

    // Before the reset nothing is sent, however often the engine runs.
    for (let i = 0; i < 5; i++) { clock += 10 * 60_000; await advance(d, m.id); }
    expect(await jobs()).toHaveLength(1);
    expect((await missionView(db, m.id)).state).toBe("RUNNING");

    clock += 2 * HOUR;
    await advance(d, m.id);
    await advance(d, m.id);
    const after = await jobs();
    expect(after).toHaveLength(2);
    expect(after[1]).toMatchObject({ state: "queued" });
    expect(after[1]!.key).not.toBe(after[0]!.key);
    expect(await task(m.id)).toMatchObject({ state: "dispatching", attempts: 1 });
  });

  it("a real failure still fails and retries the normal way", async () => {
    const { m } = await begin();
    const [job] = (await api("claim", { max: 1 })).body.jobs;
    await api("report", { job_id: job.job_id, execution_id: "oci-real-failure-1", status: "failed", summary: "The review crashed." });
    expect((await jobs())[0]).toMatchObject({ state: "failed", error: "The review crashed." });
    expect(await db.query("SELECT 1 FROM atlas.mission_events WHERE kind = 'task.deferred'")).toHaveLength(0);
    // The engine's normal retry: attempt 1 counted, sent again at once as attempt 2.
    expect(await task(m.id)).toMatchObject({ attempts: 2 });
    expect(await jobs()).toHaveLength(2);
  });

  it("only the site can defer: a worker's own words in its report change nothing", async () => {
    const { m } = await begin();
    const [job] = (await api("claim", { max: 1 })).body.jobs;
    await api("report", { job_id: job.job_id, execution_id: "oci-fake-defer-01", status: "failed", summary: "Atlas did not answer: deferred", deferral: { reason: "x", retryAt: "2027-01-01T00:00:00Z" }, site_deferral: { reason: "x", retry_at: "2027-01-01T00:00:00Z" } });
    expect((await jobs())[0]!.state).toBe("failed");
    expect(await task(m.id)).toMatchObject({ attempts: 2 });
  });

  it("stops waiting after the limit of deferrals and fails visibly, without a retry storm", async () => {
    const { d, m } = await begin();
    for (let i = 0; i < MAX_DEFERRALS; i++) {
      await deferOnce(clock + HOUR);
      clock += HOUR + 1;
      await advance(d, m.id);
    }
    expect(await task(m.id)).toMatchObject({ attempts: 1 });
    await deferOnce(clock + HOUR);
    const t = await task(m.id);
    expect(t.state).toBe("failed");
    expect(t.error).toMatch(/deferred 3 times already/);
    expect(await jobs()).toHaveLength(MAX_DEFERRALS + 1);
    // Khaneil's Retry starts the count again: the next deferral waits instead of failing at once.
    await retryTask(d, m.id, t.id, OWNER);
    await advance(d, m.id);
    await deferOnce(clock + HOUR);
    expect(await task(m.id)).toMatchObject({ state: "ready", attempts: 0 });
  });

  it("fails now when the limit resets after the mission's deadline", async () => {
    const { m } = await begin();
    await db.query("UPDATE atlas.missions SET deadline = $2 WHERE id = $1", [m.id, new Date(clock + HOUR).toISOString()]);
    await deferOnce(clock + 3 * HOUR);
    const t = await task(m.id);
    expect(t.state).toBe("failed");
    expect(t.error).toMatch(/after this mission's deadline/);
  });

  it("records a deferral only on a claim this worker holds", async () => {
    await begin();
    const [job] = (await api("claim", { max: 1 })).body.jobs;
    await noteDeferral(db, job.job_id, "someone-else", { reason: "x", retryAt: new Date(clock + HOUR).toISOString() });
    await noteDeferral(db, job.job_id, cfg.workerId, { reason: "x", retryAt: "not a time" });
    const [row] = await db.query<{ d: unknown }>("SELECT envelope->'site_deferral' AS d FROM atlas.runtime_jobs");
    expect(row!.d).toBeNull();
  });
});

describe("cloud runtime: the Cloud tab's detail", () => {
  const beat = (cpu: number, mem = 330) => api("heartbeat", { state: "running", version: "atlas-runtime-worker/1", concurrency: 1, metrics: { cpu_pct: cpu, mem_used_mb: mem, mem_total_mb: 952 } });

  it("keeps every heartbeat and reads it back hour by hour, with Oracle's 7-day idle test", async () => {
    for (const cpu of [2, 4, 30]) {
      expect((await beat(cpu)).status).toBe(200);
      clock += 5 * 60_000;
    }
    const d = await runtimeDetail(db, undefined, CLOUD_AGENT_IDS, clock);
    expect(d.history).toHaveLength(24);
    const hour = d.history!.find((h) => h.beats > 0)!;
    expect(hour).toMatchObject({ beats: 3, cpuMax: 30 });
    expect(hour.cpuAvg).toBeCloseTo(12, 1);
    expect(hour.memPct).toBeCloseTo(34.7, 1);
    expect(d.history!.filter((h) => h.beats === 0)).toHaveLength(23);
    expect(d.idle!.cpuP95).toBeGreaterThan(20);
    expect(d.idle!.days).toBeLessThan(1);
    // No D1 here: spend and the stop are unknown, never zero.
    expect(d.spend).toBeNull();
    expect(d.stop).toBeNull();
  });

  it("drops history older than 8 days on the next heartbeat", async () => {
    await beat(5);
    clock += HISTORY_KEEP_MS + 60_000;
    await beat(6);
    const rows = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM atlas.runtime_heartbeats");
    expect(rows[0]!.n).toBe(1);
  });

  it("still counts a heartbeat before 0026 is applied, and says the history isn't kept", async () => {
    await db.query("DROP TABLE atlas.runtime_heartbeats");
    expect((await beat(3)).status).toBe(200);
    expect((await runtimeStatus(db, env, clock)).workers[0]!.online).toBe(true);
    expect((await runtimeDetail(db, undefined, CLOUD_AGENT_IDS, clock)).history).toBeNull();
  });

  it("lists recent jobs with their times and each agent's newest job", async () => {
    const ins = (agent: string, state: string, created: number, mem: number | null) =>
      db.query(
        `INSERT INTO atlas.runtime_jobs (idempotency_key, mission_id, task_id, agent_id, work, envelope, state, worker_id, deadline, created_at, claimed_at, finished_at, resources, error)
         VALUES ($1, gen_random_uuid(), gen_random_uuid(), $2, 'operations.cloud_review', $3::jsonb, $4, 'atlas-cloud-runtime-01', $5, $6, $7, $8, $9::jsonb, $10)`,
        [`k-${created}`, agent, JSON.stringify({ mission_code: "ATLAS-011", title: "Cloud review" }), state, new Date(created + 3_600_000).toISOString(), new Date(created).toISOString(), new Date(created + 28_000).toISOString(), new Date(created + 29_400).toISOString(), mem == null ? null : JSON.stringify({ mem_used_mb: mem }), state === "failed" ? "boom" : null],
      );
    await ins("benjaire-ops-monitor", "reported", clock - 7_200_000, 316);
    await ins("benjaire-ops-monitor", "failed", clock - 3_600_000, null);
    const d = await runtimeDetail(db, undefined, CLOUD_AGENT_IDS, clock);
    expect(d.jobs.map((j) => [j.state, j.missionCode, j.memUsedMb, j.error])).toEqual([["failed", "ATLAS-011", null, "boom"], ["reported", "ATLAS-011", 316, null]]);
    expect(Date.parse(d.jobs[1]!.claimedAt!) - Date.parse(d.jobs[1]!.createdAt)).toBe(28_000);
    expect(d.agents).toEqual([{ agentId: "benjaire-ops-monitor", at: new Date(clock - 3_600_000 + 29_400).toISOString(), state: "failed" }]);
  });
});
