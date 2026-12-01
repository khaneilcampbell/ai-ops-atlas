import type { Agent } from "../catalog/types";
import type { Watch } from "../alerts/alerts";
import type { Proposal } from "../approvals/proposals";
import type { CiSummary } from "../lib/derive";
import type { OutputSummary } from "../library/model";
import { pendingApprovals, summariseMissions, type MissionsState } from "../missions/client";
import type { N8nState } from "../n8n/runs";
import { HEALTH_THRESHOLDS, type HealthLoad, type HealthState } from "../observability/health";
import type { MemoryRecord } from "../intelligence/types";
import type { IdentityStatus } from "../registry/agentStatus";
import type { StoredTask } from "../tasks/types";
import type { UsageRecord } from "../usage/model";
import type { AgentLine, ApprovalLine, Freshness, Incident, OperationalState, OutputLine, RunLine, SourceStatus, TaskLine, ToolLine, UsageSummary } from "./types";

// Builds the Intelligence Core's operational state from what the owning systems already loaded.
// Pure: the same input always gives the same state, so it is tested without a browser or network.

export type OutputsLoad =
  | { kind: "loading" }
  | { kind: "unavailable"; message: string }
  | { kind: "error"; message: string }
  | { kind: "ok"; outputs: OutputSummary[]; at: string };

export type UsageLoad = { kind: "loading" } | { kind: "unavailable"; message: string } | { kind: "ok"; records: UsageRecord[]; at: string | null; error?: string | null };

export interface CoreInput {
  now: number;
  agents: readonly Pick<Agent, "id" | "name" | "projectId" | "status">[];
  buildingName: (projectId: string) => string;
  statuses: ReadonlyMap<string, { status: IdentityStatus; from: string | null }>;
  /** The live agent feed's state (src/live/feed.ts). */
  feed: { state: "off" | "connecting" | "live" | "error"; checkedAt: string | null; message: string | null };
  /** The Task Center on this device; null before it loads. */
  tasks: readonly StoredTask[] | null;
  missions: MissionsState;
  n8n: N8nState;
  repositories: { summary: CiSummary; loaded: number; lastFetched: string | null; failingSync: number };
  health: HealthLoad;
  proposals: readonly Proposal[];
  /** Open alerts (failing or silent agents) after Khaneil's dismissals. */
  alerts: readonly Watch[];
  usage: UsageLoad;
  outputs: OutputsLoad;
  /** Device knowledge records (the agent-intelligence store). Left out, knowledge changes aren't tracked. */
  knowledge?: readonly MemoryRecord[];
}

const DAY = 86_400_000;
/** n8n is polled every 2 minutes; twice that without an answer is stale. */
export const N8N_STALE_MS = 4 * 60_000;
/** The live feed answers every 5 seconds while visible; a minute of silence is stale. */
export const FEED_STALE_MS = 60_000;
/** Site health is read on open; older than 15 minutes is stale. */
export const HEALTH_STALE_MS = 15 * 60_000;

const age = (now: number, at: string | null | undefined) => (at ? now - Date.parse(at) : Infinity);
const within = (now: number, at: string | null | undefined, ms: number) => age(now, at) <= ms;

const WORKING: ReadonlySet<IdentityStatus> = new Set(["working"]);
const NOT_AVAILABLE: ReadonlySet<IdentityStatus> = new Set(["working", "failed", "off", "stale", "unknown", "cancelled"]);

function agentsSection(input: CoreInput): { section: OperationalState["agents"]; source: SourceStatus } {
  const running = new Map<string, StoredTask>();
  for (const t of input.tasks ?? []) if (t.status === "running" && t.agentId && !running.has(t.agentId)) running.set(t.agentId, t);
  const lines: AgentLine[] = input.agents
    .filter((a) => a.status !== "retired")
    .map((a) => {
      const status = input.statuses.get(a.id)?.status ?? "unknown";
      const task = running.get(a.id);
      const working = WORKING.has(status) || !!task;
      return {
        id: a.id,
        name: a.name,
        buildingId: a.projectId,
        buildingName: input.buildingName(a.projectId),
        status: task && status !== "working" ? "working" : status,
        working,
        available: !working && !NOT_AVAILABLE.has(status),
        assignment: task?.title ?? null,
      };
    })
    .sort((a, b) => Number(b.working) - Number(a.working) || a.name.localeCompare(b.name));
  const f = input.feed;
  const freshness: Freshness = f.state === "live" ? (within(input.now, f.checkedAt, FEED_STALE_MS) ? "live" : "stale") : f.state === "connecting" ? "loading" : "cached";
  const detail =
    f.state === "live"
      ? "Catalog, live agent feed, n8n runs and GitHub, combined by the agent registry."
      : f.state === "off"
        ? "Catalog and the last runs this device saw. The live agent feed is off here."
        : f.state === "error"
          ? `Catalog and saved runs. The live agent feed failed: ${f.message ?? "no answer"}.`
          : "Connecting to the live agent feed.";
  return {
    section: {
      total: lines.length,
      working: lines.filter((l) => l.working).length,
      available: lines.filter((l) => l.available).length,
      unknown: lines.filter((l) => l.status === "unknown").length,
      lines,
    },
    source: { id: "agents", label: "Agents", freshness, asOf: f.checkedAt, detail },
  };
}

const ACTIVE_TASK = new Set(["running", "queued", "blocked", "awaiting_approval"]);

function tasksSection(input: CoreInput): { section: OperationalState["tasks"]; source: SourceStatus } {
  if (!input.tasks) return { section: null, source: { id: "tasks", label: "Task Center", freshness: "loading", asOf: null, detail: "Reading the Task Center." } };
  const ts = input.tasks;
  const count = (s: string) => ts.filter((t) => t.status === s).length;
  const recent = (s: string) => ts.filter((t) => t.status === s && within(input.now, t.completedAt ?? t.updatedAt, DAY)).length;
  const active: TaskLine[] = ts
    .filter((t) => ACTIVE_TASK.has(t.status))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 8)
    .map((t) => ({ id: t.id, title: t.title, status: t.status, agentId: t.agentId ?? null, agentName: t.agentName ?? null, updatedAt: t.updatedAt }));
  const newest = ts.reduce<string | null>((m, t) => (!m || t.updatedAt > m ? t.updatedAt : m), null);
  return {
    section: { running: count("running"), queued: count("queued"), blocked: count("blocked"), awaitingApproval: count("awaiting_approval"), completed24h: recent("completed"), failed24h: recent("failed"), active },
    // The Task Center is kept in this device's storage: current here, not shared between devices.
    source: { id: "tasks", label: "Task Center", freshness: "cached", asOf: newest, detail: "This device's Task Center (kept on this device)." },
  };
}

function missionsSection(input: CoreInput): { section: OperationalState["missions"]; source: SourceStatus } {
  const m = input.missions;
  if (m.state !== "ready") {
    const freshness: Freshness = m.state === "loading" ? "loading" : "unavailable";
    return { section: null, source: { id: "missions", label: "Missions", freshness, asOf: null, detail: m.state === "loading" ? "Reading the missions engine." : m.message } };
  }
  const s = summariseMissions(m.value);
  return {
    section: {
      open: s.open.length,
      running: s.running,
      waiting: s.waiting,
      blocked: s.blocked,
      spentUsd: s.spentUsd,
      live: m.value.live,
      emergencyStop: m.value.emergencyStop,
      active: s.open.slice(0, 6).map((v) => ({ id: v.id, code: v.code, title: v.title, state: v.state, done: v.progress.done, total: v.progress.total, spentUsd: v.spentUsd, budgetUsd: v.budgetUsd, dryRun: v.mode !== "live" })),
    },
    source: { id: "missions", label: "Missions", freshness: "live", asOf: new Date(input.now).toISOString(), detail: s.line },
  };
}

/** Each business service the published workflows use, with their failures and newest run. */
export function toolLines(published: { tools?: string[]; failures24h: number; runs: { startedAt: string | null }[] }[]): ToolLine[] {
  const by = new Map<string, ToolLine>();
  for (const w of published) {
    const newest = w.runs.map((r) => r.startedAt).filter((t): t is string => !!t).sort().pop() ?? null;
    for (const name of w.tools ?? []) {
      const t = by.get(name) ?? { name, workflows: 0, failures24h: 0, lastRunAt: null };
      t.workflows += 1;
      t.failures24h += w.failures24h;
      if (newest && (!t.lastRunAt || newest > t.lastRunAt)) t.lastRunAt = newest;
      by.set(name, t);
    }
  }
  return [...by.values()].sort((a, b) => b.failures24h - a.failures24h || a.name.localeCompare(b.name));
}

function workflowsSection(input: CoreInput): { section: OperationalState["workflows"]; source: SourceStatus } {
  const n = input.n8n;
  if (n.state === "loading") return { section: null, source: { id: "workflows", label: "n8n workflows", freshness: "loading", asOf: null, detail: "Reading n8n." } };
  const v = n.value;
  if (!v || v.state !== "ok") {
    const detail = n.state === "error" ? `n8n couldn't be read: ${n.message ?? "no answer"}.` : v?.state === "not-configured" ? `n8n isn't set up on the site (${v.need}).` : (n.message ?? "n8n is read by the hosted site and the Mac app.");
    return { section: null, source: { id: "workflows", label: "n8n workflows", freshness: "unavailable", asOf: null, detail } };
  }
  const recent: RunLine[] = v.workflows
    .flatMap((w) => w.runs.map((r) => ({ workflowId: w.id, workflowName: w.name, runId: r.id, status: r.status, startedAt: r.startedAt, stoppedAt: r.stoppedAt })))
    .sort((a, b) => (b.startedAt ?? "").localeCompare(a.startedAt ?? ""))
    .slice(0, 8);
  const published = v.workflows.filter((w) => w.active);
  const freshness: Freshness = n.state === "error" || !within(input.now, v.fetchedAt, N8N_STALE_MS) ? "stale" : "live";
  return {
    section: {
      published: published.length,
      running: v.workflows.reduce((s, w) => s + w.runs.filter((r) => r.status === "running").length, 0),
      failures24h: published.reduce((s, w) => s + w.failures24h, 0),
      recent,
      tools: toolLines(published),
    },
    source: { id: "workflows", label: "n8n workflows", freshness, asOf: v.fetchedAt, detail: n.state === "error" ? `Showing the last answer; the latest read failed: ${n.message}.` : `Read-only from ${v.instance}.` },
  };
}

function repositoriesSection(input: CoreInput): { section: OperationalState["repositories"]; source: SourceStatus } {
  const r = input.repositories;
  if (!r.loaded) return { section: null, source: { id: "repositories", label: "Repositories and CI", freshness: r.lastFetched ? "stale" : "loading", asOf: r.lastFetched, detail: "Reading GitHub." } };
  const freshness: Freshness = r.failingSync > 0 ? "stale" : "live";
  return {
    section: { total: r.summary.total, checked: r.summary.checked, passing: r.summary.passing, failing: r.summary.failing },
    source: { id: "repositories", label: "Repositories and CI", freshness, asOf: r.lastFetched, detail: r.failingSync ? `${r.failingSync} repositories failed their last sync and show saved data.` : "GitHub default-branch CI." },
  };
}

function healthSection(input: CoreInput): { services: OperationalState["services"]; health: HealthState; source: SourceStatus } {
  const h = input.health;
  if (h.kind !== "ok") {
    const freshness: Freshness = h.kind === "loading" || h.kind === "idle" ? "loading" : "unavailable";
    return { services: [], health: "unknown", source: { id: "health", label: "Connected services", freshness, asOf: null, detail: h.kind === "not-configured" || h.kind === "error" ? h.message : "Reading the site's health report." } };
  }
  const r = h.report;
  return {
    services: r.checks.map((c) => ({ id: c.id, label: c.label, state: c.state, detail: c.detail })),
    health: r.overall,
    source: { id: "health", label: "Connected services", freshness: within(input.now, r.checkedAt, HEALTH_STALE_MS) ? "live" : "stale", asOf: r.checkedAt, detail: "The site's health report (database, n8n, GitHub, storage, production agents)." },
  };
}

function approvalsSection(input: CoreInput): { approvals: ApprovalLine[]; source: SourceStatus } {
  const out: ApprovalLine[] = [];
  for (const t of input.tasks ?? []) if (t.status === "awaiting_approval") out.push({ id: `task:${t.id}`, source: "task", label: t.title, at: t.updatedAt });
  if (input.missions.state === "ready")
    for (const m of input.missions.value.missions) for (const p of pendingApprovals(m)) out.push({ id: `mission:${p.approvalId}`, source: "mission", label: `${m.code} · ${p.label}`, at: m.updatedAt });
  for (const p of input.proposals) out.push({ id: `action:${p.id}`, source: "action", label: p.title, at: p.at });
  const seen = new Set<string>();
  const approvals = out.filter((a) => (seen.has(a.id) ? false : (seen.add(a.id), true))).sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
  const missing = [input.tasks ? null : "Task Center", input.missions.state === "ready" ? null : "missions"].filter(Boolean);
  return {
    approvals,
    source: {
      id: "approvals",
      label: "Approvals",
      freshness: missing.length === 2 ? "unavailable" : missing.length ? "stale" : "live",
      asOf: new Date(input.now).toISOString(),
      detail: missing.length ? `Task Center, missions and proposed actions; ${missing.join(" and ")} can't be read here, so some may be missing.` : "Task Center, missions and proposed actions.",
    },
  };
}

function incidentsOf(input: CoreInput, workflows: OperationalState["workflows"], repos: OperationalState["repositories"], missions: OperationalState["missions"]): Incident[] {
  const out: Incident[] = [];
  const h = input.health.kind === "ok" ? input.health.report : null;
  if (h)
    for (const c of h.checks) {
      if (c.state === "unavailable") out.push({ id: `health:${c.id}:unavailable`, severity: c.critical ? "critical" : "major", title: `${c.label} unavailable`, detail: c.detail, source: "health", at: c.checkedAt });
      else if (c.state === "degraded") out.push({ id: `health:${c.id}:degraded`, severity: "minor", title: `${c.label} degraded`, detail: c.detail, source: "health", at: c.checkedAt });
    }
  for (const w of input.alerts)
    out.push({ id: `alert:${w.key ?? w.agent.id}`, severity: w.state === "failing" ? "major" : "minor", title: `${w.agent.name} ${w.state === "failing" ? "failing" : "silent"}`, detail: w.detail, source: "agents", at: w.since });
  if (workflows && workflows.failures24h >= HEALTH_THRESHOLDS.n8nFailuresDegraded && input.n8n.value?.state === "ok") {
    const failing = input.n8n.value.workflows.filter((w) => w.active && w.failures24h > 0);
    out.push({ id: `workflows:failures:${failing.map((w) => `${w.id}:${w.runs.find((r) => r.status === "error" || r.status === "crashed")?.id ?? ""}`).join(",")}`, severity: "major", title: `${workflows.failures24h} failed n8n runs in 24 hours`, detail: failing.map((w) => w.name).join(", "), source: "workflows", at: input.n8n.value.fetchedAt });
  }
  if (repos && repos.failing.length) out.push({ id: `ci:${repos.failing.join(",")}`, severity: "minor", title: `CI failing on ${repos.failing.length} ${repos.failing.length === 1 ? "repository" : "repositories"}`, detail: repos.failing.join(", "), source: "repositories", at: input.repositories.lastFetched });
  if (missions?.emergencyStop) out.push({ id: `missions:stop:${missions.emergencyStop}`, severity: "major", title: "Emergency stop is on", detail: missions.emergencyStop, source: "missions", at: null });
  if (input.missions.state === "ready")
    for (const m of input.missions.value.missions) if (m.state === "BLOCKED") out.push({ id: `mission:${m.id}:blocked`, severity: "major", title: `${m.code} blocked`, detail: m.stateReason ?? m.title, source: "missions", at: m.updatedAt });
  const rank = { critical: 0, major: 1, minor: 2 } as const;
  return out.sort((a, b) => rank[a.severity] - rank[b.severity] || (b.at ?? "").localeCompare(a.at ?? ""));
}

function usageSection(input: CoreInput): { usage: UsageSummary | null; source: SourceStatus } {
  const u = input.usage;
  if (u.kind !== "ok") return { usage: null, source: { id: "usage", label: "AI API usage", freshness: u.kind === "loading" ? "loading" : "unavailable", asOf: null, detail: u.kind === "loading" ? "Reading usage." : u.message } };
  const now = new Date(input.now);
  const day = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const month = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  let today: number | null = null;
  let monthUsd: number | null = null;
  let requestsToday = 0;
  let unpriced = 0;
  let estimated = false;
  for (const r of u.records) {
    const t = Date.parse(r.at);
    if (!(t >= month) || t > input.now) continue;
    if (r.costUsd === null) unpriced++;
    else {
      monthUsd = (monthUsd ?? 0) + r.costUsd;
      if (r.costKind === "estimated") estimated = true;
    }
    if (t >= day) {
      requestsToday += r.requests;
      if (r.costUsd !== null) today = (today ?? 0) + r.costUsd;
    }
  }
  const round = (v: number | null) => (v === null ? null : Math.round(v * 100) / 100);
  return {
    usage: { todayUsd: round(today), monthUsd: round(monthUsd), requestsToday, unpricedThisMonth: unpriced, estimated },
    source: { id: "usage", label: "AI API usage", freshness: u.error ? "stale" : "cached", asOf: u.at, detail: u.error ? `Some usage couldn't be read: ${u.error}` : "Usage Atlas logged: this Mac's runs, agents that report their own calls, and imports." },
  };
}

function outputsSection(input: CoreInput): { outputs: OutputLine[] | null; source: SourceStatus } {
  const o = input.outputs;
  if (o.kind !== "ok") return { outputs: null, source: { id: "outputs", label: "Output Library", freshness: o.kind === "loading" ? "loading" : "unavailable", asOf: null, detail: o.kind === "loading" ? "Reading the Output Library." : o.message } };
  const outputs = o.outputs.slice(0, 6).map((s) => ({ id: s.id, title: s.latest.title, agent: s.latest.agent, version: s.latest.version, at: s.updatedAt, storage: s.latest.storage, approval: s.latest.approval, sample: s.latest.sample }));
  return { outputs, source: { id: "outputs", label: "Output Library", freshness: "live", asOf: o.at, detail: outputs.some((x) => x.sample) ? "Includes development examples from the local preview server." : "Newest deliverables in the Output Library." } };
}

function organizationLine(health: HealthState, incidents: Incident[], approvals: number, sources: SourceStatus[]): string {
  const unavailable = sources.filter((s) => s.freshness === "unavailable").length;
  const parts = [
    health === "unknown" ? "Site health not verified" : `Site ${health}`,
    incidents.length ? `${incidents.length} open ${incidents.length === 1 ? "incident" : "incidents"}` : "no open incidents",
    approvals ? `${approvals} waiting for Khaneil` : null,
    unavailable ? `${unavailable} ${unavailable === 1 ? "source" : "sources"} unavailable here` : null,
  ];
  return parts.filter(Boolean).join(" · ");
}

export function buildOperationalState(input: CoreInput): OperationalState {
  const agents = agentsSection(input);
  const tasks = tasksSection(input);
  const missions = missionsSection(input);
  const workflows = workflowsSection(input);
  const repos = repositoriesSection(input);
  const health = healthSection(input);
  const approvals = approvalsSection(input);
  const usage = usageSection(input);
  const outputs = outputsSection(input);
  const sources = [agents.source, tasks.source, missions.source, workflows.source, repos.source, health.source, approvals.source, usage.source, outputs.source];
  const incidents = incidentsOf(input, workflows.section, repos.section, missions.section);
  return {
    at: new Date(input.now).toISOString(),
    sources,
    organization: { health: health.health, line: organizationLine(health.health, incidents, approvals.approvals.length, sources) },
    agents: agents.section,
    tasks: tasks.section,
    missions: missions.section,
    workflows: workflows.section,
    repositories: repos.section,
    services: health.services,
    approvals: approvals.approvals,
    incidents,
    usage: usage.usage,
    outputs: outputs.outputs,
  };
}
