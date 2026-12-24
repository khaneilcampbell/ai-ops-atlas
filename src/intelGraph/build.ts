import { BENJAIRE_OBJECTIVES, type StrategicObjective } from "../business/objectives";
import { isAiAgent, servicesOf } from "../catalog/roles";
import type { Agent, Catalog } from "../catalog/types";
import type { DataHealthState, MemoryByAgentState } from "../data/client";
import { HOSTS, type HostStatus } from "../infra/hosts";
import { AGENT_GRANTS, CAPABILITIES, MEMORY_GRANTS, type Capability } from "../intelligence/capabilities";
import type { MissionsState } from "../missions/client";
import { reportsTo } from "../catalog/essentialRoles";
import { DEPARTMENTS } from "../missions/departments";
import type { MissionMode, MissionState, MissionTaskState } from "../missions/types";
import { n8nWorkflowIds } from "../n8n/links";
import type { N8nState } from "../n8n/runs";
import { FAILED, type N8nWorkflowRuns } from "../n8n/types";
import { identityFor } from "../registry/identity";
import type { Operational } from "../registry/types";
import type {
  Domain,
  EdgeKind,
  GraphEdge,
  GraphNode,
  IntelGraph,
  NodeKind,
  Provenance,
  SourceStatus,
  Truth,
} from "./types";

// Builds the Intelligence Explorer graph from what Atlas already has. Pure: the same inputs give the
// same graph, and nothing here fetches, stores or starts anything. Live inputs are optional; when one
// is missing the graph says so in `sources` and the facts it would prove stay "configured" or
// "unknown", never "verified".
//
// Privacy: Compass goals appear by code only (their wording lives in atlas.goals, never in this
// public repository), memory appears as stores and counts (never contents), and links carry no query
// strings or tokens.

/** Live evidence for one agent, worked out by the caller from registry/telemetry.ts. */
export interface AgentEvidence {
  state: Operational;
  /** Latest recorded run that the state rests on. */
  at: string | null;
}

/** Memory records Atlas read for one agent (counts and times only). */
export interface AgentMemoryEvidence {
  records: number;
  lastAt: string | null;
}

/** One read-only check of an outside service: ok true means it answered as expected. */
export interface IntegrationEvidence {
  ok: boolean;
  at: string | null;
  /** Which check answered, such as "/api/business sales read". */
  via: string;
}

export interface GraphInputs {
  catalog: Catalog;
  /** Live n8n workflows and recent runs (src/n8n/runs.ts). */
  n8n?: N8nState;
  /** Evidence-based status per catalog agent id (registry/telemetry.ts operationalState). */
  operational?: ReadonlyMap<string, AgentEvidence>;
  /** Database health (GET /api/data/health, owner only). */
  dataHealth?: DataHealthState;
  /** Memory records per agent id (memory center, owner only). Derived from `memory` when left out. */
  memoryByAgent?: ReadonlyMap<string, AgentMemoryEvidence>;
  /** Live memory counts per agent (GET /api/data/memory/by-agent, owner only), with its read state. */
  memory?: MemoryByAgentState;
  /** Production deploy status per hosts.ts id (src/infra/hosts.ts hostStatus). */
  hosts?: ReadonlyMap<string, HostStatus>;
  /** Read-only checks of outside services by integration key (stripe, cloudflare, splunk, canva…). */
  integrations?: ReadonlyMap<string, IntegrationEvidence>;
  /** Missions and their tasks (GET /api/missions/overview), the same read as Mission Control. */
  missions?: MissionsState;
  /** Benjaire objectives; defaults to the list in src/business/objectives.ts. */
  objectives?: readonly StrategicObjective[];
  now?: Date;
}

const ATLAS = "control-plane:atlas";
const AGENT_MEMORY = "memory-store:agent-memory";
const DEVICE_MEMORY = "memory-store:device-intelligence";
const LIBRARY = "memory-store:intelligence-library";
const RUN_HISTORY = "memory-store:run-history";
const SUPABASE = "database:supabase-atlas";
const D1 = "database:d1-atlas-live";
const R2 = "database:r2-atlas-outputs";
const HYPERDRIVE = "infrastructure:hyperdrive";
const N8N_CLOUD = "infrastructure:n8n-cloud";
const CATALOG_SOURCE = "knowledge-source:catalog-manifests";
const GITHUB_SOURCE = "knowledge-source:github-activity";
const N8N_SOURCE = "knowledge-source:n8n-executions";

const code = (ref: string, source: Provenance["source"] = "architecture"): Provenance => ({ source, ref, observedAt: null });

/** Strips anything after `?` or `#`, so no token or signed parameter reaches the graph. */
export const safeUrl = (url: string) => url.split(/[?#]/)[0];

export const nodeId = (kind: NodeKind, key: string) => `${kind}:${key}`;
const edgeId = (from: string, kind: EdgeKind, to: string) => `${from}|${kind}|${to}`;

/** The architecture domain an objective code belongs to. Compass codes are LS-, LSD-, LSV-. */
export function objectiveDomain(goal: string): Domain {
  if (/^BJR-/.test(goal)) return "business";
  if (/^LS[DV]?-/.test(goal)) return "compass";
  return "mission-control";
}

const OPERATIONAL_TRUTH: Record<Operational, Truth> = { verified: "verified", failing: "failed", configured: "configured", planned: "proposed", unknown: "unknown" };

/** The truth of one n8n workflow from its live record. */
export function workflowTruth(w: Pick<N8nWorkflowRuns, "active" | "runs" | "savesSuccess">): { truth: Truth; reason: string; at: string | null } {
  const latest = w.runs[0];
  const at = latest?.stoppedAt ?? latest?.startedAt ?? null;
  if (latest && (latest.status === "running" || latest.status === "new")) return { truth: "executing", reason: "n8n reports a run in progress", at };
  if (latest && latest.status === "waiting") return { truth: "awaiting-approval", reason: "n8n run is waiting (a person or a timer)", at };
  if (latest && FAILED.has(latest.status)) return { truth: "failed", reason: `latest n8n run ended "${latest.status}"`, at };
  if (latest && latest.status === "success") return { truth: "verified", reason: "latest n8n run succeeded", at };
  if (!w.active) return { truth: "configured", reason: "draft in n8n (not published)", at: null };
  if (w.savesSuccess === false) return { truth: "configured", reason: "published; n8n doesn't save successful runs, so only failures would show", at: null };
  return { truth: "configured", reason: "published in n8n; no recent run recorded", at: null };
}

/** A skill only Khaneil starts: Touch ID in the Mac app, or never from Atlas at all. Never granted to agents. */
export const khaneilOnlySkill = (c: Pick<Capability, "adapter" | "neverFromAtlas">) => !!c.neverFromAtlas || c.adapter === "github-touchid";

/** Services with no read-only check anywhere in Atlas yet, and why. */
const NO_CHECK: Record<string, string> = {
  splunk: "no read-only check exists: the Splunk lab runs locally, outside Atlas",
  canva: "no read-only check exists: Canva is used only inside n8n workflows",
};

/** Evidence for an integration: an explicit check, else Cloudflare from Atlas web's Pages deploy. */
function integrationEvidence(input: GraphInputs, key: string): IntegrationEvidence | null {
  const direct = input.integrations?.get(key);
  if (direct) return direct;
  if (key === "cloudflare") {
    const web = input.hosts?.get("atlas-web");
    if (web && (web.health === "live" || web.health === "failing")) return { ok: web.health === "live", at: web.latest?.at ?? null, via: "Atlas web Cloudflare Pages deploy check" };
  }
  return null;
}

class Builder {
  nodes = new Map<string, GraphNode>();
  edges = new Map<string, GraphEdge>();

  node(n: Omit<GraphNode, "owner" | "lastEvidenceAt" | "target" | "purpose"> & Partial<Pick<GraphNode, "owner" | "lastEvidenceAt" | "target" | "purpose">>): GraphNode {
    const existing = this.nodes.get(n.id);
    if (existing) {
      existing.provenance.push(...n.provenance.filter((p) => !existing.provenance.some((q) => q.source === p.source && q.ref === p.ref)));
      return existing;
    }
    const full: GraphNode = { owner: null, lastEvidenceAt: null, target: null, purpose: null, ...n };
    this.nodes.set(full.id, full);
    return full;
  }

  edge(from: string, kind: EdgeKind, to: string, provenance: Provenance, opts: { truth?: Truth; reason?: string; at?: string | null; role?: "owner"; note?: string } = {}) {
    if (from === to || !this.nodes.has(from) || !this.nodes.has(to)) return;
    const id = edgeId(from, kind, to);
    const existing = this.edges.get(id);
    if (existing) {
      if (!existing.provenance.some((p) => p.source === provenance.source && p.ref === provenance.ref)) existing.provenance.push(provenance);
      if (opts.role) existing.role = opts.role;
      return;
    }
    this.edges.set(id, {
      id,
      from,
      to,
      kind,
      truth: opts.truth ?? "configured",
      truthReason: opts.reason ?? "declared; no record proves it yet",
      provenance: [provenance],
      at: opts.at ?? null,
      ...(opts.role ? { role: opts.role } : {}),
      ...(opts.note ? { note: opts.note } : {}),
    });
  }
}

function automationKind(a: Agent): NodeKind {
  if (n8nWorkflowIds(a).length) return "n8n-workflow";
  if (a.observe?.githubWorkflow) return "github-action";
  return "automation";
}

const fileOf = (a: Agent, projects: Catalog["projects"]) => projects.find((p) => p.id === a.projectId)?.file ?? `catalog (${a.projectId})`;

export function buildIntelGraph(input: GraphInputs): IntelGraph {
  const now = input.now ?? new Date();
  const b = new Builder();
  const { catalog } = input;
  const agents = catalog.agents.filter((a) => a.status !== "retired");
  const ai = agents.filter(isAiAgent);
  const automations = agents.filter((a) => !isAiAgent(a));
  const n8nOk = input.n8n?.state === "ready" && input.n8n.value?.state === "ok" ? input.n8n.value : null;
  const health = input.dataHealth?.state === "ready" ? input.dataHealth.value : null;
  /** The node of any catalog entry: an agent, or the automation kind it is. */
  const itemNode = (catalogId: string) => {
    const a = agents.find((x) => x.id === catalogId);
    return !a ? nodeId("agent", catalogId) : isAiAgent(a) ? nodeId("agent", a.id) : nodeId(automationKind(a), a.id);
  };
  const live = new Map<string, N8nWorkflowRuns>((n8nOk?.workflows ?? []).map((w) => [w.id, w]));

  // --- Control plane, infrastructure, data stores, knowledge sources (facts in the code) -------
  b.node({ id: ATLAS, kind: "control-plane", label: "Atlas", purpose: "Mission engine, Task Center and Executive: plans work, assigns agents, waits for approvals and records results.", domain: "mission-control", truth: "configured", truthReason: "the app and its server routes; health comes from the services below", provenance: [code("server/missions/engine.ts"), code("src/executive/")], ref: "atlas", target: { kind: "view", view: "overview" } });

  for (const h of HOSTS) {
    const st = input.hosts?.get(h.id);
    const truth: Truth = !st ? "unknown" : st.health === "live" ? "verified" : st.health === "failing" ? "failed" : st.health === "deploying" ? "executing" : "unknown";
    b.node({ id: nodeId("infrastructure", h.id), kind: "infrastructure", label: h.name, purpose: `Runs on ${h.host}, deploys from ${h.repository}.`, domain: "infrastructure", truth, truthReason: st ? `production deploy: ${st.health}` : "deploy status not read", provenance: [code("src/infra/hosts.ts", "hosts")], ref: h.id, target: { kind: "url", url: safeUrl(h.console.url) }, lastEvidenceAt: st?.latest?.at ?? null });
  }
  b.node({ id: HYPERDRIVE, kind: "infrastructure", label: "Cloudflare Hyperdrive", purpose: "Pools the site's database connections (binding ATLAS_DB) and keeps the password out of the code.", domain: "infrastructure", truth: health ? "verified" : "unknown", truthReason: health ? "a database health check went through it" : "no database health check read", provenance: [code("server/data/db.ts")], ref: "ATLAS_DB", lastEvidenceAt: health?.checkedAt ?? null });
  b.node({ id: SUPABASE, kind: "database", label: "Supabase Postgres (schema atlas)", purpose: "Shared records: goals, missions, runs, memory, decisions.", domain: "infrastructure", truth: health ? "verified" : input.dataHealth?.state === "error" ? "failed" : "unknown", truthReason: health ? `health check answered in ${health.latencyMs} ms` : input.dataHealth?.state === "error" ? input.dataHealth.message : "no database health check read", provenance: [code("db/migrations/"), ...(health ? [{ source: "data-health" as const, ref: "/api/data/health", observedAt: health.checkedAt }] : [])], ref: "atlas", lastEvidenceAt: health?.checkedAt ?? null });
  b.node({ id: D1, kind: "database", label: "Cloudflare D1 (atlas-live)", purpose: "Live reports, agent feed and Output Library records (binding LIVE).", domain: "infrastructure", truth: "unknown", truthReason: "not checked by the Explorer yet", provenance: [code("server/outputs.ts")], ref: "LIVE" });
  b.node({ id: R2, kind: "database", label: "Cloudflare R2 (atlas-outputs)", purpose: "Private file storage for Library outputs (binding OUTPUTS).", domain: "infrastructure", truth: "unknown", truthReason: "not checked by the Explorer yet", provenance: [code("server/outputs.ts")], ref: "OUTPUTS" });
  const n8nTruth: Truth = n8nOk ? "verified" : input.n8n?.state === "error" ? "failed" : "unknown";
  b.node({ id: N8N_CLOUD, kind: "infrastructure", label: "n8n Cloud", purpose: "Runs Atlas's n8n workflows and n8n Agents.", domain: "infrastructure", truth: n8nTruth, truthReason: n8nOk ? `workflow list read (${n8nOk.workflows.length} workflows)` : input.n8n?.message ?? "n8n not read", provenance: [code("server/n8n.ts"), ...(n8nOk ? [{ source: "n8n" as const, ref: n8nOk.instance, observedAt: n8nOk.fetchedAt }] : [])], ref: "n8n", lastEvidenceAt: n8nOk?.fetchedAt ?? null });

  const memLife = health?.memory ?? null;
  b.node({ id: AGENT_MEMORY, kind: "memory-store", label: "Agent memory", purpose: "Facts, lessons and procedures agents propose; Khaneil verifies before they are trusted.", domain: "memory", truth: memLife ? "verified" : "unknown", truthReason: memLife ? `${memLife.verified} verified, ${memLife.pendingReview} waiting for review` : "memory counts not read", provenance: [code("server/memory/service.ts"), code("db/migrations/0003")], ref: "atlas.memory_items", lastEvidenceAt: health?.checkedAt ?? null, target: { kind: "view", view: "tasks" } });
  b.node({ id: DEVICE_MEMORY, kind: "memory-store", label: "Device intelligence memory", purpose: "Per-device agent notes and routing history kept in this browser or Mac only.", domain: "memory", truth: "configured", truthReason: "kept on this device; not shared or verified", provenance: [code("src/intelligence/")], ref: "localStorage" });
  b.node({ id: LIBRARY, kind: "memory-store", label: "Intelligence Library", purpose: "Reports and outputs agents deliver, with their files.", domain: "memory", truth: "unknown", truthReason: "library records not read by the Explorer yet", provenance: [code("server/outputs.ts")], ref: "outputs" });
  b.node({ id: RUN_HISTORY, kind: "memory-store", label: "Run and mission history", purpose: "Recorded agent runs, mission tasks and their results.", domain: "memory", truth: health ? (health.runs.total > 0 ? "verified" : "configured") : "unknown", truthReason: health ? `${health.runs.total} runs recorded in the last ${health.runs.windowHours} h` : "run counts not read", provenance: [code("server/data/runRecorder.ts")], ref: "atlas.runs", lastEvidenceAt: health?.runs.lastEverAt ?? null });

  b.node({ id: CATALOG_SOURCE, kind: "knowledge-source", label: "Catalog manifests", purpose: "Agents, automations, owners, contracts and links, bundled with the app.", domain: "memory", truth: "verified", truthReason: "bundled with this build", provenance: [code("catalog/", "catalog")], ref: "catalog" });
  b.node({ id: GITHUB_SOURCE, kind: "knowledge-source", label: "GitHub activity", purpose: "Repositories, CI runs and pull requests Atlas reads.", domain: "memory", truth: "unknown", truthReason: "GitHub data not passed to the Explorer yet", provenance: [code("server/github.ts")], ref: "github" });
  b.node({ id: N8N_SOURCE, kind: "knowledge-source", label: "n8n execution records", purpose: "Recent n8n runs per workflow.", domain: "memory", truth: n8nTruth, truthReason: n8nOk ? `${n8nOk.window} recent executions read` : "n8n not read", provenance: [code("server/n8n.ts")], ref: "n8n-executions", lastEvidenceAt: n8nOk?.fetchedAt ?? null });

  const arch = (ref: string) => code(ref);
  b.edge(ATLAS, "depends-on", nodeId("infrastructure", "atlas-web"), arch("src/infra/hosts.ts"));
  b.edge(ATLAS, "depends-on", nodeId("infrastructure", "atlas-mac"), arch("src/infra/hosts.ts"));
  b.edge(nodeId("infrastructure", "atlas-web"), "depends-on", HYPERDRIVE, arch("server/data/db.ts"));
  b.edge(HYPERDRIVE, "depends-on", SUPABASE, arch("server/data/db.ts"), health ? { truth: "verified", reason: "health check answered", at: health.checkedAt } : {});
  b.edge(AGENT_MEMORY, "depends-on", SUPABASE, arch("server/memory/service.ts"));
  b.edge(RUN_HISTORY, "depends-on", SUPABASE, arch("server/data/runRecorder.ts"));
  b.edge(LIBRARY, "depends-on", D1, arch("server/outputs.ts"));
  b.edge(LIBRARY, "depends-on", R2, arch("server/outputs.ts"));
  b.edge(ATLAS, "retrieves-context-from", AGENT_MEMORY, arch("server/missions/engine.ts (mission retrieval, #652)"));
  b.edge(ATLAS, "writes-to", RUN_HISTORY, arch("server/data/runRecorder.ts"), health && health.runs.total > 0 ? { truth: "verified", reason: "runs recorded in the window", at: health.runs.lastEverAt } : {});
  b.edge(ATLAS, "triggers", N8N_CLOUD, arch("server/missions/n8nAdapter.ts"));
  b.edge(CATALOG_SOURCE, "produces-knowledge-for", ATLAS, code("src/catalog/index.ts", "catalog"), { truth: "verified", reason: "bundled with this build" });
  b.edge(GITHUB_SOURCE, "produces-knowledge-for", ATLAS, arch("server/github.ts"));
  b.edge(N8N_SOURCE, "produces-knowledge-for", ATLAS, arch("server/n8n.ts"), n8nOk ? { truth: "verified", reason: "executions read", at: n8nOk.fetchedAt } : {});
  b.edge(N8N_CLOUD, "produces-knowledge-for", N8N_SOURCE, arch("server/n8n.ts"));

  // --- Departments and agents ------------------------------------------------------------------
  for (const d of DEPARTMENTS) {
    const id = nodeId("department", d.id);
    b.node({ id, kind: "department", label: d.name, purpose: d.responsibilities[0] ?? null, domain: "agents", truth: "configured", truthReason: "department contract", provenance: [code("src/missions/departments.ts", "departments")], ref: d.id, target: { kind: "project", id: d.projectId } });
    b.edge(ATLAS, "orchestrates", id, code("src/missions/departments.ts", "departments"));
  }

  for (const a of ai) {
    const idn = identityFor(a.id, catalog.agents);
    const ev = input.operational?.get(a.id);
    const coverage = health?.runs.agents.find((r) => r.catalogId === a.id);
    const planned = a.registry?.classification?.type === "F";
    const truth: Truth = ev ? OPERATIONAL_TRUTH[ev.state] : coverage && coverage.runs > 0 ? (coverage.live > 0 ? "executing" : coverage.failed > 0 && coverage.succeeded === 0 ? "failed" : "verified") : planned ? "proposed" : a.status === "paused" ? "configured" : "configured";
    const reason = ev ? `agent telemetry: ${ev.state}` : coverage && coverage.runs > 0 ? `${coverage.runs} recorded runs in the window` : planned ? "planned agent (classification F)" : "in the catalog; no recorded run read";
    b.node({ id: nodeId("agent", a.id), kind: "agent", label: idn.kind === "skill" && idn.via ? `${idn.name} · ${idn.via}` : idn.name, purpose: a.registry?.contract?.purpose ?? a.purpose, domain: "agents", truth, truthReason: reason, provenance: [code(fileOf(a, catalog.projects), "catalog")], ref: a.id, target: { kind: "agent", id: a.id }, owner: idn.kind === "skill" && idn.personaId !== a.id ? nodeId("agent", idn.personaId) : null, lastEvidenceAt: ev?.at ?? coverage?.lastRunAt ?? null, ...(idn.portrait ? { portrait: idn.portrait } : {}) });
  }
  // n8n Agents and agents with their own n8n workflow run there themselves. A workflow an agent
  // links is in the catalog (as the Workflow Automation Plant counts it), so it is not "Not in Atlas yet".
  const listed = new Set<string>();
  for (const a of ai) {
    const wf = n8nWorkflowIds(a);
    wf.forEach((w) => listed.add(w));
    if (!wf.length && !/n8n/i.test(a.runtime ?? "")) continue;
    const rec = wf.map((w) => live.get(w)).find((w) => !!w);
    b.edge(nodeId("agent", a.id), "depends-on", N8N_CLOUD, code(fileOf(a, catalog.projects), "catalog"), rec ? { truth: "verified", reason: "its workflow is in the n8n list", at: n8nOk!.fetchedAt } : {});
  }
  // A skill agent (one step of a lead's work, shown under the lead's persona) reports to that lead.
  for (const n of [...b.nodes.values()]) if (n.kind === "agent" && n.owner) b.edge(n.id, "reports-to", n.owner, code("registry identity (skill persona)", "catalog"));
  b.edge(ATLAS, "reads-from", DEVICE_MEMORY, arch("src/intelligence/memory.ts"));
  b.edge(ATLAS, "writes-to", DEVICE_MEMORY, arch("src/intelligence/memory.ts"));
  for (const d of DEPARTMENTS) {
    const dep = nodeId("department", d.id);
    for (const l of d.leads) b.edge(dep, "orchestrates", nodeId("agent", l.agentId), code("src/missions/departments.ts", "departments"), { note: l.role });
  }
  // Who reports to whom comes from the teams (Khaneil, 2026-12-11: teams decide, not buildings): a
  // member to its team lead, a team lead to Yusuf.
  for (const a of ai) {
    const to = reportsTo(a.id);
    if (to && to !== "owner") b.edge(nodeId("agent", a.id), "reports-to", nodeId("agent", to), code("src/catalog/essentialRoles.ts", "departments"));
  }

  // --- Automations, n8n workflows, GitHub Actions, repositories --------------------------------
  for (const a of automations) {
    const kind = automationKind(a);
    const id = nodeId(kind, a.id);
    const wfIds = n8nWorkflowIds(a);
    wfIds.forEach((w) => listed.add(w));
    const records = wfIds.map((w) => live.get(w)).filter((w): w is N8nWorkflowRuns => !!w);
    let truth: Truth = a.registry?.classification?.type === "F" ? "proposed" : "configured";
    let reason = a.status === "paused" ? `paused in the catalog${/draft/i.test(a.trigger ?? "") ? " (n8n draft)" : ""}` : "in the catalog; no run read";
    let at: string | null = null;
    const ev = input.operational?.get(a.id);
    if (records.length) {
      const r = workflowTruth(records[0]);
      ({ truth, reason, at } = r);
    } else if (kind === "n8n-workflow" && n8nOk) {
      truth = "unknown";
      reason = "linked workflow not found in n8n";
    } else if (ev) {
      truth = OPERATIONAL_TRUTH[ev.state];
      reason = `telemetry: ${ev.state}`;
      at = ev.at;
    }
    const owner = a.ownedBy && ai.some((x) => x.id === a.ownedBy) ? nodeId("agent", a.ownedBy) : null;
    b.node({ id, kind, label: a.name, purpose: a.purpose, domain: "automations", truth, truthReason: reason, owner, provenance: [code(fileOf(a, catalog.projects), "catalog"), ...records.map((w) => ({ source: "n8n" as const, ref: w.id, observedAt: n8nOk!.fetchedAt }))], ref: a.id, target: { kind: "agent", id: a.id }, lastEvidenceAt: at });
    if (owner) b.edge(owner, "maintains", id, code(`${fileOf(a, catalog.projects)} owned_by`, "catalog"), truth === "verified" ? { truth: "verified", reason: "owned automation has a verified run", at } : {});
    if (kind === "n8n-workflow") b.edge(id, "depends-on", N8N_CLOUD, code(fileOf(a, catalog.projects), "catalog"), records.length ? { truth: "verified", reason: "found in the n8n workflow list", at: n8nOk!.fetchedAt } : {});
    if (records.some((w) => w.runs.length)) b.edge(id, "writes-to", N8N_SOURCE, { source: "n8n", ref: records[0].id, observedAt: n8nOk!.fetchedAt }, { truth: "verified", reason: "recent executions recorded", at });
  }
  // Workflows switched on in n8n that no catalog entry links ("Not in Atlas yet").
  for (const w of n8nOk?.workflows ?? []) {
    if (listed.has(w.id) || !w.active) continue;
    const id = nodeId("n8n-workflow", `n8n-${w.id}`);
    const r = workflowTruth(w);
    b.node({ id, kind: "n8n-workflow", label: w.name, purpose: "Switched on in n8n but not in the Atlas catalog.", domain: "automations", truth: r.truth, truthReason: r.reason, provenance: [{ source: "n8n", ref: w.id, observedAt: n8nOk!.fetchedAt }], ref: w.id, lastEvidenceAt: r.at });
    b.edge(id, "depends-on", N8N_CLOUD, { source: "n8n", ref: w.id, observedAt: n8nOk!.fetchedAt }, { truth: "verified", reason: "found in the n8n workflow list", at: n8nOk!.fetchedAt });
  }

  for (const a of agents) {
    if (!a.repository) continue;
    const repo = nodeId("repository", a.repository);
    b.node({ id: repo, kind: "repository", label: a.repository, purpose: null, domain: "engineering", truth: "unknown", truthReason: "GitHub data not passed to the Explorer yet", provenance: [code("catalog repository fields", "catalog")], ref: a.repository, target: { kind: "url", url: `https://github.com/${a.repository}` } });
    const from = isAiAgent(a) ? nodeId("agent", a.id) : nodeId(automationKind(a), a.id);
    b.edge(from, "depends-on", repo, code(fileOf(a, catalog.projects), "catalog"));
  }
  for (const h of HOSTS) {
    const repo = nodeId("repository", h.repository);
    b.node({ id: repo, kind: "repository", label: h.repository, purpose: null, domain: "engineering", truth: "unknown", truthReason: "GitHub data not passed to the Explorer yet", provenance: [code("src/infra/hosts.ts", "hosts")], ref: h.repository, target: { kind: "url", url: `https://github.com/${h.repository}` } });
    b.edge(nodeId("infrastructure", h.id), "depends-on", repo, code("src/infra/hosts.ts", "hosts"));
  }

  // --- Outside services the manifests name -----------------------------------------------------
  for (const s of servicesOf(agents)) {
    if (s.id === "n8n") continue; // n8n is infrastructure here, linked above.
    const id = nodeId("integration", s.id);
    const ev = integrationEvidence(input, s.id);
    b.node({ id, kind: "integration", label: s.vendor, purpose: s.name, domain: "infrastructure", truth: ev ? (ev.ok ? "verified" : "failed") : "configured", truthReason: ev ? `${ev.ok ? "answered" : "failed"}: ${ev.via}` : NO_CHECK[s.id] ?? "named in manifests; no read-only check passed in", provenance: [code("catalog responsibilities.tools", "catalog")], ref: s.id, lastEvidenceAt: ev?.at ?? null });
    for (const u of s.users) b.edge(isAiAgent(u) ? nodeId("agent", u.id) : nodeId(automationKind(u), u.id), "depends-on", id, code(fileOf(u, catalog.projects), "catalog"));
  }
  for (const w of n8nOk?.workflows ?? []) {
    const owner = automations.find((a) => n8nWorkflowIds(a).includes(w.id));
    const from = owner ? nodeId("n8n-workflow", owner.id) : nodeId("n8n-workflow", `n8n-${w.id}`);
    for (const t of w.tools ?? []) {
      const id = nodeId("integration", t.toLowerCase().replace(/[^a-z0-9]+/g, "-"));
      b.node({ id, kind: "integration", label: t, purpose: null, domain: "infrastructure", truth: "configured", truthReason: "a workflow's nodes connect to it; connection not checked", provenance: [{ source: "n8n", ref: w.id, observedAt: n8nOk!.fetchedAt }], ref: t });
      b.edge(from, "depends-on", id, { source: "n8n", ref: w.id, observedAt: n8nOk!.fetchedAt });
    }
  }

  // --- Skills and memory access (capability grants) -------------------------------------------
  const granted = new Set([...Object.values(AGENT_GRANTS), ...Object.values(MEMORY_GRANTS)].flat());
  for (const c of CAPABILITIES) {
    const khaneilOnly = khaneilOnlySkill(c);
    const reason = khaneilOnly ? "Khaneil only: runs from his own approval (Touch ID or an approval form), never from an agent" : c.adapter === "none" ? "Atlas has no way to run it" : granted.has(c.id) ? "granted; runs not traced per skill" : "granted to no agent";
    b.node({ id: nodeId("skill", c.id), kind: "skill", label: khaneilOnly ? `${c.name} (Khaneil only)` : c.name, purpose: c.description, domain: "agents", truth: c.adapter === "none" && !khaneilOnly ? "proposed" : "configured", truthReason: reason, provenance: [code("src/intelligence/capabilities.ts", "capabilities")], ref: c.id });
    if (khaneilOnly) b.edge(ATLAS, "executes", nodeId("skill", c.id), code("src/intelligence/capabilities.ts", "capabilities"), { note: "only on Khaneil's approval" });
  }
  const grants = new Map<string, string[]>(Object.entries(AGENT_GRANTS).map(([k, v]) => [k, [...v]]));
  for (const [k, v] of Object.entries(MEMORY_GRANTS)) grants.set(k, [...new Set([...(grants.get(k) ?? []), ...v])]);
  for (const [agentId, caps] of grants) {
    // An agent, or an automation that holds grants (Atlas Executive, Engineering Division).
    const item = agents.find((x) => x.id === agentId);
    if (!item) continue; // Grants for plan steps that aren't catalog entries.
    const agent = isAiAgent(item) ? nodeId("agent", item.id) : nodeId(automationKind(item), item.id);
    for (const c of caps) {
      b.edge(agent, "executes", nodeId("skill", c), code(`src/intelligence/capabilities.ts ${AGENT_GRANTS[agentId]?.includes(c) ? "AGENT_GRANTS" : "MEMORY_GRANTS"}`, "capabilities"));
      if (c === "memory.retrieve") b.edge(agent, "retrieves-context-from", AGENT_MEMORY, code("AGENT_GRANTS memory.retrieve", "capabilities"));
      if (c === "memory.write_working" || c === "memory.propose_operational") b.edge(agent, "writes-to", AGENT_MEMORY, code(`AGENT_GRANTS ${c}`, "capabilities"));
    }
  }
  for (const [agentId, m] of input.memoryByAgent ?? memoryEvidence(input.memory) ?? []) {
    const agent = nodeId("agent", agentId);
    if (!b.nodes.has(agent) || m.records <= 0) continue;
    const prov: Provenance = { source: "memory", ref: `memory center: ${m.records} records`, observedAt: now.toISOString() };
    b.edge(agent, "writes-to", AGENT_MEMORY, prov);
    const e = b.edges.get(edgeId(agent, "writes-to", AGENT_MEMORY))!;
    e.truth = "verified";
    e.truthReason = `${m.records} memory records written`;
    e.at = m.lastAt;
  }

  // --- Objectives, contracts, handoffs, approvals ----------------------------------------------
  const objectives = input.objectives ?? BENJAIRE_OBJECTIVES;
  const goal = (g: string) => {
    const id = nodeId("objective", g);
    const bjr = objectives.find((o) => o.id === g);
    // Compass and other goal wording is private (atlas.goals); only the code appears here.
    const label = bjr ? `${g} · ${bjr.title}` : objectiveDomain(g) === "compass" ? `Compass goal ${g}` : `Goal ${g}`;
    const truth: Truth = bjr ? (bjr.status === "active" || bjr.status === "achieved" ? "configured" : "proposed") : "unknown";
    b.node({ id, kind: "objective", label, purpose: bjr?.purpose ?? null, domain: objectiveDomain(g), truth, truthReason: bjr ? `objective status: ${bjr.status}; outcomes not measured here yet` : "goal record lives in atlas.goals; not read by the Explorer", provenance: [code(bjr ? "src/business/objectives.ts" : "catalog contract serves", bjr ? "architecture" : "contracts")], ref: g, target: { kind: "view", view: objectiveDomain(g) === "compass" ? "life-strategy" : objectiveDomain(g) === "business" ? "business" : "overview" } });
    return id;
  };
  for (const o of objectives) {
    const id = goal(o.id);
    const src = code("src/business/objectives.ts");
    const coord = nodeId("agent", o.coordinatorAgentId);
    b.edge(coord, "contributes-to", id, src, { note: "coordinator" });
    for (const s of o.supportingAgentIds) b.edge(nodeId("agent", s), "contributes-to", id, src);
    for (const au of o.automationIds) {
      const a = automations.find((x) => x.id === au);
      if (a) b.edge(nodeId(automationKind(a), a.id), "contributes-to", id, src);
    }
  }
  for (const o of objectives) for (const dep of o.dependsOn) b.edge(nodeId("objective", o.id), "depends-on", nodeId("objective", dep), code("src/business/objectives.ts"));

  for (const a of agents) {
    const c = a.registry?.contract;
    if (!c) continue;
    const agent = itemNode(a.id);
    const src: Provenance = code(`${fileOf(a, catalog.projects)} contract`, "contracts");
    for (const g of c.serves) b.edge(agent, "contributes-to", goal(g), src, c.owns.includes(g) ? { role: "owner" } : {});
    for (const p of c.plays) {
      for (const run of p.runs) {
        const au = automations.find((x) => x.id === run);
        if (au) for (const g of p.serves) b.edge(nodeId(automationKind(au), au.id), "contributes-to", goal(g), src, { note: p.title });
      }
      for (const h of p.handsTo ?? []) {
        const [to] = h.split("/");
        if (to && to !== a.id) b.edge(agent, "hands-off-to", itemNode(to), src, { note: `${p.title} → ${h}` });
      }
      if (p.verify.by !== "khaneil" && p.verify.by !== a.id) b.edge(itemNode(p.verify.by), "validates", agent, src, { note: p.title });
    }
    for (const cat of c.authority.approvals) {
      const id = nodeId("approval", cat);
      b.node({ id, kind: "approval", label: `Khaneil approves: ${cat.replace(/_/g, " ")}`, purpose: "Work in this category waits for Khaneil in the Task Center.", domain: "mission-control", truth: "configured", truthReason: "approval gate in code and contracts", provenance: [code("src/approvals/", "contracts")], ref: cat, target: { kind: "view", view: "tasks" } });
      b.edge(id, "approves", agent, src);
    }
  }

  // --- Missions and tasks (live, when read) -------------------------------------------------------
  const ms = input.missions?.state === "ready" ? input.missions.value.missions : [];
  const seenAt = now.toISOString();
  for (const m of [...ms].filter((x) => x.state !== "CANCELLED").sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, MAX_MISSIONS)) {
    const id = nodeId("mission", m.code || m.id);
    const prov: Provenance = { source: "missions", ref: m.code || m.id, observedAt: seenAt };
    const truth = missionTruth(m.state, m.mode);
    const sim = m.mode === "dry_run" ? "dry run, simulated: " : "";
    b.node({ id, kind: "mission", label: `${m.code} · ${m.title}`, purpose: m.desiredOutcome, domain: "mission-control", truth, truthReason: `${sim}mission state: ${m.state.toLowerCase().replace(/_/g, " ")}${m.stateReason ? ` (${m.stateReason})` : ""}`, provenance: [prov], ref: m.code || m.id, target: { kind: "view", view: "overview" }, lastEvidenceAt: m.completedAt ?? m.updatedAt });
    b.edge(itemNode(m.coordinator), "orchestrates", id, prov, { truth: truth === "verified" ? "verified" : "configured", at: m.updatedAt });
    // The goal the mission was created for (atlas.missions.goal_id). A link says what it works towards,
    // never that the goal moved.
    if (m.goalCode) b.edge(id, "contributes-to", goal(m.goalCode), prov, { note: "mission goal" });
    for (const t of m.tasks) {
      const tid = nodeId("task", `${m.code || m.id}/${t.key}`);
      const tt = taskTruth(t.state, m.mode);
      b.node({ id: tid, kind: "task", label: t.title, purpose: null, domain: "mission-control", truth: tt, truthReason: `${sim}task state: ${t.state.replace(/_/g, " ")}${t.blockedReason ? ` (${t.blockedReason})` : ""}`, provenance: [prov], ref: `${m.code}/${t.key}`, owner: itemNode(t.agentId), target: { kind: "view", view: "overview" }, lastEvidenceAt: t.finishedAt ?? t.startedAt });
      b.edge(id, "delegates-to", tid, prov);
      b.edge(itemNode(t.agentId), "executes", tid, prov, { truth: tt === "verified" ? "verified" : tt === "failed" ? "failed" : "configured", at: t.finishedAt ?? t.startedAt });
    }
    for (const t of m.tasks) for (const dep of t.dependsOn) {
      const from = nodeId("task", `${m.code || m.id}/${t.key}`);
      const other = m.tasks.find((x) => x.key === dep || x.id === dep);
      if (other) b.edge(from, "depends-on", nodeId("task", `${m.code || m.id}/${other.key}`), prov);
    }
  }

  const sources = sourceStatuses(input, now);
  return { nodes: [...b.nodes.values()], edges: [...b.edges.values()], sources, builtAt: now.toISOString() };
}

function sourceStatuses(input: GraphInputs, now: Date): SourceStatus[] {
  const n = input.n8n;
  const n8n: SourceStatus = !n
    ? { id: "n8n", label: "n8n workflows and runs", state: "not-connected", observedAt: null, note: "Not passed in." }
    : n.state === "ready" && n.value?.state === "ok"
      ? { id: "n8n", label: "n8n workflows and runs", state: "connected", observedAt: n.value.fetchedAt, note: `${n.value.workflows.length} workflows, ${n.value.window} recent executions.` }
      : n.state === "loading"
        ? { id: "n8n", label: "n8n workflows and runs", state: "loading", observedAt: null, note: "Reading n8n…" }
        : { id: "n8n", label: "n8n workflows and runs", state: n.state === "error" ? "error" : "not-connected", observedAt: null, note: n.message ?? (n.value?.state === "not-configured" ? `n8n isn't set up: ${n.value.need}` : "n8n not available here.") };
  const h = input.dataHealth;
  const health: SourceStatus = !h
    ? { id: "data-health", label: "Database health", state: "not-connected", observedAt: null, note: "Not passed in." }
    : h.state === "ready"
      ? { id: "data-health", label: "Database health", state: "connected", observedAt: h.value.checkedAt, note: `${h.value.runs.total} runs in the last ${h.value.runs.windowHours} h.` }
      : { id: "data-health", label: "Database health", state: h.state === "loading" ? "loading" : h.state === "error" ? "error" : "not-connected", observedAt: null, note: h.state === "loading" ? "Reading…" : h.message };
  return [
    { id: "catalog", label: "Catalog manifests and contracts", state: "connected", observedAt: null, note: "Bundled with this build." },
    { id: "departments", label: "Department contracts", state: "connected", observedAt: null, note: "src/missions/departments.ts" },
    { id: "capabilities", label: "Skill grants", state: "connected", observedAt: null, note: "src/intelligence/capabilities.ts" },
    { id: "hosts", label: "Hosting list", state: "connected", observedAt: null, note: "src/infra/hosts.ts" },
    n8n,
    input.operational ? { id: "telemetry", label: "Agent telemetry", state: "connected", observedAt: now.toISOString(), note: `${input.operational.size} agents with evidence.` } : { id: "telemetry", label: "Agent telemetry", state: "not-connected", observedAt: null, note: "Not passed in." },
    health,
    memorySource(input, now),
    missionsSource(input.missions, now),
  ];
}

/** Memory counts per agent from the by-agent read: agents with at least one live record. */
export function memoryEvidence(m: MemoryByAgentState | undefined): ReadonlyMap<string, AgentMemoryEvidence> | undefined {
  if (m?.state !== "ready") return undefined;
  return new Map(m.value.agents.filter((a) => a.records > 0).map((a) => [a.agentId, { records: a.records, lastAt: a.lastAt }]));
}

function memorySource(input: GraphInputs, now: Date): SourceStatus {
  const base = { id: "memory" as const, label: "Memory records" };
  const m = input.memory;
  const byAgent = input.memoryByAgent ?? memoryEvidence(m);
  if (byAgent) return { ...base, state: "connected", observedAt: m?.state === "ready" ? m.value.generatedAt : now.toISOString(), note: `${byAgent.size} agents with memory.` };
  if (!m) return { ...base, state: "not-connected", observedAt: null, note: "Not passed in." };
  if (m.state === "loading" || m.state === "ready") return { ...base, state: "loading", observedAt: null, note: "Reading memory…" };
  return { ...base, state: m.state === "error" ? "error" : "not-connected", observedAt: null, note: m.message };
}

const MAX_MISSIONS = 25;

/**
 * A mission's truth from its recorded state. Completed is a record that it ran; nothing else proves work.
 * A dry run sends nothing and its results are simulated, so it is never "verified", however it ended.
 */
export function missionTruth(s: MissionState, mode: MissionMode = "live"): Truth {
  if (s === "COMPLETED") return mode === "dry_run" ? "configured" : "verified";
  if (s === "RUNNING") return "executing";
  if (s === "FAILED" || s === "BLOCKED") return "failed";
  if (s === "AWAITING_APPROVAL" || s === "REVIEW") return "awaiting-approval";
  if (s === "DRAFT") return "proposed";
  return "configured";
}

export function taskTruth(s: MissionTaskState, mode: MissionMode = "live"): Truth {
  if (s === "completed") return mode === "dry_run" ? "configured" : "verified";
  if (s === "running" || s === "dispatching") return "executing";
  if (s === "failed" || s === "blocked") return "failed";
  if (s === "awaiting_approval") return "awaiting-approval";
  if (s === "skipped" || s === "cancelled") return "unknown";
  return "configured";
}

function missionsSource(m: MissionsState | undefined, now: Date): SourceStatus {
  const base = { id: "missions" as const, label: "Missions, tasks and results" };
  if (!m) return { ...base, state: "not-connected", observedAt: null, note: "Not passed in." };
  if (m.state === "ready") return { ...base, state: "connected", observedAt: now.toISOString(), note: `${m.value.missions.length} missions read (newest ${MAX_MISSIONS} shown).` };
  if (m.state === "loading") return { ...base, state: "loading", observedAt: null, note: "Reading missions…" };
  return { ...base, state: m.state === "error" ? "error" : "not-connected", observedAt: null, note: m.message };
}
