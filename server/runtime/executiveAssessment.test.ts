import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { D1, D1Statement } from "../live";
import type { Db } from "../data/db";
import type { MissionEnvelope } from "../missions/engine";
import type { RepoHealthEnv } from "./repoHealth";
import { runIdOf } from "./repoHealth";
import type { JobRow } from "./queue";
import { collectExecFacts, execAssessInfer, prompt, validateExecAssessment, EXEC_ASSESS_AGENT, EXEC_ASSESS_MAX_OUTPUT_TOKENS, EXEC_ASSESS_WORK, OWNERS, type ExecFacts } from "./executiveAssessment";
import { RUNTIME_ADAPTERS } from "../../src/missions/adapters";
import { TEMPLATES } from "../../src/missions/templates";
import { readyMade } from "../../src/missions/readyMade";
import { AGENT_GRANTS } from "../../src/intelligence/capabilities";
import { AGENT_INTELLIGENCE } from "../../src/intelligence/providers";
import { workKind } from "../../src/missions/departments";

// Yusuf's executive assessment on the cloud worker (ATLAS-EXEC-002, YUSUF-001; Khaneil's card 2026-12-30: Claude
// Haiku). The site reads Atlas's records, computes gaps in code, makes one Haiku call through the gateway on real
// in-memory SQLite, and keeps only priorities that cite a fact or gap and name an owner Atlas has. The worker side
// is tested in ops/oracle-runtime/worker/jobs/executive-assessment.test.mjs.

const NOW = Date.parse("2026-12-30T10:00:00Z");
const KEY = "sk-ant-test-key";

function sqliteD1(): { d1: D1; db: DatabaseSync } {
  const db = new DatabaseSync(":memory:");
  const stmt = (sql: string, args: unknown[] = []): D1Statement => ({
    bind: (...a) => stmt(sql, a),
    run: async () => db.prepare(sql).run(...(args as never[])),
    all: async <T,>() => ({ results: db.prepare(sql).all(...(args as never[])) as T[] }),
  });
  return { d1: { prepare: (sql) => stmt(sql), batch: async (s) => Promise.all(s.map((x) => x.run())) }, db };
}

/** Rows like the live records on 2026-12-30: two approved missions waiting, 12 open steps on ATLAS-007, 4 incidents. */
const ROWS: [RegExp, Record<string, unknown>[]][] = [
  [/GROUP BY state ORDER BY state$/, [{ state: "APPROVED", n: 2 }, { state: "CANCELLED", n: 4 }, { state: "COMPLETED", n: 8 }]],
  [/state = 'APPROVED' AND start_at IS NULL/, [{ code: "ATLAS-018", updated_at: "2026-12-28T09:23:00Z" }, { code: "ATLAS-019", updated_at: "2026-12-28T09:23:00Z" }]],
  [/JOIN atlas.missions m/, [{ code: "ATLAS-007", mission_state: "CANCELLED", n: 12 }]],
  [/mission_tasks WHERE state = 'failed'/, []],
  [/runtime_workers/, [{ worker_id: "atlas-cloud-runtime-01", state: "running", version: "atlas-runtime-worker/1+e63d96dc1cb1", last_heartbeat_at: "2026-12-30T09:55:00Z" }]],
  [/runtime_jobs/, []],
  [/eng_incidents/, [{ category: "test", status: "escalated", n: 3, oldest: "2026-12-05T00:00:00Z" }, { category: "security", status: "escalated", n: 1, oldest: "2026-12-30T08:41:00Z" }]],
  [/atlas.approvals/, [{ n: 0, oldest: null }]],
];

function fakeDb(over: Record<string, Error> = {}): Db & { sql: string[] } {
  const sql: string[] = [];
  const db: Db & { sql: string[] } = {
    sql,
    query: async <T,>(text: string) => {
      sql.push(text);
      for (const [k, e] of Object.entries(over)) if (text.includes(k)) throw e;
      return (ROWS.find(([re]) => re.test(text.trim()))?.[1] ?? []) as T[];
    },
    tx: async <T,>(fn: (d: Db) => Promise<T>) => fn(db),
  };
  return db;
}

const env = (over: Partial<RepoHealthEnv> = {}) => {
  const { d1, db } = sqliteD1();
  db.exec("CREATE TABLE ops_control (id INTEGER PRIMARY KEY, active INTEGER NOT NULL, at TEXT NOT NULL, by TEXT NOT NULL, reason TEXT NOT NULL)");
  db.exec("INSERT INTO ops_control VALUES (1, 0, '2026-12-19T00:00:00Z', 'khaneil', 'drill')");
  // The gateway's own table (server/intelligence/gateway.ts SCHEMA), with one call left reserved since Dec 24.
  db.exec("CREATE TABLE intelligence_log (id TEXT PRIMARY KEY, at TEXT NOT NULL, agent TEXT NOT NULL, run_id TEXT NOT NULL, call INTEGER NOT NULL, mode TEXT NOT NULL, task_type TEXT NOT NULL, provider TEXT, model TEXT, state TEXT NOT NULL, reason TEXT NOT NULL, est_usd REAL NOT NULL DEFAULT 0, cost_usd REAL, input_tokens INTEGER, output_tokens INTEGER, searches INTEGER, attempts INTEGER, error TEXT, memory_ids TEXT, live INTEGER NOT NULL, finished_at TEXT)");
  db.exec("INSERT INTO intelligence_log (id, at, agent, run_id, call, mode, task_type, state, reason, live) VALUES ('old', '2026-12-24T11:43:00Z', 'benjaire-ops-monitor', 'r', 1, 'live', 'summary', 'reserved', '', 1)");
  return { LIVE: d1, INTELLIGENCE_ANTHROPIC: "on", ANTHROPIC_API_KEY: KEY, sqlite: db, ...over } as RepoHealthEnv & { sqlite: DatabaseSync };
};
const job = (over: Partial<JobRow> = {}): JobRow => ({
  id: "job-1", state: "claimed", worker_id: "atlas-cloud-runtime-01", work: EXEC_ASSESS_WORK, agent_id: EXEC_ASSESS_AGENT,
  envelope: { idempotency_key: "EXEC-ASSESS-001:task 2/a", objective: "Rank the gaps.", findings_to_address: [], deadline: "2026-12-31T00:00:00.000Z" } as unknown as MissionEnvelope,
  ...over,
});

const answer = (over: Record<string, unknown> = {}) => JSON.stringify({
  summary: "Two approved missions wait on Khaneil and a cancelled mission still has open steps.",
  priorities: [
    { text: "Start or schedule ATLAS-018 and ATLAS-019", severity: "medium", owner: "khaneil", next_action: "Start them in Mission Control", cites: ["G-approved-idle"] },
    { text: "Close the open steps on ATLAS-007", severity: "medium", owner: EXEC_ASSESS_AGENT, next_action: "Fix the reject path", cites: ["G-orphan-steps", "F-orphans"] },
    { text: "Invented gap", severity: "high", owner: "khaneil", cites: ["G-made-up"] },
    { text: "Unknown owner", severity: "high", owner: "someone-else", cites: ["G-incidents"] },
  ],
  decisions_for_khaneil: [{ text: "Start ATLAS-018 and 019?", cites: ["F-approved"] }, { text: "No citation" }],
  unknowns: ["Why ATLAS-018 wasn't started"],
  ...over,
});

function anthropic(text: string) {
  const calls: { body: Record<string, unknown> }[] = [];
  const fetcher = (async (_url: string, init: RequestInit) => {
    calls.push({ body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify({ content: [{ type: "text", text }], model: "claude-haiku-5-5", usage: { input_tokens: 1_200, output_tokens: 500 }, stop_reason: "end_turn" }), { status: 200 });
  }) as unknown as typeof fetch;
  return { fetcher, calls };
}

describe("executive assessment: wiring", () => {
  it("is an Oracle-only, template-only work kind for Yusuf, on his existing grant, with no chip", () => {
    expect(RUNTIME_ADAPTERS.find((a) => a.work === EXEC_ASSESS_WORK)).toMatchObject({ provider: "oracle", job: "executive-assessment", modelCallsPerAttempt: 1 });
    expect(workKind(EXEC_ASSESS_WORK)).toMatchObject({ department: "agent_operations", lead: EXEC_ASSESS_AGENT, evidence: true });
    expect(workKind(EXEC_ASSESS_WORK)?.signals.test("rank the production gaps")).toBe(false);
    const t = TEMPLATES["EXEC-ASSESS-001"];
    expect(t.budgetUsd).toBeLessThanOrEqual(0.1);
    expect(t.build().tasks.find((x) => x.work === EXEC_ASSESS_WORK)?.agentId).toBe(EXEC_ASSESS_AGENT);
    // No Ready-made chip (a UI change needs Khaneil's pick of a design first) and no schedule.
    expect(readyMade().map((r) => r.template)).not.toContain("EXEC-ASSESS-001");
    // No new permission: Yusuf already reasons with Claude only, inside his $0.25 a month.
    expect(AGENT_GRANTS[EXEC_ASSESS_AGENT]).toContain("intelligence.reason");
    expect(AGENT_GRANTS[EXEC_ASSESS_AGENT]).not.toContain("intelligence.gemini_free");
    expect(AGENT_INTELLIGENCE[EXEC_ASSESS_AGENT]).toMatchObject({ providers: ["anthropic"], monthlyUsd: { anthropic: 0.25 } });
  });
});

describe("executive assessment: facts and gaps in code", () => {
  it("reads records with SELECT only and computes the gaps from them", async () => {
    const db = fakeDb();
    const e = env();
    const f = await collectExecFacts({ db, live: e.LIVE }, NOW);
    expect(db.sql.every((s) => /^\s*SELECT/i.test(s))).toBe(true);
    expect(f.facts.map((x) => x.id)).toEqual(["F-missions", "F-approved", "F-orphans", "F-failed-steps", "F-worker", "F-jobs", "F-incidents", "F-approvals", "F-stop", "F-reservations", "F-ai-failures"]);
    expect(f.gaps.map((g) => [g.id, g.severity])).toEqual([["G-approved-idle", "medium"], ["G-orphan-steps", "medium"], ["G-incidents", "high"], ["G-reservations", "low"]]);
    expect(f.gaps[0].detail).toContain("ATLAS-018, ATLAS-019");
    expect(f.facts.find((x) => x.id === "F-worker")?.value).toContain("last heartbeat 5 min ago");
    expect(f.unavailable).toEqual([]);
    expect(prompt(f)).toMatch(/^<facts read="2026-12-30T10:00:00.000Z">/);
  });

  it("flags a silent worker and the emergency stop, and lists what it couldn't read", async () => {
    const e = env();
    e.sqlite.exec("UPDATE ops_control SET active = 1");
    const f = await collectExecFacts({ db: fakeDb({ runtime_jobs: new Error("down") }), live: e.LIVE }, NOW + 3_600_000);
    expect(f.gaps.map((g) => g.id)).toEqual(expect.arrayContaining(["G-worker-silent", "G-stop"]));
    expect(f.unavailable).toContain("cloud jobs");
    const noD1 = await collectExecFacts({ db: fakeDb() }, NOW);
    expect(noD1.unavailable).toEqual(["emergency stop", "model reservations", "model failures"]);
  });

  it("keeps cited priorities with known owners and drops the rest", async () => {
    const f = (await collectExecFacts({ db: fakeDb(), live: env().LIVE }, NOW)) as ExecFacts;
    const v = validateExecAssessment("```json\n" + answer() + "\n```", f);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.value.priorities.map((p) => p.owner)).toEqual(["khaneil", EXEC_ASSESS_AGENT]);
    expect(v.value.decisions).toEqual([{ text: "Start ATLAS-018 and 019?", cites: ["F-approved"] }]);
    expect(v.value.dropped).toBe(3);
    expect(OWNERS).toContain(EXEC_ASSESS_AGENT);
    expect(validateExecAssessment("not json", f)).toEqual({ ok: false, reason: expect.stringMatching(/JSON/) });
    expect(validateExecAssessment(JSON.stringify({ priorities: [] }), f)).toEqual({ ok: false, reason: expect.stringMatching(/summary/) });
  });
});

describe("executive assessment: the infer call", () => {
  it("answers live with one Claude Haiku call and records the cost on Yusuf", async () => {
    const e = env();
    const a = anthropic(answer());
    const r = await execAssessInfer(e, { db: fakeDb(), live: e.LIVE }, job(), true, { fetcher: a.fetcher }, NOW);
    expect(r.body).toMatchObject({ state: "answered", model: "claude-haiku-5-5", usage: { input_tokens: 1_200, output_tokens: 500 } });
    expect(a.calls).toHaveLength(1);
    expect(a.calls[0].body.model).toMatch(/haiku/);
    expect(a.calls[0].body.max_tokens).toBeLessThanOrEqual(EXEC_ASSESS_MAX_OUTPUT_TOKENS);
    const rows = e.sqlite.prepare("SELECT agent, run_id, state, cost_usd, live FROM intelligence_log WHERE id <> 'old'").all() as { agent: string; run_id: string; state: string; cost_usd: number; live: number }[];
    expect(rows).toEqual([expect.objectContaining({ agent: EXEC_ASSESS_AGENT, run_id: runIdOf(job()), state: "done", live: 1 })]);
    expect(rows[0].cost_usd).toBeGreaterThan(0);
    expect(rows[0].cost_usd).toBeLessThan(0.01);
  });

  it("dry runs spend nothing and fail closed without the key, the switch or the right job", async () => {
    const a = anthropic(answer());
    const src = () => ({ db: fakeDb() });
    expect((await execAssessInfer(env(), src(), job(), false, { fetcher: a.fetcher }, NOW)).body).toMatchObject({ state: "dry_run" });
    expect((await execAssessInfer(env({ ANTHROPIC_API_KEY: "" }), src(), job(), true, { fetcher: a.fetcher }, NOW)).body).toMatchObject({ state: "refused" });
    expect((await execAssessInfer(env({ INTELLIGENCE_ANTHROPIC: undefined }), src(), job(), true, { fetcher: a.fetcher }, NOW)).body).toMatchObject({ state: "refused" });
    expect((await execAssessInfer(env(), src(), job({ agent_id: "repo-intelligence" }), true, { fetcher: a.fetcher }, NOW)).status).toBe(409);
    expect((await execAssessInfer(env(), src(), job({ work: "engineering.repo_health" }), true, { fetcher: a.fetcher }, NOW)).status).toBe(409);
    expect((await execAssessInfer(env(), src(), job(), "yes", { fetcher: a.fetcher }, NOW)).status).toBe(400);
    expect(a.calls).toHaveLength(0);
  });

  it("makes no call when no record could be read, and fails an unparseable answer", async () => {
    const a = anthropic(answer());
    const down = new Error("down");
    const r = await execAssessInfer(env(), { db: fakeDb({ "atlas.": down }) }, job(), true, { fetcher: a.fetcher }, NOW);
    expect(r.body).toMatchObject({ state: "failed", reason: expect.stringMatching(/couldn't be read/) });
    expect(a.calls).toHaveLength(0);
    const e = env();
    const bad = await execAssessInfer(e, { db: fakeDb(), live: e.LIVE }, job(), true, { fetcher: anthropic("not json").fetcher }, NOW);
    expect(bad.body).toMatchObject({ state: "failed", reason: expect.stringMatching(/JSON/), model: "claude-haiku-5-5" });
  });
});
