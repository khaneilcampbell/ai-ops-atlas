// Atlas Context Bridge on the web site: POST /mcp for ChatGPT (read-only MCP) and
// /api/context-bridge for the owner's settings panel. The protocol, tools and safety rules live in
// src/contextBridge/; this file adds authentication, the kill switch, D1 bookkeeping (settings,
// audit, rate counts) and the live read-only sources.
//
// Who can call /mcp: only a request carrying a Cloudflare Access token for the separate MCP Access
// application (ACCESS_MCP_AUD), issued to the owner's email (CONTEXT_BRIDGE_OWNER). Access with
// Managed OAuth signs ChatGPT in; the token is checked here again so a misconfigured Access policy
// still fails closed. The bridge writes only its own audit, rate and settings rows; it has no route
// to Atlas's records, n8n, GitHub or secrets.

import { verifyAccess, type AccessEnv, type CertFetcher } from "./access";
import type { D1 } from "./live";
import { reply } from "./http";
import { withDb, type Db, type DbEnv } from "./data/db";
import { advisorIdentity, DEFAULT_DOMAINS, DOMAINS, isDomain, type AdvisorIdentity, type DomainId } from "../src/contextBridge/domains";
import { handleRpc, RATE_LIMITS, toolList, type AuditEntry, type AuthContext, type RateStore } from "../src/contextBridge/mcp";
import type { ContextSnapshot, LiveFacts, SourceRef } from "../src/contextBridge/types";
import { commerceFrom, reportsFrom, type AgentReportRow, type ReportRow, type ReportsIntel, departmentsFrom, missionsFrom, runTotalsFrom, type AgentCompetencies, type DepartmentRow, type RunDayRow, systemHealthFrom, workflowHealthFrom, type ApprovalRow, type DeliverableRow, type EventRow, type MissionRow, type PaymentTotalRow, type TaskRow } from "../src/contextBridge/live";
import { domainsOf, toolNamed } from "../src/contextBridge/tools";
import type { WorkflowFact } from "../src/contextBridge/types";
import { n8nSnapshot, type N8nEnv } from "./n8n";
import { healthReport, type HealthEnv } from "./health";
import { edgeCache } from "./properties";
import { SERVER_ACADEMY } from "./academy/assess";
import { enabledCategories, listDevices, readMacSnapshot, registerDevice, revokeDevice, setCategory } from "./macSnapshot";
import { isMacCategory, MAC_CATEGORIES } from "../src/contextBridge/macSnapshot";
import { maturity, type AssessmentEvidence } from "../src/academy/maturity";
import type { AcademyRegistry } from "../src/academy/types";

export const MCP_PATH = "/mcp";
export const SETTINGS_PATH = "/api/context-bridge";
export const SNAPSHOT_ASSET = "/context-bridge/snapshot.json";
export const MAX_MCP_BODY = 64_000;
const AUDIT_KEEP_MS = 30 * 86_400_000;

/** Browser origins allowed to call /mcp (ChatGPT, and Claude custom connectors). Both usually call from their servers and send none. */
export const MCP_ORIGINS = ["https://chatgpt.com", "https://chat.openai.com", "https://claude.ai"];

export interface BridgeEnv extends AccessEnv, N8nEnv {
  LIVE?: D1;
  ASSETS?: { fetch(req: Request | string): Promise<Response> };
  /** The Application Audience tag of the separate MCP Access application. */
  ACCESS_MCP_AUD?: string;
  /** The one email allowed to use the bridge. Required: without it /mcp stays closed. */
  CONTEXT_BRIDGE_OWNER?: string;
  /** "1" switches /mcp on. Anything else keeps it closed, whatever the settings say. */
  CONTEXT_BRIDGE_ENABLED?: string;
  /** Hyperdrive config that logs in as atlas_advisor (docs/context-bridge/proposed-migration-advisor.sql). Optional. */
  ATLAS_ADVISOR_DB?: { connectionString: string };
}

// ---- D1 bookkeeping --------------------------------------------------------------------------

const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS bridge_settings (id INTEGER PRIMARY KEY CHECK (id = 1), domains TEXT NOT NULL, revoked_at TEXT, updated_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS bridge_audit (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, email TEXT, method TEXT NOT NULL, tool TEXT, ok INTEGER NOT NULL, code TEXT, args TEXT, items INTEGER, bytes INTEGER NOT NULL, flags INTEGER NOT NULL, request_id TEXT NOT NULL, duration_ms INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS bridge_audit_at ON bridge_audit(at)",
  "CREATE TABLE IF NOT EXISTS bridge_rate (k TEXT PRIMARY KEY, n INTEGER NOT NULL, expires INTEGER NOT NULL)",
];

const ready = new WeakSet<D1>();
async function ensure(db: D1) {
  if (ready.has(db)) return;
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
  ready.add(db);
}

export interface BridgeSettings {
  domains: DomainId[];
  revokedAt: string | null;
  updatedAt: string | null;
}

export async function readSettings(db: D1 | undefined): Promise<BridgeSettings> {
  if (!db) return { domains: DEFAULT_DOMAINS, revokedAt: null, updatedAt: null };
  await ensure(db);
  const { results } = await db.prepare("SELECT domains, revoked_at, updated_at FROM bridge_settings WHERE id = 1").all<{ domains: string; revoked_at: string | null; updated_at: string }>();
  const row = results[0];
  if (!row) return { domains: DEFAULT_DOMAINS, revokedAt: null, updatedAt: null };
  let domains: DomainId[] = DEFAULT_DOMAINS;
  try {
    const parsed: unknown = JSON.parse(row.domains);
    if (Array.isArray(parsed)) domains = parsed.filter(isDomain);
  } catch {
    /* a damaged row falls back to the defaults */
  }
  return { domains, revokedAt: row.revoked_at, updatedAt: row.updated_at };
}

async function writeSettings(db: D1, s: { domains: DomainId[]; revokedAt: string | null }, now: number) {
  await ensure(db);
  await db
    .prepare("INSERT INTO bridge_settings (id, domains, revoked_at, updated_at) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET domains = excluded.domains, revoked_at = excluded.revoked_at, updated_at = excluded.updated_at")
    .bind(JSON.stringify(s.domains), s.revokedAt, new Date(now).toISOString())
    .run();
}

export function d1RateStore(db: D1): RateStore {
  return {
    async hit(key, windowMs, now) {
      await ensure(db);
      const bucket = Math.floor(now / windowMs);
      const k = `${key}:${windowMs}:${bucket}`;
      const { results } = await db
        .prepare("INSERT INTO bridge_rate (k, n, expires) VALUES (?, 1, ?) ON CONFLICT(k) DO UPDATE SET n = n + 1 RETURNING n")
        .bind(k, (bucket + 1) * windowMs)
        .all<{ n: number }>();
      return results[0]?.n ?? 1;
    },
  };
}

export async function writeAudit(db: D1, e: AuditEntry) {
  await ensure(db);
  await db.batch([
    db
      .prepare("INSERT INTO bridge_audit (at, email, method, tool, ok, code, args, items, bytes, flags, request_id, duration_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(e.at, e.email, e.method, e.tool, e.ok ? 1 : 0, e.code, e.args ? JSON.stringify(e.args) : null, e.items, e.bytes, e.flags, e.requestId, e.durationMs),
    db.prepare("DELETE FROM bridge_audit WHERE at < ?").bind(new Date(Date.parse(e.at) - AUDIT_KEEP_MS).toISOString()),
    db.prepare("DELETE FROM bridge_rate WHERE expires < ?").bind(Date.parse(e.at)),
  ]);
}

// ---- authentication --------------------------------------------------------------------------

export type McpAuth = { ok: true; auth: AuthContext } | { ok: false; status: number; reason: string };

/** Checks the Access token for the MCP application and the owner email. Fails closed. */
export async function mcpAccess(req: Request, env: BridgeEnv, now = Date.now(), certs?: CertFetcher): Promise<McpAuth> {
  const owner = env.CONTEXT_BRIDGE_OWNER?.trim().toLowerCase();
  if (!env.ACCESS_MCP_AUD || !owner) return { ok: false, status: 503, reason: "Atlas Context Bridge isn't set up (ACCESS_MCP_AUD or CONTEXT_BRIDGE_OWNER missing)." };
  const res = await verifyAccess(req.headers.get("cf-access-jwt-assertion"), { ACCESS_TEAM_DOMAIN: env.ACCESS_TEAM_DOMAIN, ACCESS_AUD: env.ACCESS_MCP_AUD, ALLOWED_EMAILS: owner }, now, certs);
  if (!res.ok) return res;
  return { ok: true, auth: { email: res.email, expiresAt: (res.exp ?? 0) * 1000 } };
}

// ---- snapshot and live sources ---------------------------------------------------------------

export interface Deps {
  now?: () => number;
  certs?: CertFetcher;
  /** Tests pass a snapshot; the site reads the one built into the deploy. */
  repoSnapshot?: () => Promise<ContextSnapshot>;
  live?: (env: BridgeEnv, domains: DomainId[], catalog: readonly WorkflowFact[]) => Promise<{ live: LiveFacts; sources: SourceRef[] }>;
  fetcher?: typeof fetch;
}

async function deploySnapshot(req: Request, env: BridgeEnv): Promise<ContextSnapshot> {
  if (!env.ASSETS) throw new Error("no assets binding");
  const r = await env.ASSETS.fetch(new Request(new URL(SNAPSHOT_ASSET, req.url)));
  if (!r.ok) throw new Error(`snapshot ${r.status}`);
  return (await r.json()) as ContextSnapshot;
}

/** Runs reported to the live feed in the last 3 days, per agent. Read with fixed SQL only. */
export async function liveRuns(db: D1, now: number): Promise<NonNullable<LiveFacts["executions"]>> {
  const since = new Date(now - 3 * 86_400_000).toISOString();
  const { results } = await db.prepare("SELECT at, body FROM events WHERE kind = 'agent_run' AND at >= ? ORDER BY at DESC LIMIT 500").bind(since).all<{ at: string; body: string }>();
  const by = new Map<string, NonNullable<LiveFacts["executions"]>[number]>();
  for (const row of results) {
    let run: { project?: unknown; agents?: unknown; status?: unknown };
    try {
      run = JSON.parse(row.body);
    } catch {
      continue;
    }
    if (!Array.isArray(run.agents)) continue;
    for (const agentId of run.agents) {
      if (typeof agentId !== "string") continue;
      const e = by.get(agentId) ?? { agentId, project: String(run.project ?? ""), ok: 0, failed: 0, other: 0, lastStatus: String(run.status ?? ""), lastAt: row.at };
      if (run.status === "ok") e.ok++;
      else if (run.status === "failed") e.failed++;
      else e.other++;
      by.set(agentId, e);
    }
  }
  return [...by.values()];
}

/**
 * The bridge's database reads: fixed SELECT statements over the atlas_advisor views only (see
 * docs/context-bridge/proposed-migration-advisor.sql), bounded by LIMITs. Never takes SQL or
 * identifiers from the caller.
 */
export async function readAdvisorDb(t: Pick<Db, "query">, want: { missions: boolean; commerce: boolean; goals: boolean; memory: boolean; agents?: boolean; academy?: boolean }, live: LiveFacts, sources: SourceRef[], at: string): Promise<void> {
  if (want.missions) {
    // Fixed statements over the advisor views only; bounded by LIMIT and a 30-day event window.
    const missions = await t.query<MissionRow>("SELECT id, code, title, objective, state, state_reason, priority, autonomy, mode, budget_usd, spent_usd, deadline, partial, updated_at, completed_at FROM atlas.advisor_missions ORDER BY updated_at DESC LIMIT 50");
    const ids = missions.map((m) => m.id);
    const tasks = ids.length ? await t.query<TaskRow>("SELECT mission_id, plan_key, title, department, agent_id, state, outcome, attempts, revisions, cost_usd, blocked_reason, error, gated, finished_at FROM atlas.advisor_mission_tasks WHERE mission_id IN (SELECT id FROM atlas.advisor_missions ORDER BY updated_at DESC LIMIT 50) LIMIT 1000") : [];
    const deliverables = ids.length ? await t.query<DeliverableRow>("SELECT mission_id, verified, dry_run FROM atlas.advisor_mission_deliverables WHERE mission_id IN (SELECT id FROM atlas.advisor_missions ORDER BY updated_at DESC LIMIT 50) LIMIT 1000") : [];
    const events = ids.length ? await t.query<EventRow>("SELECT mission_id, kind, created_at FROM atlas.advisor_mission_events WHERE mission_id IN (SELECT id FROM atlas.advisor_missions ORDER BY updated_at DESC LIMIT 50) AND created_at > now() - interval '30 days' ORDER BY created_at DESC LIMIT 2000") : [];
    const approvals = await t.query<ApprovalRow>("SELECT id, kind, area, status, proposed_action, requested_by, created_at, expires_at FROM atlas.advisor_approvals WHERE status = 'pending' ORDER BY created_at DESC LIMIT 50");
    live.missions = missionsFrom({ missions, tasks, approvals, deliverables, events });
    sources.push({ id: "missions", label: "Missions, steps and approvals (read-only views)", ref: "Postgres atlas.advisor_missions, advisor_mission_tasks, advisor_mission_events, advisor_mission_deliverables, advisor_approvals", verification: "production", sourceType: "postgres", freshnessClass: "missions", evidence: ["production_recorded"], readAt: at, observedAt: at });
  }
  if (want.commerce) {
    const rows = await t.query<PaymentTotalRow>("SELECT paid_on, currency, livemode, product_ref, charge_status, orders, gross_cents, refund_cents, fee_cents, last_verified_at FROM atlas.advisor_payment_totals ORDER BY paid_on DESC LIMIT 1000");
    live.commerce = commerceFrom(rows);
    sources.push({ id: "commerce", label: "Stripe-verified payment ledger (totals view)", ref: "Postgres atlas.advisor_payment_totals (from atlas.commerce_payments, migration 0018)", verification: "production", sourceType: "postgres", freshnessClass: "commerce", evidence: ["production_recorded", "independently_verified"], readAt: at, observedAt: live.commerce.lastVerifiedAt });
  }
  if (want.agents) {
    const rows = await t.query<RunDayRow>("SELECT agent_id, day, status, runs, cost_usd, input_tokens, output_tokens, last_at FROM atlas.advisor_agent_run_days WHERE day > now() - interval '30 days' ORDER BY day DESC LIMIT 3000");
    live.agentRuns = runTotalsFrom(rows, 30);
    const depts = await t.query<DepartmentRow>("SELECT department, completed, failed, blocked, revisions, retries, cost_usd, avg_seconds FROM atlas.department_performance LIMIT 50");
    live.departments = departmentsFrom(depts);
    sources.push({ id: "agent_runs", label: "Agent runs and department work (read-only views)", ref: "Postgres atlas.advisor_agent_run_days (last 30 days), atlas.department_performance", verification: "production", sourceType: "postgres", freshnessClass: "agents", evidence: ["production_recorded"], readAt: at, observedAt: at });
  }
  if (want.academy) {
    const rows = await t.query<AcademyRow>("SELECT agent_id, competency_id, competency_version, scenario_id, mode, score, pass, grader, owner_verdict, created_at FROM atlas.advisor_academy ORDER BY created_at DESC LIMIT 2000");
    live.academy = academyFrom(rows, SERVER_ACADEMY, Date.parse(at));
    sources.push({ id: "academy", label: "Atlas Academy graded assessments (read-only view)", ref: "Postgres atlas.advisor_academy + academy/ curricula on main", verification: "production", sourceType: "postgres", freshnessClass: "academy", evidence: ["production_recorded", "derived"], readAt: at, observedAt: at });
  }
  if (want.goals) {
    const rows = await t.query<{ id: string; code: string | null; level: string | null; title: string; status: string; updated_at: string }>("SELECT id, code, level, title, status, updated_at FROM atlas.advisor_goals ORDER BY updated_at DESC LIMIT 100");
    live.goals = rows.map((g) => ({ id: g.code ?? g.id, level: g.level ?? "goal", title: g.title, status: g.status, updatedAt: g.updated_at ? new Date(g.updated_at).toISOString() : null }));
    sources.push({ id: "goals", label: "Goals (read-only view)", ref: "Postgres atlas.advisor_goals", verification: "production", sourceType: "postgres", freshnessClass: "strategy", readAt: at });
  }
  if (want.memory) {
    const rows = await t.query<{ id: string; agent_id: string | null; kind: string; title: string; content: string; created_at: string }>("SELECT id, agent_id, kind, title, content, created_at FROM atlas.advisor_memory ORDER BY created_at DESC LIMIT 200");
    live.memory = rows.map((m) => ({ id: m.id, agentId: m.agent_id, kind: m.kind, text: `${m.title}: ${m.content}`, createdAt: new Date(m.created_at).toISOString() }));
    sources.push({ id: "memory", label: "Reviewed agent memory (read-only view)", ref: "Postgres atlas.advisor_memory", verification: "production", sourceType: "postgres", freshnessClass: "agents", readAt: at });
  }
}

export interface AcademyRow { agent_id: string; competency_id: string; competency_version: string; scenario_id: string; mode: string; score: string | number; pass: boolean; grader: string; owner_verdict: string | null; created_at: string | Date }

/**
 * Maturity per enrolled agent and competency, from graded assessments only (src/academy/maturity.ts:
 * self-grading never counts). Mission practice is not read here, so levels that need practice
 * evidence stay at the assessment-proven level; the tool says so.
 */
export function academyFrom(rows: AcademyRow[], reg: AcademyRegistry, nowMs: number): AgentCompetencies[] {
  const ev: AssessmentEvidence[] = rows.map((r) => ({ scenarioId: r.scenario_id, competencyId: r.competency_id, competencyVersion: r.competency_version, agentId: r.agent_id, grader: r.grader, score: Number(r.score), pass: r.pass, at: new Date(r.created_at).toISOString(), mode: r.mode === "trained" ? "trained" : "baseline" }));
  return reg.enrollments.map((e) => ({
    agentId: e.agent,
    enrolled: true,
    competencies: e.competencies.map((c) => {
      const entry = reg.competencies.find((x) => x.id === c.id);
      const version = entry?.version ?? null;
      const mine = rows.filter((r) => r.agent_id === e.agent && r.competency_id === c.id);
      const m = maturity(e.agent, { id: c.id, version: version ?? "0" }, reg.scenarios.get(c.id) ?? [], ev, [], nowMs);
      return {
        competencyId: c.id,
        version,
        target: c.target,
        level: m.level,
        label: m.label,
        because: m.because,
        next: m.next,
        stale: m.stale,
        assessments: { total: mine.length, passed: mine.filter((r) => r.pass).length, independentlyGraded: mine.filter((r) => r.grader !== r.agent_id).length, ownerConfirmed: mine.filter((r) => r.owner_verdict === "keep" || r.owner_verdict === "confirmed").length },
        lastAssessedAt: mine.length ? new Date(mine[0].created_at).toISOString() : null,
      };
    }),
  }));
}

/** Upstream reads get this long before the answer goes out as partial. */
export const LIVE_TIMEOUT_MS = 8_000;

function within<T>(p: Promise<T>, ms = LIVE_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<T>((_, reject) => (timer = setTimeout(() => reject(new Error("timed out")), ms)))]).finally(() => clearTimeout(timer));
}

const reasonOf = (e: unknown) => (e instanceof Error && e.message === "timed out" ? "Did not answer in time." : "The source returned an error.");

/** Report metadata from D1: latest version of each real (not sample, not archived) output, and agent report counts. */
export async function readReports(db: D1): Promise<ReportsIntel> {
  const { results: rows } = await db
    .prepare(
      "SELECT v.title, v.format, v.agent, v.workflow, v.approval, v.storage_state, v.verified_at, v.produced_at FROM library_outputs o JOIN library_versions v ON v.output_id = o.id AND v.version = (SELECT MAX(version) FROM library_versions x WHERE x.output_id = o.id) WHERE o.sample = 0 AND v.sample = 0 ORDER BY v.produced_at DESC LIMIT 100",
    )
    .all<ReportRow>();
  const { results: agents } = await db.prepare("SELECT agent, COUNT(*) AS n, MAX(at) AS last_at FROM agent_reports GROUP BY agent ORDER BY last_at DESC LIMIT 100").all<AgentReportRow>();
  return reportsFrom(rows, agents);
}

export async function defaultLive(env: BridgeEnv, domains: DomainId[], catalog: readonly WorkflowFact[], now: number, fetcher: typeof fetch = fetch, needs?: readonly string[]): Promise<{ live: LiveFacts; sources: SourceRef[] }> {
  // A source is read only when its domain is on and (when the tool says) the tool needs it.
  const need = (domain: DomainId, source: string) => domains.includes(domain) && (!needs || needs.includes(source));
  const live: LiveFacts = { unavailable: [] };
  const sources: SourceRef[] = [];
  const at = new Date(now).toISOString();
  const cache = edgeCache();
  const tasks: Promise<void>[] = [];
  if (need("workflows", "n8n")) {
    tasks.push(
      within(n8nSnapshot(env, cache, fetcher, now))
        .then((n) => {
          if (n.state !== "ok") return void live.unavailable!.push({ sourceId: "n8n", reason: n.need });
          live.workflowHealth = workflowHealthFrom(n, catalog);
          sources.push({ id: "n8n", label: "n8n workflows and recent runs (read-only key)", ref: "n8n public API: workflows, executions (summary only, cached 60 s)", verification: "production", sourceType: "n8n", freshnessClass: "workflows", evidence: ["live_observed"], readAt: at, observedAt: n.fetchedAt });
        })
        .catch((e) => void live.unavailable!.push({ sourceId: "n8n", reason: reasonOf(e) })),
    );
  }
  if (need("health", "health")) {
    tasks.push(
      within(healthReport(env as HealthEnv, cache, fetcher, now))
        .then((r) => {
          live.systemHealth = systemHealthFrom(r);
          sources.push({ id: "health", label: "Production health report", ref: "server/health.ts healthReport (same checks as Intel → System Health)", verification: "production", sourceType: "cloudflare", freshnessClass: "system_health", evidence: ["live_observed"], readAt: at, observedAt: r.checkedAt });
        })
        .catch((e) => void live.unavailable!.push({ sourceId: "health", reason: reasonOf(e) })),
    );
  }
  await Promise.all(tasks);
  if (env.LIVE && need("workflows", "runs")) {
    try {
      live.executions = await liveRuns(env.LIVE, now);
      sources.push({ id: "runs", label: "Live run feed (D1 events)", ref: "D1 atlas-live events, kind agent_run, last 3 days", verification: "production", sourceType: "d1", freshnessClass: "workflows", evidence: ["production_recorded", "self_reported"], readAt: at });
    } catch {
      /* stays not_available */
    }
  }
  if (env.LIVE && need("intelligence", "reports")) {
    try {
      live.reports = await within(readReports(env.LIVE));
      sources.push({ id: "reports", label: "Output Library and agent reports (metadata only)", ref: "D1 atlas-live library_outputs/library_versions, agent_reports: fixed SELECTs, no bodies", verification: "production", sourceType: "d1", freshnessClass: "agents", evidence: ["production_recorded", "self_reported"], readAt: at });
    } catch (e) {
      live.unavailable!.push({ sourceId: "reports", reason: reasonOf(e) });
    }
  }
  if (env.LIVE && need("mac", "mac")) {
    try {
      live.macSnapshot = await within(readMacSnapshot(env.LIVE));
      const times = live.macSnapshot.map((c) => c.capturedAt).sort();
      const latest = times[times.length - 1];
      sources.push({ id: "mac_snapshot", label: "Mac app snapshot (approved categories)", ref: "D1 atlas-live bridge_mac_snapshot, pushed by the Mac with its device key", verification: "production", sourceType: "mac_snapshot", freshnessClass: "mac_snapshot", evidence: ["synchronized_snapshot"], readAt: at, observedAt: latest ?? at });
    } catch (e) {
      live.unavailable!.push({ sourceId: "mac_snapshot", reason: reasonOf(e) });
    }
  }
  const wantGoals = need("strategy", "goals");
  const wantMemory = need("memory", "memory");
  const wantMissions = need("missions", "missions");
  const wantCommerce = need("commerce", "commerce");
  const wantAgents = need("agents", "agent_runs");
  const wantAcademy = need("academy", "academy");
  const wantDb = wantGoals || wantMemory || wantMissions || wantCommerce || wantAgents || wantAcademy;
  if (wantDb && !env.ATLAS_ADVISOR_DB) {
    const reason = "The read-only database role isn't set up (ATLAS_ADVISOR_DB not bound; docs/context-bridge/proposed-migration-advisor.sql).";
    for (const [want, id] of [[wantMissions, "missions"], [wantCommerce, "commerce"], [wantGoals, "goals"], [wantMemory, "memory"], [wantAgents, "agent_runs"], [wantAcademy, "academy"]] as const) if (want) live.unavailable!.push({ sourceId: id, reason });
  }
  if (env.ATLAS_ADVISOR_DB && wantDb) {
    try {
      await within(withDb({ ATLAS_DB: env.ATLAS_ADVISOR_DB } as DbEnv, (db) =>
        db.tx(async (t) => {
          await t.query("SET TRANSACTION READ ONLY");
          await readAdvisorDb(t, { missions: wantMissions, commerce: wantCommerce, goals: wantGoals, memory: wantMemory, agents: wantAgents, academy: wantAcademy }, live, sources, at);
        }),
      ));
    } catch (e) {
      // Stays not_available with the reason; the settings panel shows the blocker.
      for (const [want, id] of [[wantMissions, "missions"], [wantCommerce, "commerce"], [wantGoals, "goals"], [wantMemory, "memory"], [wantAgents, "agent_runs"], [wantAcademy, "academy"]] as const) if (want) live.unavailable!.push({ sourceId: id, reason: reasonOf(e) });
    }
  }
  return { live, sources };
}

// ---- routes ----------------------------------------------------------------------------------

const rpcHeaders = { "cache-control": "no-store", "content-type": "application/json" };

export async function handleMcp(req: Request, env: BridgeEnv, deps: Deps = {}): Promise<Response> {
  const now = deps.now ?? Date.now;
  const requestId = req.headers.get("cf-ray") ?? crypto.randomUUID();
  if (env.CONTEXT_BRIDGE_ENABLED !== "1") return reply(503, { message: "Atlas Context Bridge is switched off." });
  const access = await mcpAccess(req, env, now(), deps.certs);
  if (!access.ok) return Response.json({ message: access.reason }, { status: access.status, headers: { ...rpcHeaders, "www-authenticate": 'Bearer realm="atlas-context-bridge"' } });
  const origin = req.headers.get("origin");
  if (origin && !MCP_ORIGINS.includes(origin)) return reply(403, { message: "This origin may not call Atlas Context Bridge." });
  if (req.method === "GET") return new Response(null, { status: 405, headers: { allow: "POST" } }); // no server-sent stream
  if (req.method !== "POST") return reply(405, { message: "Read-only MCP: POST JSON-RPC only." });
  if (!/application\/json/i.test(req.headers.get("content-type") ?? "")) return reply(415, { message: "Send application/json." });
  if (Number(req.headers.get("content-length") ?? 0) > MAX_MCP_BODY) return reply(413, { message: "Request too large." });
  const text = await req.text();
  if (text.length > MAX_MCP_BODY) return reply(413, { message: "Request too large." });
  let message: unknown;
  try {
    message = JSON.parse(text);
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error." } }, { status: 400, headers: rpcHeaders });
  }

  const settings = await readSettings(env.LIVE);
  const identity: AdvisorIdentity = advisorIdentity(settings.domains, Boolean(settings.revokedAt));
  const memRate = new Map<string, number>();
  const rate: RateStore = env.LIVE ? d1RateStore(env.LIVE) : { hit: (k) => memRate.set(k, (memRate.get(k) ?? 0) + 1).get(k)! };
  const answer = await handleRpc(message, {
    identity,
    auth: access.auth,
    requestId,
    now,
    rate,
    audit: async (e) => {
      if (env.LIVE) await writeAudit(env.LIVE, e);
    },
    snapshot: async (toolName?: string) => {
      const snap = await (deps.repoSnapshot ? deps.repoSnapshot() : deploySnapshot(req, env));
      const tool = toolName ? toolNamed(toolName) : undefined;
      // Only the sources this tool needs, and only the domains the owner left on: bounded upstream reads.
      const wanted = tool ? [...domainsOf(tool), ...(tool.reads ?? [])].filter((d) => identity.enabledDomains.includes(d)) : [];
      const { live, sources } = await (deps.live ? deps.live(env, wanted, snap.workflows) : defaultLive(env, wanted, snap.workflows, now(), deps.fetcher, tool?.needs ?? []));
      return { ...snap, live, sources: [...snap.sources, ...sources] };
    },
  });
  if (!answer) return new Response(null, { status: 202, headers: { "cache-control": "no-store" } });
  return Response.json(answer, { status: 200, headers: rpcHeaders });
}

/** What the owner's settings panel shows. Never claims a connection that hasn't happened. */
export async function bridgeStatus(env: BridgeEnv, now = Date.now()) {
  const settings = await readSettings(env.LIVE);
  const blockers: string[] = [];
  if (env.CONTEXT_BRIDGE_ENABLED !== "1") blockers.push("Switched off on the site (CONTEXT_BRIDGE_ENABLED is not 1).");
  if (!env.ACCESS_MCP_AUD) blockers.push("The MCP Access application isn't linked (ACCESS_MCP_AUD missing).");
  if (!env.CONTEXT_BRIDGE_OWNER) blockers.push("No owner email set (CONTEXT_BRIDGE_OWNER missing).");
  if (!env.LIVE) blockers.push("No D1 binding: settings, audit log and rate limits can't be kept.");
  if (!env.ATLAS_ADVISOR_DB) blockers.push("Goals and memory need the read-only atlas_advisor database binding (ATLAS_ADVISOR_DB); they answer \"not available\" until then.");
  let recent: Record<string, unknown>[] = [];
  let lastSuccess: string | null = null;
  let mac: { devices: Awaited<ReturnType<typeof listDevices>>; categories: { id: string; label: string; description: string; enabled: boolean }[] } | null = null;
  if (env.LIVE) {
    const on = await enabledCategories(env.LIVE);
    mac = { devices: await listDevices(env.LIVE), categories: MAC_CATEGORIES.map((c) => ({ id: c.id, label: c.label, description: c.description, enabled: on.includes(c.id) })) };
    await ensure(env.LIVE);
    ({ results: recent } = await env.LIVE.prepare("SELECT at, method, tool, ok, code, items, bytes, flags FROM bridge_audit ORDER BY id DESC LIMIT 25").all());
    const { results } = await env.LIVE.prepare("SELECT at FROM bridge_audit WHERE ok = 1 AND method = 'tools/call' ORDER BY id DESC LIMIT 1").all<{ at: string }>();
    lastSuccess = results[0]?.at ?? null;
  }
  const state = settings.revokedAt ? "revoked" : blockers.some((b) => !b.startsWith("Goals")) ? "not_ready" : lastSuccess ? "connected" : "ready_never_used";
  return {
    state,
    identity: { id: "atlas-strategic-advisor", name: "Atlas Strategic Advisor", permissions: ["read"] },
    owner: env.CONTEXT_BRIDGE_OWNER ? "set" : "missing",
    endpoint: MCP_PATH,
    domains: DOMAINS.map((d) => ({ id: d.id, label: d.label, description: d.description, enabled: settings.domains.includes(d.id) })),
    tools: toolList().map((t) => ({ name: t.name, title: t.title, scopes: t.securitySchemes[0].scopes })),
    rateLimits: RATE_LIMITS.map((r) => r.label),
    lastSuccess,
    recent,
    mac,
    revokedAt: settings.revokedAt,
    settingsUpdatedAt: settings.updatedAt,
    blockers,
    checkedAt: new Date(now).toISOString(),
  };
}

/** GET status, or POST {domains?, revoke?, restore?} from the Atlas page (Access + same-site already checked). */
export async function handleSettings(req: Request, env: BridgeEnv, now = Date.now()): Promise<Response> {
  if (req.method === "GET") return reply(200, await bridgeStatus(env, now));
  if (req.method !== "POST") return reply(405, { message: "GET or POST." });
  if (!env.LIVE) return reply(503, { message: "No D1 binding, so settings can't be saved." });
  let body: { domains?: unknown; revoke?: unknown; restore?: unknown; registerDevice?: unknown; revokeDevice?: unknown; macCategories?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return reply(400, { message: "Body isn't JSON." });
  }
  // Mac device and category changes (owner only: this route sits behind the site's Access app).
  if (typeof body.registerDevice === "string") {
    const d = await registerDevice(env.LIVE, body.registerDevice, now);
    return reply(200, { device: d, note: "Save this key in the Mac's Keychain now. The site keeps only its hash and can't show it again." });
  }
  if (typeof body.revokeDevice === "string") {
    await revokeDevice(env.LIVE, body.revokeDevice, now);
    return reply(200, await bridgeStatus(env, now));
  }
  if (body.macCategories && typeof body.macCategories === "object" && !Array.isArray(body.macCategories)) {
    const entries = Object.entries(body.macCategories as Record<string, unknown>);
    if (entries.some(([k, v]) => !isMacCategory(k) || typeof v !== "boolean")) return reply(400, { message: "Unknown Mac category or a value that isn't true/false." });
    for (const [k, v] of entries) await setCategory(env.LIVE, k, v as boolean, now);
    return reply(200, await bridgeStatus(env, now));
  }
  const cur = await readSettings(env.LIVE);
  const domains = Array.isArray(body.domains) ? [...new Set(body.domains.filter(isDomain))] : cur.domains;
  if (Array.isArray(body.domains) && domains.length !== body.domains.length) return reply(400, { message: "Unknown domain in the list." });
  const revokedAt = body.revoke === true ? new Date(now).toISOString() : body.restore === true ? null : cur.revokedAt;
  await writeSettings(env.LIVE, { domains, revokedAt }, now);
  return reply(200, await bridgeStatus(env, now));
}
