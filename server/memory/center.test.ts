import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { forAgent, forApp, forOwner, type DataEnv } from "../data/api";
import type { Db } from "../data/db";

// The Memory Intelligence Center's reads (server/memory/center.ts) against PGlite with migrations
// 0001-0006 applied: who may read the center, what Ask Memory may see, and how reuse is counted.

const MIG = (f: string) => readFileSync(new URL(`../../db/migrations/${f}`, import.meta.url), "utf8");
const KEY = "k".repeat(40);
const ENV: DataEnv = { ATLAS_DATA_KEYS: `task-writer:${KEY}` };
const BASE = "https://atlas.test";
let pg: PGlite;
let db: Db;

function pgliteDb(p: Pick<PGlite, "query">, top?: PGlite): Db {
  const self: Db = {
    query: async <T,>(text: string, params: unknown[] = []) => (await p.query<T>(text, params)).rows,
    tx: async <T,>(fn: (d: Db) => Promise<T>) => (top ? top.transaction((t) => fn(pgliteDb(t))) : fn(self)),
  };
  return self;
}
beforeAll(() => {
  pg = new PGlite();
  db = pgliteDb(pg, pg);
});
afterAll(async () => {
  await pg.close();
});
beforeEach(async () => {
  await db.query("DROP SCHEMA IF EXISTS atlas CASCADE");
  for (const f of ["0001_atlas_core.sql", "0002_executive.sql", "0003_agent_memory.sql", "0004_engineering.sql", "0005_missions.sql", "0006_departments.sql"]) await pg.exec(MIG(f));
});

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const deps = () => ({ db, sink: (e: unknown) => { if (process.env.DBG) console.log("SINK", JSON.stringify(e)); } });
async function owner(path: string): Promise<{ status: number; json: J }> {
  const req = new Request(`${BASE}/api/data/${path}`, { headers: { "cf-access-authenticated-user-email": "khaneil@example.com" } });
  const res = await forOwner(req, ENV, path.split("?")[0], deps());
  return { status: res.status, json: (await res.json()) as J };
}
async function agent(path: string): Promise<{ status: number; json: J }> {
  const req = new Request(`${BASE}/api/hooks/data/${path}`, { headers: { authorization: `Bearer ${KEY}` } });
  const res = await forAgent(req, ENV, path.split("?")[0], deps());
  return { status: res.status, json: (await res.json()) as J };
}

async function memory(over: Record<string, unknown>): Promise<string> {
  const m = { category: "operational", kind: "fact", title: "t", content: "c", tags: "", area: "business", agent_id: null, sensitivity: "internal", source_kind: "task", source_ref: "ref", verification: "unverified", origin: "agent", created_by: "benjaire-product-lab", mission_id: null, ...over };
  const verified = m.verification !== "unverified";
  const [r] = await db.query<{ id: string }>(
    `INSERT INTO atlas.memory_items (category, kind, title, content, tags, area, agent_id, sensitivity, source_kind, source_ref, verification, verified_by, verified_at, origin, created_by, updated_by, mission_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $15, $16) RETURNING id`,
    [m.category, m.kind, m.title, m.content, m.tags, m.area, m.agent_id, m.sensitivity, m.source_kind, m.source_ref, m.verification, verified ? "Khaneil" : null, verified ? new Date().toISOString() : null, verified ? "owner" : m.origin, m.created_by, m.mission_id],
  );
  return r.id;
}

describe("memory center", () => {
  it("is Khaneil's only, and joins each memory to its mission, source task, timeline and reuse", async () => {
    const [ms] = await db.query<{ id: string }>(
      "INSERT INTO atlas.missions (code, title, objective, sponsor, coordinator, state, mode, budget_usd, correlation_id, created_by) VALUES ('ATLAS-002', 'Competitor research', 'Analyse competitors.', 'Khaneil', 'agent-operations-lead', 'REVIEW', 'live', 1, 'corr-atlas-002', 'owner') RETURNING id",
    );
    await db.query(
      "INSERT INTO atlas.mission_tasks (mission_id, plan_key, title, kind, department, work, agent_id, state, finished_at) VALUES ($1, 'competitors', 'Competitor analysis', 'work', 'business_operations', 'research.competitors', 'benjaire-product-lab', 'completed', now())",
      [ms.id],
    );
    const id = await memory({ title: "research.competitors: finding 1", content: "AgencyAnalytics charges $20 per client.", mission_id: ms.id, source_ref: `mission:${ms.id}/task:competitors/attempt:1` });
    await db.query("INSERT INTO atlas.memory_events (action, actor, agent_id, memory_ids, note) VALUES ('search', 'mission-coordinator', 'benjaire-product-lab', $1, 'mission ATLAS-002 task competitors attempt 2: handed 0 trusted, 1 unverified')", [id]);
    await db.query("INSERT INTO atlas.memory_events (action, actor, memory_ids, note) VALUES ('feedback', 'mission-coordinator', $1, 'outcome:succeeded mission ATLAS-002 task competitors attempt 2')", [id]);
    // Khaneil reading it in Ask Memory is not a hand-over to an agent.
    await db.query("INSERT INTO atlas.memory_events (action, actor, memory_ids, note) VALUES ('search', 'owner', $1, 'ask memory')", [id]);

    expect((await agent("memory/center")).status).toBe(403);
    const r = await owner("memory/center");
    expect(r.status).toBe(200);
    const [m] = r.json.memories;
    expect(m.mission).toMatchObject({ code: "ATLAS-002", title: "Competitor research" });
    expect(m.sourceTask).toMatchObject({ planKey: "competitors", state: "completed" });
    expect(m.department).toBe("business_operations");
    expect(m.usage).toMatchObject({ handedOver: 1, outcomes: { succeeded: 1, failed: 0 } });
    expect(m.timeline.map((t: J) => t.action).sort()).toEqual(["feedback", "search", "search"]);
    expect(r.json).toMatchObject({ truncated: 0, retrievals30d: 1 });
  });
});

describe("memory counts per agent", () => {
  it("counts live memory per agent without its text, for Khaneil and the Mac app's sync key only", async () => {
    await memory({ agent_id: "repo-intelligence", content: "secret detail" });
    await memory({ agent_id: "repo-intelligence" });
    await memory({ agent_id: "benjaire-product-lab" });
    const retired = await memory({ agent_id: "benjaire-product-lab" });
    await db.query("UPDATE atlas.memory_items SET retired_at = now() WHERE id = $1", [retired]);
    await memory({ agent_id: null });

    expect((await agent("memory/by-agent")).status).toBe(403);
    const r = await owner("memory/by-agent");
    expect(r.status).toBe(200);
    expect(r.json.agents.map((a: J) => [a.agentId, a.records])).toEqual([["benjaire-product-lab", 1], ["repo-intelligence", 2]]);
    expect(JSON.stringify(r.json)).not.toContain("secret detail");

    const SYNC = "s".repeat(40);
    const app = (key: string, read: "memory" | "health") => forApp(new Request(`${BASE}/api/hooks/app/${read}`, { headers: { authorization: `Bearer ${key}` } }), { ...ENV, USAGE_SYNC_TOKEN: SYNC }, deps(), read);
    const viaApp = await app(SYNC, "memory");
    expect(viaApp.status).toBe(200);
    expect(((await viaApp.json()) as J).agents).toEqual(r.json.agents);
    expect((await app("wrong".repeat(10), "memory")).status).toBe(401);
    expect((await app(SYNC, "health")).status).toBe(200);
  });
});

describe("Ask Memory", () => {
  it("answers from what the caller may read, verified apart from unverified, never disputed, and logs the question", async () => {
    await memory({ title: "Swydo pricing", content: "Swydo prices per data source at $62 a month.", verification: "verified" });
    await memory({ title: "Swydo guess", content: "Swydo pricing might be per seat." });
    await memory({ title: "Swydo wrong", content: "Swydo pricing is free.", verification: "disputed" });
    await memory({ title: "Swydo career note", content: "Swydo pricing for career.", area: "life" });
    const o = await owner("memory/ask?q=swydo%20pricing");
    expect(o.status).toBe(200);
    expect(o.json.verified.map((h: J) => h.title)).toEqual(["Swydo pricing"]);
    expect(o.json.unverified.map((h: J) => h.title).sort()).toEqual(["Swydo career note", "Swydo guess"]);
    expect(JSON.stringify(o.json)).not.toContain("free");
    // The task-writer key reads business, projects and career only: the life-area row stays out.
    const a = await agent("memory/ask?q=swydo%20pricing");
    expect(a.status).toBe(200);
    expect(a.json.unverified.map((h: J) => h.title)).toEqual(["Swydo guess"]);
    expect((await agent("memory/ask?q=a")).status).toBe(400);
    const logged = await db.query<{ actor: string; note: string }>("SELECT actor, note FROM atlas.memory_events WHERE action = 'search' ORDER BY at");
    expect(logged).toEqual([{ actor: "owner", note: "ask memory" }, { actor: "task-writer", note: "ask memory" }]);
  });
});

describe("verification actions", () => {
  async function post(as: "owner" | "agent", path: string, body: unknown): Promise<{ status: number; json: J }> {
    const owner = as === "owner";
    const req = new Request(`${BASE}/api/${owner ? "data" : "hooks/data"}/${path}`, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": `t-${Math.random()}`, ...(owner ? { "cf-access-authenticated-user-email": "khaneil@example.com" } : { authorization: `Bearer ${KEY}` }) }, body: JSON.stringify(body) });
    const res = await (owner ? forOwner : forAgent)(req, ENV, path, deps());
    return { status: res.status, json: (await res.json()) as J };
  }
  it("lets only Khaneil approve, reject, correct or archive, and a correction keeps its mission", async () => {
    const [ms] = await db.query<{ id: string }>("INSERT INTO atlas.missions (title, objective, sponsor, budget_usd, correlation_id, created_by) VALUES ('Research', 'Analyse competitors.', 'Khaneil', 1, 'corr-verify-1', 'owner') RETURNING id");
    const id = await memory({ title: "Price", content: "AgencyAnalytics charges $20 per client.", mission_id: ms.id });
    for (const action of ["verify", "dispute", "revise", "retire"]) expect((await post("agent", `memory/${id}/review`, { action, note: "x", content: "y" })).status).toBe(403);
    const fixed = await post("owner", `memory/${id}/review`, { action: "revise", content: "AgencyAnalytics charges $20 per client on the Core plan.", note: "checked the pricing page" });
    expect(fixed.status).toBe(200);
    const [row] = await db.query<{ mission_id: string; verification: string; supersedes: string }>("SELECT mission_id, verification, supersedes FROM atlas.memory_items WHERE id = $1", [fixed.json.memory.id]);
    expect(row).toEqual({ mission_id: ms.id, verification: "verified", supersedes: id });
    const archived = await post("owner", `memory/${fixed.json.memory.id}/review`, { action: "retire", note: "Duplicate of another memory" });
    expect(archived.json.result).toBe("retired");
    expect((await owner("memory/center")).json.memories).toEqual([]);
  });
});

describe("learning ledger and the lesson verification check (ATLAS-LEARN-001)", () => {
  async function post(as: "owner" | "agent", path: string, body: unknown): Promise<{ status: number; json: J }> {
    const owner = as === "owner";
    const req = new Request(`${BASE}/api/${owner ? "data" : "hooks/data"}/${path}`, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": `t-${Math.random()}`, ...(owner ? { "cf-access-authenticated-user-email": "khaneil@example.com" } : { authorization: `Bearer ${KEY}` }) }, body: JSON.stringify(body) });
    const res = await (owner ? forOwner : forAgent)(req, ENV, path, deps());
    return { status: res.status, json: (await res.json()) as J };
  }
  const failure = (ms: string, content: string) => ({ kind: "lesson", title: "research.listings failed (attempt 3)", content, tags: "mission,failure", agent_id: "benjaire-ops-monitor", area: "projects", mission_id: ms, source_ref: `mission:${ms}/task:listings/attempt:3`, error_class: "mission.task_failed" });

  it("verifies only lessons with evidence and a takeaway, never copies or infrastructure errors", async () => {
    const [ms] = await db.query<{ id: string }>("INSERT INTO atlas.missions (title, objective, sponsor, budget_usd, correlation_id, created_by) VALUES ('Listings', 'Price listings.', 'Khaneil', 1, 'corr-learn-1', 'owner') RETURNING id");
    const crew = await memory(failure(ms.id, "The CrewAI runtime gave no result. ModuleNotFoundError: No module named 'atlas_crew'"));
    const bare = await memory(failure(ms.id, "No report came back."));
    const good = await memory(failure(ms.id, "Next time check the fee page before quoting a margin."));
    const unsourced = await memory({ ...failure(ms.id, "Always cite the listing page."), mission_id: null, source_kind: "agent", source_ref: "my own notes" });
    const verify = (id: string) => post("owner", `memory/${id}/review`, { action: "verify", note: "checked" });

    const r1 = await verify(crew);
    expect(r1.status).toBe(422);
    expect(r1.json.blockers).toEqual(["infrastructure"]);
    expect((await verify(bare)).json.blockers).toEqual(["no_takeaway"]);
    expect((await verify(unsourced)).json.blockers).toEqual(["no_evidence"]);
    expect((await verify(good)).status).toBe(200);
    // Nothing was verified by the refusals.
    const states = await db.query<{ id: string; verification: string }>("SELECT id, verification FROM atlas.memory_items ORDER BY created_at");
    expect(states.filter((s) => s.verification === "verified").map((s) => s.id)).toEqual([good]);
    // An agent still can't verify anything, even a lesson that passes the check.
    const good2 = await memory({ ...failure(ms.id, "Should recompute the margin from the fee page."), title: "research.listings failed (attempt 4)" });
    expect((await post("agent", `memory/${good2}/review`, { action: "verify" })).status).toBe(403);
    // A copy of a lesson is refused; Khaneil verifies the original.
    const copy = await memory(failure(ms.id, "Next time check the fee page before quoting a margin."));
    expect((await verify(copy)).json.blockers).toEqual(["duplicate"]);
    // Khaneil can still turn a bare error into a lesson by revising it in his own words.
    const revised = await post("owner", `memory/${bare}/review`, { action: "revise", content: "Ask for a report before the time limit; a missing report is not a finding." });
    expect(revised.status).toBe(200);
    expect(revised.json.memory.verification).toBe("verified");
    // Facts are not lessons and keep today's rules.
    expect((await verify(await memory({ title: "Price", content: "No report came back." }))).status).toBe(200);
  });

  it("is Khaneil's only, and shows each lesson's evidence, approvals, use and cohort rows", async () => {
    const [ms] = await db.query<{ id: string }>("INSERT INTO atlas.missions (code, title, objective, sponsor, budget_usd, correlation_id, created_by) VALUES ('ATLAS-099', 'Listings', 'Price listings.', 'Khaneil', 1, 'corr-learn-2', 'owner') RETURNING id");
    const id = await memory(failure(ms.id, "Next time check the fee page before quoting a margin."));
    await memory(failure(ms.id, "The CrewAI runtime gave no result. ModuleNotFoundError: No module named 'atlas_crew'"));
    expect((await post("owner", `memory/${id}/review`, { action: "verify", note: "fee page checked" })).status).toBe(200);
    await db.query("INSERT INTO atlas.memory_events (action, actor, agent_id, memory_ids, note) VALUES ('search', 'mission-coordinator', 'benjaire-ops-monitor', $1, 'mission ATLAS-099 task listings attempt 1')", [id]);
    await db.query("INSERT INTO atlas.memory_events (action, actor, memory_ids, note) VALUES ('feedback', 'mission-coordinator', $1, 'outcome:succeeded mission ATLAS-099 task listings attempt 1')", [id]);

    expect((await agent("memory/learning")).status).toBe(403);
    const l = await owner("memory/learning");
    expect(l.status).toBe(200);
    expect(l.json.records).toHaveLength(2);
    const rec = l.json.records.find((r: J) => r.id === id);
    expect(rec).toMatchObject({ status: "verified", reached: "measured", cause: "agent", mission: { code: "ATLAS-099" }, agent: { name: "Andre Thompson" } });
    expect(rec.approvals.map((a: J) => a.action)).toEqual(["verify"]);
    expect(rec.performance).toMatchObject({ handedAsTrusted: 1, outcomesAfterUse: { succeeded: 1, failed: 0 } });
    expect(l.json.measures).toMatchObject({ lessons: 2, infrastructure: 1, trustedRetrieved: 1, measured: 1 });
    expect(l.json.cohort[0]).toMatchObject({ agentId: "benjaire-ops-monitor", lessons: 2, verified: 1, infrastructureFailures: 1 });
  });
});

