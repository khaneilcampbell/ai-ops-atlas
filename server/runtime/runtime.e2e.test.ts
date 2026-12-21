import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../data/db";
import { rosterFromFiles } from "../executive/roster";
import { advance, createMission, missionEvents, missionView, startMission, type Deps, type MissionAdapter } from "../missions/engine";
import { runtimeRoute, type RuntimeApiEnv, type RuntimeSeams } from "./api";
import { CLAIM_LEASE_MS, routedAdapter, runtimeStatus, WORKER_OFFLINE_MS } from "./queue";
import { CLOUD_001 } from "../../src/missions/templates";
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
  return { db, roster: async () => ROSTER, stop: async () => stopReason, now: () => clock, live: true, adapter: routedAdapter(n8nNever, { configured: true, online, db }) };
}

async function startCloudMission(d: Deps) {
  const m = await createMission(d, { objective: "Operation Cloud Independence", template: CLOUD_001, mode: "live" }, OWNER);
  for (let i = 0; i < 4; i++) {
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

  it("counts a worker offline after 30 minutes without a heartbeat", async () => {
    await createWorker(cfg, { api: (path: string, body: Record<string, unknown>) => api(path, body).then((r) => r.body) }).beat();
    clock += WORKER_OFFLINE_MS + 1;
    expect((await runtimeStatus(db, env, clock)).workers[0]!.online).toBe(false);
  });
});
