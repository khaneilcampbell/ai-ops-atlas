import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { D1, D1Statement } from "../live";
import type { Db } from "../data/db";
import type { MissionEnvelope } from "../missions/engine";
import type { RepoHealthEnv } from "./repoHealth";
import { runIdOf } from "./repoHealth";
import type { JobRow } from "./queue";
import { reasoningShape } from "../intelligence/claude";
import { CLAUDE_SYSTEM, collectExecFacts, execAggregate, normalGapKey, execAssessInfer, validateExecAssessment, EXEC_ASSESS_AGENT, EXEC_ASSESS_WORK, EXEC_ROUTE, EXEC_TOOLS, OWNERS, type ExecFacts, type ExecSources } from "./executiveAssessment";
import { RUNTIME_ADAPTERS } from "../../src/missions/adapters";
import { TEMPLATES } from "../../src/missions/templates";
import { readyMade } from "../../src/missions/readyMade";
import { AGENT_GRANTS } from "../../src/intelligence/capabilities";
import { AGENT_INTELLIGENCE, GEMINI_PILOT } from "../../src/intelligence/providers";
import { workKind } from "../../src/missions/departments";
import type { N8nSnapshot } from "../../src/n8n/types";
import type { HealthReport } from "../../src/observability/health";

// Yusuf's executive assessment on the cloud worker (ATLAS-EXEC-002, YUSUF-001 step 2; Khaneil 2026-12-30: Gemini's
// free tier, no paid provider switched on). The site runs his read-only tools, computes gaps in code, makes one
// Gemini call through the gateway on real in-memory SQLite, and keeps only gaps Atlas computed, once each.
// The worker side is tested in ops/oracle-runtime/worker/jobs/executive-assessment.test.mjs.

const NOW = Date.parse("2026-12-30T10:00:00Z");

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
  [/FROM atlas.missions GROUP BY state/, [{ state: "APPROVED", n: 2 }, { state: "CANCELLED", n: 4 }, { state: "COMPLETED", n: 8 }]],
  [/state = 'APPROVED' AND start_at IS NULL/, [{ code: "ATLAS-018", updated_at: "2026-12-28T09:23:00Z", goal_id: null }, { code: "ATLAS-019", updated_at: "2026-12-28T09:23:00Z", goal_id: "g1" }]],
  [/JOIN atlas.missions m/, [{ code: "ATLAS-007", mission_state: "CANCELLED", n: 12 }]],
  [/mission_tasks WHERE state = 'failed'/, []],
  [/runtime_workers/, [{ worker_id: "atlas-cloud-runtime-01", state: "running", version: "atlas-runtime-worker/1+e63d96dc1cb1", last_heartbeat_at: "2026-12-30T09:55:00Z" }]],
  [/runtime_jobs/, []],
  [/eng_incidents/, [{ category: "test", status: "escalated", n: 3, oldest: "2026-12-05T00:00:00Z" }, { category: "security", status: "escalated", n: 1, oldest: "2026-12-30T08:41:00Z" }]],
  [/atlas.approvals/, [{ n: 0, oldest: null }]],
  [/atlas.goals/, [{ status: "active", n: 10, no_owner: 4 }, { status: "proposed", n: 8, no_owner: 8 }]],
  [/academy_assessments/, [{ n: 46, passed: 32, agents: 1, newest: "2026-12-16T00:00:00Z" }]],
  [/memory_items/, [{ n: 69, verified: 25, mine: 6 }]],
];

function fakeDb(over: Record<string, Error> = {}): Db & { sql: string[] } {
  const sql: string[] = [];
  const db: Db & { sql: string[] } = {
    sql,
    query: async <T,>(text: string) => {
      sql.push(text);
      for (const [k, e] of Object.entries(over)) if (text.includes(k)) throw e;
      return (ROWS.find(([re]) => re.test(text))?.[1] ?? []) as T[];
    },
    tx: async <T,>(fn: (d: Db) => Promise<T>) => fn(db),
  };
  return db;
}

const GH_CALLS: string[] = [];
const gh = async (path: string) => {
  GH_CALLS.push(path);
  if (path.includes("/pulls")) return { status: 200, body: [{ draft: true, updated_at: "2026-11-01T00:00:00Z" }, { draft: false, updated_at: "2026-12-29T00:00:00Z" }] };
  return { status: 200, body: { workflow_runs: [{ name: "CI", status: "completed", conclusion: "failure" }, { name: "CI", status: "completed", conclusion: "success" }, { name: "Security", status: "completed", conclusion: "success" }] } };
};
const n8n = async (): Promise<N8nSnapshot> => ({
  state: "ok", instance: "https://n8n.example", fetchedAt: "2026-12-30T09:59:00Z", window: 250,
  workflows: [
    { id: "a", name: "Registry", active: true, runs: [], failures24h: 2, schedules: [], savesSuccess: true },
    { id: "b", name: "Step Runner", active: true, runs: [], failures24h: 0, schedules: [{ cron: "0 * * * *" }], savesSuccess: true },
  ],
} as unknown as N8nSnapshot);
const health = async (): Promise<HealthReport> => ({ overall: "healthy", checkedAt: "2026-12-30T09:59:00Z", checks: [{ id: "database", label: "Database", state: "healthy", detail: "", checkedAt: "" }], credentials: [], metrics: { workflowSuccessRate: 1, workflowFailures24h: 0, runningExecutions: 0, lastAgentRunAt: null } });

const env = (over: Record<string, unknown> = {}) => {
  const { d1, db } = sqliteD1();
  db.exec("CREATE TABLE ops_control (id INTEGER PRIMARY KEY, active INTEGER NOT NULL, at TEXT NOT NULL, by TEXT NOT NULL, reason TEXT NOT NULL)");
  db.exec("INSERT INTO ops_control VALUES (1, 0, '2026-12-19T00:00:00Z', 'khaneil', 'drill')");
  // The gateway's own table (server/intelligence/gateway.ts SCHEMA), with one call left reserved since Dec 24.
  db.exec("CREATE TABLE intelligence_log (id TEXT PRIMARY KEY, at TEXT NOT NULL, agent TEXT NOT NULL, run_id TEXT NOT NULL, call INTEGER NOT NULL, mode TEXT NOT NULL, task_type TEXT NOT NULL, provider TEXT, model TEXT, state TEXT NOT NULL, reason TEXT NOT NULL, est_usd REAL NOT NULL DEFAULT 0, cost_usd REAL, input_tokens INTEGER, output_tokens INTEGER, searches INTEGER, attempts INTEGER, error TEXT, memory_ids TEXT, live INTEGER NOT NULL, finished_at TEXT)");
  db.exec("INSERT INTO intelligence_log (id, at, agent, run_id, call, mode, task_type, state, reason, live) VALUES ('old', '2026-12-24T11:43:00Z', 'benjaire-ops-monitor', 'r', 1, 'live', 'summary', 'reserved', '', 1)");
  const e = { LIVE: d1, INTELLIGENCE_ANTHROPIC: "on", ANTHROPIC_API_KEY: "sk-ant-test", INTELLIGENCE_GEMINI: "on", GEMINI_API_KEY: "AIza-test", GEMINI_FREE_TIER: "confirmed", INTELLIGENCE_GATEWAY_TOKEN: "t", ...over };
  return { e: e as unknown as RepoHealthEnv, sqlite: db, src: (more: Partial<ExecSources> = {}): ExecSources => ({ db: fakeDb(), live: d1, gh, n8n, health, engineeringEnabled: false, ...more }) };
};
const job = (over: Partial<JobRow> = {}): JobRow => ({
  id: "job-1", state: "claimed", worker_id: "atlas-cloud-runtime-01", work: EXEC_ASSESS_WORK, agent_id: EXEC_ASSESS_AGENT,
  envelope: { idempotency_key: "EXEC-ASSESS-001:task 2/a", objective: "Rank the gaps.", findings_to_address: [], deadline: "2026-12-31T00:00:00.000Z" } as unknown as MissionEnvelope,
  ...over,
});

const GEMINI_ANSWER = {
  summary: "Main is red and twelve steps are stranded on a cancelled mission.",
  priorities: [
    { gap: "ci_red", text: "CI is failing on main", severity: "high", owner: "atlas-release-manager", impact: "Every PR inherits a red check.", next_action: "Fix the failing step" },
    { gap: "orphan_steps", text: "ATLAS-007 still has open steps", severity: "medium", owner: "someone-else", impact: "Pending work is overstated.", next_action: "Fix the reject path" },
    { gap: "ci_red", text: "Again", severity: "high", impact: "x", next_action: "x" },
    { gap: "made_up", text: "Invented", severity: "high", impact: "x", next_action: "x" },
  ],
  unknowns: ["Why ATLAS-018 wasn't started"],
  evidence: [{ source_id: "C1", point: "The gap counts." }],
};

/** One fetch fake for both providers; records where every call went. */
function models(gemini: unknown = GEMINI_ANSWER, claude: unknown = { summary: "Claude ranking.", priorities: [{ gap: "incidents", text: "Incidents", severity: "high", impact: "i", next_action: "a" }], unknowns: [] }, claudeStop = "end_turn") {
  const seen: { host: string; body: string }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    seen.push({ host: new URL(url).host, body: String(init.body) });
    if (new URL(url).host === "generativelanguage.googleapis.com") {
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(gemini) }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 400, candidatesTokenCount: 200 }, modelVersion: "gemini-3.5-flash-lite", responseId: "r1" }), { status: 200 });
    }
    return new Response(JSON.stringify({ content: [{ type: "text", text: JSON.stringify(claude) }], model: "claude-haiku-5-5", usage: { input_tokens: 1_200, output_tokens: 500 }, stop_reason: claudeStop }), { status: 200 });
  }) as unknown as typeof fetch;
  return { fetcher, seen };
}
const quick = { gemini: { sleep: async () => {} } };

describe("executive assessment: wiring and permissions", () => {
  it("is an Oracle-only, template-only work kind for Yusuf, Claude first with Gemini free as backup, started by hand from its Ready-made chip or by Yusuf's one daily run (Khaneil's standing approval), never by a signal", () => {
    expect(RUNTIME_ADAPTERS.find((a) => a.work === EXEC_ASSESS_WORK)).toMatchObject({ provider: "oracle", job: "executive-assessment", modelCallsPerAttempt: 2 });
    expect(workKind(EXEC_ASSESS_WORK)).toMatchObject({ department: "agent_operations", lead: EXEC_ASSESS_AGENT, evidence: true });
    expect(workKind(EXEC_ASSESS_WORK)?.signals.test("rank the production gaps")).toBe(false);
    const t = TEMPLATES["EXEC-ASSESS-001"];
    expect(t.budgetUsd).toBeLessThanOrEqual(0.1);
    expect(t.build().tasks.find((x) => x.work === EXEC_ASSESS_WORK)?.agentId).toBe(EXEC_ASSESS_AGENT);
    // The chip only fills the New mission form (PR #871): Khaneil still plans and approves it, and no template
    // signal starts it (signals test above). The only schedule is the daily run Khaneil allowed on 2026-12-31
    // (server/executive/dailyAssessment.ts: one a day, off unless ATLAS_YUSUF_DAILY=on, its own tests).
    expect(readyMade().map((r) => r.template)).toContain("EXEC-ASSESS-001");
    // Khaneil, 2026-12-30 10:06 AM ET: "Implement claude as the default model for Yusuf". Claude Haiku first,
    // Gemini's free tier the only fallback; no second paid provider, and the step's cap stays $0.01.
    expect(EXEC_ROUTE).toEqual(["anthropic", "gemini_free"]);
    expect(t.build().tasks.find((x) => x.work === EXEC_ASSESS_WORK)?.maxCostUsd).toBe(0.01);
    // Intel > Cloud shows what the work really uses, read from the adapter; keep the two in step.
    expect(RUNTIME_ADAPTERS.find((a) => a.work === EXEC_ASSESS_WORK)?.providers).toEqual(EXEC_ROUTE.map((p) => (p === "gemini_free" ? "gemini" : p)));
    expect(AGENT_GRANTS[EXEC_ASSESS_AGENT]).toEqual(expect.arrayContaining(["intelligence.reason", "intelligence.gemini_free"]));
    // Read-only: no write grant came with this work.
    expect(AGENT_GRANTS[EXEC_ASSESS_AGENT].filter((c) => /engineering\.|deliver|send|publish|approve|merge/.test(c))).toEqual([]);
    expect(AGENT_INTELLIGENCE[EXEC_ASSESS_AGENT]).toMatchObject({ providers: ["anthropic"], monthlyUsd: { anthropic: 10 } });
    expect(GEMINI_PILOT[EXEC_ASSESS_AGENT]).toMatchObject({ slots: ["light"], maxClass: "aggregate", requestsPerDay: 4, missionTypes: ["operations_review"], schemas: ["exec_assessment"] });
  });
});

describe("executive assessment: read-only tools", () => {
  it("runs every tool, records what each read, and reads with SELECT and GET only", async () => {
    const { src } = env();
    const s = src();
    const f = await collectExecFacts(s, NOW);
    expect(f.tools.map((t) => [t.name, t.state])).toEqual(EXEC_TOOLS.map((t) => [t.name, "read"]));
    expect((s.db as Db & { sql: string[] }).sql.every((q) => /^\s*SELECT/i.test(q))).toBe(true);
    expect(GH_CALLS.every((p) => p.startsWith("/repos/khaneilcampbell/ai-ops-atlas/"))).toBe(true);
    expect(f.gaps.map((g) => [g.id, g.severity])).toEqual([
      ["G-incidents", "high"], ["G-ci-red", "high"],
      ["G-approved-idle", "medium"], ["G-orphan-steps", "medium"], ["G-eng-remediation-off", "medium"], ["G-n8n-failing", "medium"],
      ["G-n8n-silent", "low"], ["G-goals-unowned", "low"], ["G-reservations", "low"],
    ]);
    const orphan = f.gaps.find((g) => g.id === "G-orphan-steps")!;
    expect(orphan).toMatchObject({ count: 12, owner: EXEC_ASSESS_AGENT, approval: "khaneil", facts: ["F-orphans"] });
    expect(orphan.detail).toContain("ATLAS-007");
    expect(f.gaps.find((g) => g.id === "G-incidents")?.dependsOn).toEqual(["G-eng-remediation-off"]);
    for (const g of f.gaps) {
      expect(g.impact && g.action && g.acceptance, g.id).toBeTruthy();
      expect(OWNERS, g.id).toContain(g.owner);
      for (const id of g.facts) expect(f.facts.map((x) => x.id), g.id).toContain(id);
    }
    expect(f.facts.find((x) => x.id === "F-approved")?.value).toContain("ATLAS-019 approved 48 h ago, tied to a Compass goal");
  });

  it("lists a tool it can't reach instead of failing, and stops a slow one", async () => {
    const { src } = env();
    const f = await collectExecFacts(src({ gh: undefined, n8n: async () => ({ state: "not-configured", need: "N8N_API_KEY" }), health: () => new Promise<HealthReport>(() => {}), db: fakeDb({ runtime_jobs: new Error("down") }) }), NOW);
    const by = Object.fromEntries(f.tools.map((t) => [t.name, t]));
    expect(by.github_ci).toMatchObject({ state: "not_connected" });
    expect(by.n8n_executions).toMatchObject({ state: "unavailable", note: "N8N_API_KEY" });
    expect(by.integration_health).toMatchObject({ state: "unavailable", note: expect.stringMatching(/took over 6 s/) });
    expect(by.cloud_runtime).toMatchObject({ state: "unavailable" });
    expect(f.unavailable).toEqual(["cloud_runtime", "github_ci", "n8n_executions", "integration_health"]);
    expect(f.facts.some((x) => x.id === "F-worker")).toBe(false);
    // A partial read is a finding of its own, never a clean bill of health.
    expect(f.gaps.find((g) => g.id === "G-sources-unread")).toMatchObject({ severity: "medium", count: 4, approval: "none" });
    expect(f.facts.find((x) => x.id === "F-unread")?.value).toContain("github_ci (not connected)");
  }, 10_000);

  it("raises the unread-sources gap even when the sources it did read show nothing wrong", async () => {
    const { src } = env();
    const f = await collectExecFacts(src({ db: fakeDb({ missions: new Error("down"), mission_tasks: new Error("down"), eng_incidents: new Error("down") }) }), NOW);
    expect(f.gaps.map((g) => g.id)).toContain("G-sources-unread");
  }, 10_000);

  it("gives Gemini gap keys, severities and counts only: no mission codes, names, builds or dates", async () => {
    const { src } = env();
    const agg = execAggregate(await collectExecFacts(src(), NOW));
    expect(agg).toContain("gaps.orphan_steps.count = 12");
    expect(agg).toContain("gaps.incidents.blocked_by = eng_remediation_off");
    expect(agg).toContain("gaps.approved_idle.approval = khaneil");
    expect(agg).not.toMatch(/ATLAS-|atlas-cloud|e63d96|2026-|Registry|Step Runner|agent-operations-lead/);
  });
});

describe("executive assessment: the answer is checked against the gaps", () => {
  it("keeps each computed gap once, drops invented ones, and takes approval and acceptance from code", async () => {
    const { src } = env();
    const f = (await collectExecFacts(src(), NOW)) as ExecFacts;
    const v = validateExecAssessment(GEMINI_ANSWER, f);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.value.findings.map((x) => [x.id, x.rankedBy])).toEqual([
      ["G-ci-red", "model"], ["G-orphan-steps", "model"],
      ...f.gaps.filter((g) => !["G-ci-red", "G-orphan-steps"].includes(g.id)).map((g) => [g.id, "code"]),
    ]);
    expect(v.value.findings.map((x) => x.rank)).toEqual(f.gaps.map((_, i) => i + 1));
    expect(v.value).toMatchObject({ dropped: 1, duplicates: 1 });
    const orphan = v.value.findings[1];
    // The model only orders the gaps: severity, wording, owner, approval and acceptance stay Atlas's own, and the
    // model's words are kept apart as advice (review of PR #866: it saw only counts, so it can't restate facts).
    const g = f.gaps.find((x) => x.id === "G-orphan-steps")!;
    expect(orphan).toMatchObject({ severity: g.severity, problem: `${g.title}. ${g.detail}`, impact: g.impact, action: g.action, owner: g.owner, approval: g.approval, acceptance: g.acceptance });
    expect(orphan.advice).toContain("Fix the reject path");
    expect(orphan.evidence.map((e) => e.id)).toEqual(["F-orphans"]);
    expect(v.value.decisions.map((d) => d.gap)).toContain("G-approved-idle");
    expect(validateExecAssessment("not json", f)).toEqual({ ok: false, reason: expect.stringMatching(/JSON/) });
    expect(validateExecAssessment({ priorities: [] }, f)).toEqual({ ok: false, reason: expect.stringMatching(/summary/) });
  });
});

describe("executive assessment: fixes from ATLAS-022's first live run (2026-12-30)", () => {
  it("accepts the gap key the way a model echoes it from the data", async () => {
    expect(["orphan_steps", "gaps.orphan_steps", "gap orphan_steps", "G-orphan-steps", "Orphan_Steps", "gaps.orphan_steps.count", "orphan-steps"].map(normalGapKey)).toEqual(Array(7).fill("orphan_steps"));
    const { src } = env();
    const f = (await collectExecFacts(src(), NOW)) as ExecFacts;
    const v = validateExecAssessment({ summary: "s", priorities: [{ gap: "gaps.ci_red", next_action: "Fix it" }, { gap: "G-orphan-steps", next_action: "Close them" }, { gap: "gaps.made_up" }] }, f);
    expect(v.ok && v.value.findings.slice(0, 2).map((x) => [x.id, x.rankedBy])).toEqual([["G-ci-red", "model"], ["G-orphan-steps", "model"]]);
    expect(v.ok && v.value.dropped).toBe(1);
  });

  it("asks Claude for the compact shape only: key and next action, no restated facts", () => {
    const system = CLAUDE_SYSTEM;
    expect(system).toContain('"priorities": [{"gap": key, "next_action": string}]');
    expect(system).not.toContain('"impact"');
    expect(system).toMatch(/under 350 words/);
    expect(system).toContain("valid_gap_keys");
  });

  it("gives both models the exact list of valid gap keys", async () => {
    const { e, src } = env();
    const m = models(GEMINI_ANSWER, { summary: "cut" }, "max_tokens");
    await execAssessInfer(e, src(), job(), true, { fetcher: m.fetcher, ...quick }, NOW);
    expect(m.seen.map((x) => x.host)).toEqual(["api.anthropic.com", "generativelanguage.googleapis.com"]);
    for (const x of m.seen) expect(x.body).toMatch(/valid_gap_keys = incidents, ci_red, approved_idle/);
  });

  it("reports what a cut-off Claude call cost when Gemini answers after it", async () => {
    const { e, src } = env();
    const m = models(GEMINI_ANSWER, { summary: "cut" }, "max_tokens");
    const r = await execAssessInfer(e, src(), job(), true, { fetcher: m.fetcher, ...quick }, NOW);
    expect(r.body).toMatchObject({ state: "answered", model: "gemini-3.5-flash-lite", fallback: [expect.stringMatching(/cut off/)] });
    const cost = (r.body as { usage: { cost_usd: number } }).usage.cost_usd;
    expect(cost).toBeGreaterThan(0);
    expect(cost).toBeLessThanOrEqual(0.01);
  });
});

describe("executive assessment: the reasoning call", () => {
  it("asks Claude Haiku with thinking off, so the answer gets the whole output ceiling (ATLAS-023 was cut off by default thinking)", async () => {
    const { e, src } = env();
    const m = models();
    await execAssessInfer(e, src(), job(), true, { fetcher: m.fetcher, ...quick }, NOW);
    const body = JSON.parse(m.seen[0].body) as { model: string; max_tokens: number; thinking?: unknown; output_config?: unknown };
    expect(body).toMatchObject({ model: "claude-haiku-5-5", max_tokens: 1_000, thinking: { type: "disabled" } });
    expect(body.output_config).toBeUndefined();
    // Sonnet 5.5 and Opus 5.5 refuse thinking off: they get the lowest effort instead.
    expect(reasoningShape("claude-sonnet-5-5")).toEqual({ output_config: { effort: "low" } });
    expect(reasoningShape("claude-opus-5-5")).toEqual({ output_config: { effort: "low" } });
  });

  it("answers from Claude Haiku first with one call inside the step's cap, and asks Gemini nothing", async () => {
    const { e, sqlite, src } = env();
    const m = models();
    const r = await execAssessInfer(e, src(), job(), true, { fetcher: m.fetcher, ...quick }, NOW);
    expect(r.body).toMatchObject({ state: "answered", model: "claude-haiku-5-5" });
    expect((r.body as { fallback?: unknown }).fallback).toBeUndefined();
    expect((r.body as { usage: { cost_usd: number } }).usage.cost_usd).toBeGreaterThan(0);
    expect((r.body as { usage: { cost_usd: number } }).usage.cost_usd).toBeLessThanOrEqual(0.01);
    expect(m.seen.map((x) => x.host)).toEqual(["api.anthropic.com"]);
    // Claude (paid API, not used for training) reads Atlas's own facts with their mission codes, the same records
    // as the report; Gemini's free tier gets counts only (test above). Neither ever gets a key.
    expect(m.seen[0].body).toContain("ATLAS-007");
    expect(m.seen[0].body).not.toMatch(/sk-ant|AIza|INTELLIGENCE_GATEWAY_TOKEN/);
    const rows = sqlite.prepare("SELECT agent, run_id, provider, state FROM intelligence_log WHERE id <> 'old'").all();
    expect(rows).toEqual([expect.objectContaining({ agent: EXEC_ASSESS_AGENT, run_id: runIdOf(job()), provider: "anthropic", state: "done" })]);
  });

  it("falls back only to Gemini's free tier, at $0 under its own run id, when Claude can't answer", async () => {
    const { e, sqlite, src } = env({ INTELLIGENCE_ANTHROPIC: undefined });
    const m = models();
    const r = await execAssessInfer(e, src(), job(), true, { fetcher: m.fetcher, ...quick }, NOW);
    expect(r.body).toMatchObject({ state: "answered", model: "gemini-3.5-flash-lite", usage: { cost_usd: 0 }, fallback: [expect.stringMatching(/^Claude /)] });
    expect(m.seen.map((x) => x.host)).toEqual(["generativelanguage.googleapis.com"]);
    const rows = sqlite.prepare("SELECT run_id, provider, state FROM intelligence_log WHERE id <> 'old' AND state <> 'denied'").all();
    expect(rows).toEqual([expect.objectContaining({ run_id: `${runIdOf(job())}.gemini`, provider: "gemini", state: "done" })]);
  });

  it("with the route set to Gemini alone, answers from the free tier at $0 and nothing reaches Anthropic", async () => {
    const { e, sqlite, src } = env();
    const m = models();
    const r = await execAssessInfer(e, src(), job(), true, { fetcher: m.fetcher, route: ["gemini_free"], ...quick }, NOW);
    expect(r.body).toMatchObject({ state: "answered", model: "gemini-3.5-flash-lite", usage: { cost_usd: 0 } });
    expect(m.seen.map((x) => x.host)).toEqual(["generativelanguage.googleapis.com"]);
    expect(m.seen[0].body).not.toMatch(/ATLAS-0|e63d96|Registry/);
    const rows = sqlite.prepare("SELECT agent, run_id, provider, state, cost_usd FROM intelligence_log WHERE id <> 'old'").all() as { agent: string; run_id: string; provider: string; state: string; cost_usd: number }[];
    expect(rows).toEqual([expect.objectContaining({ agent: EXEC_ASSESS_AGENT, run_id: runIdOf(job()), provider: "gemini", state: "done", cost_usd: 0 })]);
  });

  it("fails explicitly when neither model can answer, and never reaches a third provider", async () => {
    const off = env({ INTELLIGENCE_GEMINI: undefined, INTELLIGENCE_ANTHROPIC: undefined });
    const none = models();
    const both = await execAssessInfer(off.e, off.src(), job(), true, { fetcher: none.fetcher, ...quick }, NOW);
    expect(both.body).toMatchObject({ state: "failed", reason: expect.stringMatching(/No model on Yusuf's route.*Claude.*Gemini/) });
    expect(none.seen).toHaveLength(0);
    const { e, src } = env({ INTELLIGENCE_GEMINI: undefined });
    const m = models();
    const r = await execAssessInfer(e, src(), job(), true, { fetcher: m.fetcher, route: ["gemini_free"], ...quick }, NOW);
    expect(r.body).toMatchObject({ state: "failed", reason: expect.stringMatching(/No model on Yusuf's route.*INTELLIGENCE_GEMINI/) });
    expect(m.seen).toHaveLength(0);
    const c = await execAssessInfer(e, src(), job(), true, { fetcher: m.fetcher, route: ["gemini_free", "anthropic"], ...quick }, NOW);
    expect(c.body).toMatchObject({ state: "answered", model: "claude-haiku-5-5", fallback: [expect.stringMatching(/^Gemini denied/)] });
    expect(m.seen.map((x) => x.host)).toEqual(["api.anthropic.com"]);
  });

  it("is refused by the emergency stop before any model is asked, and the report names the stop", async () => {
    const { e, sqlite, src } = env();
    sqlite.exec("UPDATE ops_control SET active = 1, reason = 'drill'");
    const m = models();
    const r = await execAssessInfer(e, src(), job(), true, { fetcher: m.fetcher, ...quick }, NOW);
    expect(r.body).toMatchObject({ state: "failed", reason: expect.stringMatching(/Emergency stop is on/) });
    expect((r.body as { facts: ExecFacts }).facts.gaps.map((g) => g.id)).toContain("G-stop");
    const paid = await execAssessInfer(e, src(), job(), true, { fetcher: m.fetcher, route: ["anthropic"], ...quick }, NOW);
    expect(paid.body).toMatchObject({ state: "failed", reason: expect.stringMatching(/stop/i) });
    expect(m.seen).toHaveLength(0);
  });

  it("dry runs ask no model; wrong jobs and a bad live flag are refused; unreadable records make no call", async () => {
    const { e, src } = env();
    const m = models();
    expect((await execAssessInfer(e, src(), job(), false, { fetcher: m.fetcher, ...quick }, NOW)).body).toMatchObject({ state: "dry_run" });
    expect((await execAssessInfer(e, src(), job({ agent_id: "repo-intelligence" }), true, { fetcher: m.fetcher }, NOW)).status).toBe(409);
    expect((await execAssessInfer(e, src(), job({ work: "engineering.repo_health" }), true, { fetcher: m.fetcher }, NOW)).status).toBe(409);
    expect((await execAssessInfer(e, src(), job(), "yes", { fetcher: m.fetcher }, NOW)).status).toBe(400);
    const down = await execAssessInfer(e, { db: fakeDb({ "atlas.": new Error("down") }) }, job(), true, { fetcher: m.fetcher }, NOW);
    expect(down.body).toMatchObject({ state: "failed", reason: expect.stringMatching(/couldn't be read/) });
    expect(m.seen).toHaveLength(0);
  });

  it("refuses a Gemini answer that ranks nothing usable and says so", async () => {
    const { e, src } = env();
    const m = models({ summary: "", priorities: [], unknowns: [], evidence: [{ source_id: "C1", point: "p" }] });
    const r = await execAssessInfer(e, src(), job(), true, { fetcher: m.fetcher, route: ["gemini_free"], ...quick }, NOW);
    expect(r.body).toMatchObject({ state: "failed", reason: expect.stringMatching(/refused.*summary/) });
  });
});
