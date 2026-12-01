import { moduleType } from "../modules/catalog";
import type { ModuleTypeId } from "../modules/types";
import type { MissionView } from "../missions/types";
import type { HostHealth } from "../infra/hosts";
import type { SecuritySnapshot } from "../security/types";
import type { Incident, OperationalState, Severity, SourceId } from "./types";

// City-wide coordination (Phase 9). The Command Center reads the workspace's own buildings from the
// module registry (src/modules: catalog projects with a module, plus landmarks that house one), never
// a list of its own, and puts beside each one only what Atlas verified: its agents' states, the
// missions its agents work on and the incidents that belong to its module. Infrastructure rows say
// "Not connected" or "Not read here" instead of looking healthy. Incidents get a lifecycle on this
// device; every remediation is a recommendation until Khaneil approves it as a Task Center task.

// ---------------------------------------------------------------------------------------------
// Buildings

export interface CityBuildingInput {
  id: string;
  name: string;
  moduleType: ModuleTypeId | null;
  enabled: boolean;
  projectId: string | null;
  /** Landmark buildings operated by a project's agents without desks in them. */
  linked?: { projectId: string; agents?: readonly string[] };
}

export type BuildingHealth = "healthy" | "attention" | "critical" | "unknown";

export interface CityBuilding {
  id: string;
  name: string;
  module: string;
  moduleType: ModuleTypeId;
  agents: number;
  working: number;
  failed: number;
  missions: string[];
  incidents: Incident[];
  health: BuildingHealth;
  why: string;
}

/** Which module an incident from each source belongs to. Agent alerts belong to the agent's own building. */
export const INCIDENT_MODULE: Partial<Record<SourceId, ModuleTypeId>> = {
  workflows: "workflow-automation-plant",
  repositories: "development-repository-hub",
  health: "infrastructure-control-tower",
  missions: "atlas-command-center",
  usage: "model-intelligence-lab",
};

function agentsOf(b: CityBuildingInput, state: OperationalState) {
  const project = b.projectId ?? b.linked?.projectId ?? null;
  if (!project) return [];
  const linked = b.linked?.agents;
  return state.agents.lines.filter((a) => a.buildingId === project && (!linked?.length || b.projectId || linked.includes(a.id)));
}

/**
 * The city directory: every enabled building with a module, with its verified activity. A building
 * with no agents and no readable source says "unknown", never "healthy".
 */
export function cityDirectory(buildings: readonly CityBuildingInput[], state: OperationalState, missions: readonly MissionView[]): CityBuilding[] {
  const out: CityBuilding[] = [];
  for (const b of buildings) {
    if (!b.enabled || !b.moduleType) continue;
    const agents = agentsOf(b, state);
    const ids = new Set(agents.map((a) => a.id));
    const working = agents.filter((a) => a.working).length;
    const failed = agents.filter((a) => a.status === "failed").length;
    const open = missions.filter((m) => !["COMPLETED", "CANCELLED", "FAILED"].includes(m.state) && m.tasks.some((t) => ids.has(t.agentId))).map((m) => m.code);
    const incidents = state.incidents.filter((i) => INCIDENT_MODULE[i.source] === b.moduleType || (i.source === "agents" && agents.some((a) => i.title.startsWith(a.name))));
    const known = agents.some((a) => a.status !== "unknown" && a.status !== "off") || incidents.length > 0 || sourceFor(b.moduleType, state) === "live";
    const health: BuildingHealth = incidents.some((i) => i.severity === "critical") ? "critical" : incidents.length || failed ? "attention" : known ? "healthy" : "unknown";
    const why =
      health === "critical" ? incidents.find((i) => i.severity === "critical")!.title
      : health === "attention" ? (incidents[0]?.title ?? `${failed} agent${failed === 1 ? "" : "s"} failing`)
      : health === "healthy" ? `${agents.length ? `${agents.length} agent${agents.length === 1 ? "" : "s"} reporting` : "Its source answers"}, nothing open`
      : "No agent reports and no source read for it";
    out.push({ id: b.id, name: b.name, module: moduleType(b.moduleType)?.name ?? b.moduleType, moduleType: b.moduleType, agents: agents.length, working, failed, missions: open, incidents, health, why });
  }
  const rank: Record<BuildingHealth, number> = { critical: 0, attention: 1, healthy: 2, unknown: 3 };
  return out.sort((a, b) => rank[a.health] - rank[b.health] || b.working - a.working || a.name.localeCompare(b.name));
}

function sourceFor(t: ModuleTypeId, state: OperationalState) {
  const id = (Object.entries(INCIDENT_MODULE) as [SourceId, ModuleTypeId][]).find(([, m]) => m === t)?.[0];
  return id ? state.sources.find((s) => s.id === id)?.freshness : undefined;
}

// ---------------------------------------------------------------------------------------------
// Cross-district missions

export interface MissionRoute {
  id: string;
  code: string;
  title: string;
  state: string;
  dryRun: boolean;
  spentUsd: number;
  budgetUsd: number;
  /** Buildings in the order the plan reaches them, with how many steps each does and how many are done. */
  stops: { building: string; steps: number; done: number }[];
  /** Hand-offs between buildings: a step in one depends on a step in another. */
  handoffs: { from: string; to: string }[];
}

/**
 * How each open mission moves across the city: which buildings take part, in plan order, and where
 * work is handed from one building to another. Buildings come from each agent's assigned building.
 */
export function missionRoutes(missions: readonly MissionView[], state: OperationalState): MissionRoute[] {
  const where = new Map(state.agents.lines.map((a) => [a.id, a.buildingName]));
  return missions
    .filter((m) => !["COMPLETED", "CANCELLED", "FAILED"].includes(m.state))
    .map((m) => {
      const at = (agentId: string) => where.get(agentId) ?? "Not in the catalog";
      const stops: MissionRoute["stops"] = [];
      for (const t of m.tasks) {
        if (t.kind === "approval_gate") continue;
        const b = at(t.agentId);
        const s = stops.find((x) => x.building === b) ?? (stops.push({ building: b, steps: 0, done: 0 }), stops[stops.length - 1]);
        s.steps++;
        if (t.state === "completed" || t.state === "skipped") s.done++;
      }
      const byKey = new Map(m.tasks.map((t) => [t.key, t]));
      const seen = new Set<string>();
      const handoffs: MissionRoute["handoffs"] = [];
      for (const t of m.tasks)
        for (const d of t.dependsOn) {
          const from = byKey.get(d);
          if (!from || from.kind === "approval_gate" || t.kind === "approval_gate") continue;
          const a = at(from.agentId);
          const b = at(t.agentId);
          if (a === b || seen.has(`${a}>${b}`)) continue;
          seen.add(`${a}>${b}`);
          handoffs.push({ from: a, to: b });
        }
      return { id: m.id, code: m.code, title: m.title, state: m.state, dryRun: m.mode === "dry_run", spentUsd: m.spentUsd, budgetUsd: m.budgetUsd, stops, handoffs };
    });
}

// ---------------------------------------------------------------------------------------------
// Infrastructure telemetry coverage

export type CoverageState = "ok" | "warning" | "problem" | "unavailable" | "not-connected";

export interface CoverageRow {
  id: string;
  label: string;
  state: CoverageState;
  line: string;
}

/** One host's deploy state, as the Infrastructure Operations Hub reads it (src/infra/deploys.ts). */
export interface HostReading {
  name: string;
  /** null while the host's deploys haven't been read. */
  health: HostHealth | null;
}

/** Readings the Core panel adds from Atlas's own hooks, beyond the operational state. */
export interface CoverageExtras {
  hosts?: HostReading[];
  security?: { state: "loading" | "ready" | "off" | "error"; message: string | null; value: SecuritySnapshot | null };
}

/** Every telemetry source Atlas uses, with what it actually reads. Unread sources are never green. */
export function infrastructureCoverage(state: OperationalState, extras: CoverageExtras = {}): CoverageRow[] {
  const svc = (id: string) => state.services.find((s) => s.id === id);
  const fromHealth = (id: string, label: string, missing: string): CoverageRow => {
    const s = svc(id);
    if (!s) return { id, label, state: "unavailable", line: missing };
    return { id, label, state: s.state === "healthy" ? "ok" : s.state === "degraded" ? "warning" : s.state === "unavailable" ? "problem" : "unavailable", line: s.detail };
  };
  const src = (id: SourceId) => state.sources.find((s) => s.id === id);
  const healthSrc = src("health");
  const rows: CoverageRow[] = [];
  const healthy = state.services.filter((s) => s.state === "healthy").length;
  rows.push(
    state.services.length
      ? { id: "availability", label: "Service availability", state: state.services.some((s) => s.state === "unavailable") ? "problem" : state.services.some((s) => s.state === "degraded") ? "warning" : "ok", line: `${healthy} of ${state.services.length} checks healthy` }
      : { id: "availability", label: "Service availability", state: "unavailable", line: healthSrc?.detail ?? "The site's health report isn't read here." },
  );
  rows.push(
    state.workflows
      ? { id: "n8n", label: "n8n workflows", state: state.workflows.failures24h ? "warning" : "ok", line: `${state.workflows.published} published, ${state.workflows.failures24h} failed runs in 24 hours` }
      : { id: "n8n", label: "n8n workflows", state: "unavailable", line: src("workflows")?.detail ?? "n8n isn't read here." },
  );
  rows.push(
    state.repositories
      ? { id: "ci", label: "GitHub repositories and CI", state: state.repositories.failing.length ? "warning" : "ok", line: `${state.repositories.passing} of ${state.repositories.checked} checked passing${state.repositories.failing.length ? `; failing: ${state.repositories.failing.slice(0, 3).join(", ")}` : ""}` }
      : { id: "ci", label: "GitHub repositories and CI", state: "unavailable", line: src("repositories")?.detail ?? "GitHub isn't read here." },
  );
  rows.push(fromHealth("database", "Atlas database (health and latency)", "The site's database check isn't read here."));
  rows.push(
    state.usage
      ? { id: "ai-usage", label: "AI API consumption", state: "ok", line: `${state.usage.monthUsd === null ? "No priced usage" : `$${state.usage.monthUsd.toFixed(2)}`} this month, ${state.usage.requestsToday} requests today${state.usage.estimated ? " (some estimated)" : ""}` }
      : { id: "ai-usage", label: "AI API consumption", state: "unavailable", line: src("usage")?.detail ?? "Usage isn't read here." },
  );
  rows.push(fromHealth("access", "Security: sign-in", "The sign-in check isn't read here."));
  rows.push(deploysRow(extras.hosts));
  rows.push(securityRow(extras.security));
  rows.push(businessToolsRow(state));
  rows.push({ id: "resources", label: "Resource usage (CPU, memory, storage)", state: "not-connected", line: "Atlas runs on managed hosts (Cloudflare Pages, n8n Cloud, GitHub), which don't report CPU or memory. Cloudflare's request and error counts need Account Analytics: Read on the site's Cloudflare token." });
  rows.push({ id: "backups", label: "Backup status (Atlas database on Supabase)", state: "warning", line: BACKUP_LINE });
  return rows;
}

/**
 * The Atlas Postgres database is on Supabase (project "atlas", org Benjaire). Checked 2026-11-30: the
 * org is on the Free plan, and Supabase only backs up Pro, Team and Enterprise projects
 * (https://supabase.com/docs/guides/platform/backups). Update this when the plan or a backup job changes.
 */
export const BACKUP_LINE = "Supabase Free plan (checked 2026-11-30): no automatic backups. Pro adds daily backups kept 7 days; on Free, a scheduled supabase db dump to off-site storage is the alternative.";

function deploysRow(hosts: HostReading[] | undefined): CoverageRow {
  const base = { id: "deploys", label: "Deployments (Cloudflare Pages, GitHub Releases, websites)" };
  const read = (hosts ?? []).filter((h) => h.health !== null);
  if (!read.length) return { ...base, state: "unavailable", line: hosts?.length ? "Reading each host's deploys." : "Deploys aren't read here." };
  const failing = read.filter((h) => h.health === "failing").map((h) => h.name);
  const unseen = read.filter((h) => h.health === "unknown").length;
  const live = read.filter((h) => h.health === "live").length;
  const line = `${live} of ${hosts!.length} hosts serving a successful deploy${failing.length ? `; last deploy failed: ${failing.join(", ")}` : ""}${unseen ? `; ${unseen} with no deploy seen` : ""}`;
  return { ...base, state: failing.length ? "problem" : unseen || read.length < hosts!.length ? "warning" : "ok", line };
}

function securityRow(s: CoverageExtras["security"]): CoverageRow {
  const base = { id: "security-events", label: "Security alerts (GitHub)" };
  if (!s || s.state === "loading") return { ...base, state: "unavailable", line: "Reading GitHub security alerts." };
  const v = s.value;
  if (!v) return { ...base, state: "unavailable", line: s.message ?? "Security alerts aren't read here." };
  if (v.state === "not-configured") return { ...base, state: "not-connected", line: v.need };
  let critical = 0, high = 0, secrets = 0, open = 0, unread = 0;
  for (const r of v.repos)
    for (const [kind, f] of Object.entries(r.feeds)) {
      if (f.state !== "ok") {
        if (f.state !== "off") unread++;
        continue;
      }
      open += f.open;
      critical += f.severity.critical ?? 0;
      high += f.severity.high ?? 0;
      if (kind === "secret-scanning") secrets += f.open;
    }
  const parts = [`${open} open across ${v.repos.length} repositories`, critical ? `${critical} critical` : null, high ? `${high} high` : null, secrets ? `${secrets} exposed secret${secrets === 1 ? "" : "s"}` : null, unread ? `${unread} feed${unread === 1 ? "" : "s"} not readable` : null].filter(Boolean);
  return { ...base, state: critical || secrets ? "problem" : high || unread ? "warning" : "ok", line: parts.join(" · ") };
}

function businessToolsRow(state: OperationalState): CoverageRow {
  const base = { id: "business-tools", label: "Business tools (through n8n)" };
  const tools = state.workflows?.tools;
  if (!state.workflows) return { ...base, state: "unavailable", line: "n8n isn't read here, so the tools its workflows use aren't either." };
  if (!tools) return { ...base, state: "unavailable", line: "The site hasn't reported which tools the workflows use yet." };
  if (!tools.length) return { ...base, state: "ok", line: "No published workflow connects to an outside business tool." };
  const failing = tools.filter((t) => t.failures24h);
  const line = tools.map((t) => `${t.name} (${t.workflows} workflow${t.workflows === 1 ? "" : "s"}${t.failures24h ? `, ${t.failures24h} failed in 24 h` : ""})`).join(", ");
  return { ...base, state: failing.length ? "warning" : "ok", line };
}

// ---------------------------------------------------------------------------------------------
// Incident lifecycle

export const STAGES = ["detected", "classified", "assigned", "investigating", "remediation", "approved", "resolved", "reviewed"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = {
  detected: "Detected",
  classified: "Classified",
  assigned: "Assigned",
  investigating: "Investigating",
  remediation: "Fix recommended",
  approved: "Fix approved",
  resolved: "Resolved",
  reviewed: "Reviewed",
};

export interface IncidentRecord {
  id: string;
  title: string;
  detail: string;
  source: SourceId;
  severity: Severity;
  /** What kind of problem, from its source. */
  classification: string;
  detectedAt: string;
  assignee: { kind: "owner" | "agent"; id: string; name: string } | null;
  /** Read-only diagnostics Atlas gathered. */
  diagnostics: string[];
  remediation: string;
  approval: { at: string; taskId: string | null } | null;
  resolvedAt: string | null;
  resolvedBy: "checks" | "owner" | null;
  review: { at: string; note: string } | null;
}

const CLASSIFICATION: Record<SourceId, string> = {
  agents: "Agent failure or silence",
  tasks: "Task Center",
  missions: "Mission execution",
  workflows: "Workflow failure",
  repositories: "CI/CD failure",
  health: "Service availability",
  approvals: "Approval backlog",
  usage: "AI API consumption",
  outputs: "Output storage",
};

const REMEDIATION: Record<SourceId, string> = {
  agents: "Open the agent's latest run, read its error, and fix the step or its credentials where it runs. Re-run it by hand once fixed.",
  tasks: "Open the task in the Task Center and retry or reassign it.",
  missions: "Open the mission in the Task Center. Read the blocked step's reason; approve, edit or cancel it. Use the emergency stop if it is spending.",
  workflows: "Open the failed executions in n8n, read the error on the failing node, fix it, and run the workflow once by hand.",
  repositories: "Open the failing check on GitHub. Fix the cause in a pull request, or re-run failed jobs if it was a flake.",
  health: "Open the Health Check tab for the failing service, follow its detail, and check the service's own status page.",
  approvals: "Review the waiting approvals in the Task Center.",
  usage: "Check API usage against the spend caps in the Financial Operations Tower.",
  outputs: "Check the Output Library's storage state and retry the upload.",
};

/** Read-only checks from what the Core already holds about the incident's source. */
function diagnose(i: Incident, state: OperationalState): string[] {
  const out = [i.detail].filter(Boolean);
  const src = state.sources.find((s) => s.id === i.source);
  if (src) out.push(`${src.label}: ${src.freshness}${src.asOf ? ` as of ${src.asOf}` : ""}. ${src.detail}`);
  if (i.source === "workflows" && state.workflows) out.push(...state.workflows.recent.filter((r) => r.status === "error" || r.status === "crashed").slice(0, 3).map((r) => `Failed run ${r.runId} of ${r.workflowName}`));
  if (i.source === "repositories" && state.repositories) out.push(`Failing: ${state.repositories.failing.join(", ")}`);
  return out.slice(0, 5);
}

/**
 * Brings the lifecycle up to date with the Core's current incidents: new ones are detected and
 * classified with read-only diagnostics; open ones Atlas no longer sees are resolved by the checks.
 * Nothing here acts on a system.
 */
export function reconcile(records: readonly IncidentRecord[], state: OperationalState, at: string): IncidentRecord[] {
  const live = new Set(state.incidents.map((i) => i.id));
  const known = new Set(records.map((r) => r.id));
  const next = records.map((r) => (!r.resolvedAt && !live.has(r.id) ? { ...r, resolvedAt: at, resolvedBy: "checks" as const } : r));
  for (const i of state.incidents) {
    if (known.has(i.id)) continue;
    next.push({ id: i.id, title: i.title, detail: i.detail, source: i.source, severity: i.severity, classification: CLASSIFICATION[i.source], detectedAt: i.at ?? at, assignee: null, diagnostics: diagnose(i, state), remediation: REMEDIATION[i.source], approval: null, resolvedAt: null, resolvedBy: null, review: null });
  }
  // Keep every open incident and the 60 most recent closed ones.
  const open = next.filter((r) => !r.resolvedAt);
  const closed = next.filter((r) => r.resolvedAt).sort((a, b) => b.resolvedAt!.localeCompare(a.resolvedAt!)).slice(0, 60);
  return [...open, ...closed];
}

export function stageOf(r: IncidentRecord): Stage {
  if (r.review) return "reviewed";
  if (r.resolvedAt) return "resolved";
  if (r.approval) return "approved";
  if (r.assignee) return r.diagnostics.length ? "remediation" : "investigating";
  return "classified";
}

/** Who should look first: the building's agent that owns the module's work, else Khaneil. */
export function suggestAssignee(r: IncidentRecord, directory: readonly CityBuilding[], state: OperationalState): IncidentRecord["assignee"] {
  if (r.source === "agents") return { kind: "owner", id: "khaneil", name: "Khaneil" };
  const b = directory.find((x) => x.moduleType === INCIDENT_MODULE[r.source]);
  const agent = b ? state.agents.lines.find((a) => a.buildingName === b.name && a.available) : undefined;
  return agent ? { kind: "agent", id: agent.id, name: agent.name } : { kind: "owner", id: "khaneil", name: "Khaneil" };
}

export function assign(records: readonly IncidentRecord[], id: string, who: NonNullable<IncidentRecord["assignee"]>): IncidentRecord[] {
  return records.map((r) => (r.id === id && !r.resolvedAt ? { ...r, assignee: who } : r));
}

export function approve(records: readonly IncidentRecord[], id: string, taskId: string | null, at: string): IncidentRecord[] {
  return records.map((r) => (r.id === id && !r.resolvedAt && r.assignee ? { ...r, approval: { at, taskId } } : r));
}

export function resolveByOwner(records: readonly IncidentRecord[], id: string, at: string): IncidentRecord[] {
  return records.map((r) => (r.id === id && !r.resolvedAt ? { ...r, resolvedAt: at, resolvedBy: "owner" as const } : r));
}

export function review(records: readonly IncidentRecord[], id: string, note: string, at: string): { ok: true; records: IncidentRecord[] } | { ok: false; error: string } {
  const r = records.find((x) => x.id === id);
  if (!r?.resolvedAt) return { ok: false, error: "Review an incident after it is resolved." };
  if (!note.trim()) return { ok: false, error: "Write what happened and what to change." };
  return { ok: true, records: records.map((x) => (x.id === id ? { ...x, review: { at, note: note.trim().slice(0, 1200) } } : x)) };
}

const KEY = "atlas:core-incidents";

export function loadIncidents(): IncidentRecord[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((r) => r && typeof r.id === "string" && typeof r.title === "string") : [];
  } catch {
    return [];
  }
}

export function saveIncidents(records: readonly IncidentRecord[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(records));
  } catch {
    /* storage full or blocked: the lifecycle still works for this session */
  }
}
