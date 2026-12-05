import { ESSENTIAL_ROLES, isArchived, isInactive, isSkill, roleOf, SKILL_OF } from "../catalog/essentialRoles";
import { ownership } from "../catalog/ownership";
import { isAiAgent } from "../catalog/roles";
import type { Agent, Catalog } from "../catalog/types";
import type { N8nSnapshot } from "../n8n/types";
import type { RegistryEntry } from "../registry/registry";
import type { ExecutionRecord } from "../registry/types";
import { needsYou, type NeedsYou } from "./attention";
import { cadenceOf, type Cadence } from "./cadence";
import { EXEC_STATES, evidenceOf, executionKey, verify, VERIFIED_STATES, type ExecState, type Evidence, type Verification } from "./verification";

// The canonical operational state (Phase 2): one snapshot that every Atlas screen reads, so the
// Agents tab, Command Center, Mission Control and the map never count differently. It keeps four things
// apart that used to share one word: who is registered (population), what each entry is doing
// (execution state, with evidence and cadence), how many runs happened (executions, counted once each),
// and whether the sources Atlas reads are fresh. Pure: the same inputs and `now` give the same answer.

export type EntryKind = "agent" | "automation" | "skill";

export interface OpsEntry {
  id: string;
  name: string;
  kind: EntryKind;
  /** Team (essential role) id, or null when no team claims it. */
  team: string | null;
  /** Automations: the AI agent that owns it. Skills: the agent it runs inside. */
  owner: string | null;
  cadence: Cadence;
  state: ExecState;
  reason: string;
  verified: boolean;
  evidence: Evidence | null;
  /** Owning agents with no source of their own: their state is the rollup of these automations. */
  via: string[];
  /** Newest first, de-duplicated, at most 10, for the agent execution timeline. */
  timeline: Evidence[];
  /** Its own distinct finished runs in the last 7 days (owners: their automations' runs). */
  runs7d: { ok: number; failed: number };
}

/** Source freshness, in the same words as the work reports (src/selfReports/workReport.ts). */
export type SourceStatus = "available" | "partial" | "unauthorized" | "unavailable" | "stale" | "not-applicable" | "not-documented" | "not-recorded";

export interface SourceHealth {
  id: string;
  label: string;
  status: SourceStatus;
  /** When Atlas last heard from it, or null when never. */
  checkedAt: string | null;
  /** How old a reading may be before it is stale, in ms. */
  freshForMs: number;
  detail: string;
}

/** One table of freshness rules (replaces the 4, 10 and 15 minute windows scattered across screens). */
export const SOURCE_FRESHNESS_MS: Record<string, number> = {
  n8n: 10 * 60_000,
  feed: 5 * 60_000,
  github: 3 * 3_600_000,
  health: 30 * 60_000,
  production: 15 * 60_000,
};

export interface SourceReading {
  id: string;
  label: string;
  /** null: not connected on this device. */
  checkedAt: string | null;
  error?: { status?: number; message: string } | null;
  /** Some parts answered and some did not (e.g. 5 of 6 repositories). */
  partial?: string | null;
  notApplicable?: string | null;
}

export function sourceHealth(r: SourceReading, now: number): SourceHealth {
  const freshForMs = SOURCE_FRESHNESS_MS[r.id] ?? 15 * 60_000;
  const base = { id: r.id, label: r.label, checkedAt: r.checkedAt, freshForMs };
  if (r.notApplicable) return { ...base, status: "not-applicable", detail: r.notApplicable };
  if (r.error) {
    const auth = r.error.status === 401 || r.error.status === 403;
    return { ...base, status: auth ? "unauthorized" : "unavailable", detail: auth ? `The key was refused (HTTP ${r.error.status}). ${r.error.message}` : r.error.message };
  }
  if (!r.checkedAt) return { ...base, status: "not-recorded", detail: "Not connected on this device yet." };
  const age = now - Date.parse(r.checkedAt);
  if (age > freshForMs) return { ...base, status: "stale", detail: `Last answered ${Math.round(age / 60_000)} min ago; fresh for ${Math.round(freshForMs / 60_000)} min.` };
  if (r.partial) return { ...base, status: "partial", detail: r.partial };
  return { ...base, status: "available", detail: "Answering normally." };
}

export interface Executions {
  /** Distinct runs in progress now (younger than the running limit). */
  running: number;
  succeeded24h: number;
  failed24h: number;
  succeeded7d: number;
  failed7d: number;
  /** Runs reported more than once and counted once. */
  duplicatesDropped: number;
  /** Newest first, de-duplicated, at most 50, for the expandable list. */
  recent: (Evidence & { entry: string })[];
}

export interface TeamOps {
  id: string;
  name: string;
  lead: string;
  agents: { total: number; verified: number; failed: number; stale: number; unverified: number };
  automations: { total: number; verified: number; failed: number; stale: number; unverified: number };
  /** Distinct finished runs in 7 days by the team's agents and automations (owners' rollups not counted twice). */
  runs7d: { ok: number; failed: number };
  /** e.g. "2 of 3 agents · 4 of 6 automations verified". Agents and automations never share a number. */
  label: string;
  /** Fits a pill: failures first, else agent coverage ("2 of 4 agents verified"). */
  short: string;
  tone: "good" | "bad" | "warn" | "unknown";
}

export interface OpsSnapshot {
  at: string;
  population: { agents: number; automations: number; skills: number; inactiveAgents: number; inactiveAutomations: number; archived: number };
  entries: OpsEntry[];
  /** Counts of current (not archived) agents and automations by state. */
  agentStates: Record<ExecState, number>;
  automationStates: Record<ExecState, number>;
  /** AI agents (skills left out) with current evidence. Never more than population.agents. */
  verifiedAgents: number;
  verifiedAutomations: number;
  executions: Executions;
  teams: TeamOps[];
  needsYou: NeedsYou[];
  sources: SourceHealth[];
  /** Entries whose state is failed, stale or unverified, worst first. Inactive and archived are left out. */
  problems: OpsEntry[];
}

export interface SnapshotInput {
  catalog: Pick<Catalog, "agents">;
  entries: readonly RegistryEntry[];
  n8n: N8nSnapshot | null;
  now: number;
  sources?: readonly SourceReading[];
  awaitingApproval?: ReadonlySet<string>;
  queued?: ReadonlySet<string>;
}

const DAY = 86_400_000;
const emptyStates = () => Object.fromEntries(EXEC_STATES.map((s) => [s, 0])) as Record<ExecState, number>;
const kindOf = (a: Agent): EntryKind => (isSkill(a) ? "skill" : isAiAgent(a) ? "agent" : "automation");

/** Worst first, for an owning agent's rollup and the problems list. */
const ROLLUP_ORDER: ExecState[] = ["failed", "running", "awaiting_approval", "queued", "completed", "available", "stale", "idle", "unknown"];
const PROBLEM_ORDER: ExecState[] = ["failed", "stale", "unknown"];

function rollup(owned: readonly OpsEntry[]): Pick<OpsEntry, "state" | "reason" | "verified" | "evidence"> {
  const live = owned.filter((o) => o.state !== "inactive" && o.state !== "archived");
  if (!live.length) return { state: "unknown", reason: "Works through automations, and none of them is switched on.", verified: false, evidence: null };
  const state = ROLLUP_ORDER.find((s) => live.some((o) => o.state === s)) ?? "unknown";
  const verifiedN = live.filter((o) => o.verified).length;
  const pick = live.find((o) => o.state === state)!;
  const failed = live.filter((o) => o.state === "failed").length;
  const reason = state === "failed"
    ? `${failed} of ${live.length} automations failed on their latest run (${pick.name}).`
    : `${verifiedN} of ${live.length} automations verified. ${pick.name}: ${pick.reason}`;
  return { state, reason, verified: VERIFIED_STATES.has(state) && !!pick.evidence, evidence: pick.evidence };
}

export function operationalSnapshot(i: SnapshotInput): OpsSnapshot {
  const { catalog, n8n, now } = i;
  const agents = catalog.agents;
  const telemetry = new Map(i.entries.map((e) => [e.profile.id, e.telemetry]));
  const roles = roleOf(agents);
  const { owned } = ownership(catalog);

  // 1. Each entry on its own evidence.
  const base = new Map<string, OpsEntry>();
  for (const a of agents) {
    const t = telemetry.get(a.id);
    if (!t) continue;
    const cadence = cadenceOf(a, n8n);
    const v: Verification = verify({ agent: a, telemetry: t, cadence, now, n8n, awaitingApproval: i.awaitingApproval?.has(a.id), queued: i.queued?.has(a.id) });
    const seen = new Set<string>();
    const timeline: Evidence[] = [];
    const runs7d = { ok: 0, failed: 0 };
    for (const e of t.executions) {
      if (e.offMainline) continue;
      const k = executionKey(e);
      if (seen.has(k)) continue;
      seen.add(k);
      if (timeline.length < 10) timeline.push(evidenceOf(e));
      if (now - Date.parse(e.at) <= 7 * DAY) {
        if (e.result === "success") runs7d.ok++;
        if (e.result === "failure") runs7d.failed++;
      }
    }
    base.set(a.id, {
      id: a.id,
      name: a.name,
      kind: kindOf(a),
      team: roles.get(a.id) ?? null,
      owner: isSkill(a) ? SKILL_OF.get(a.id)! : isAiAgent(a) ? null : (a.ownedBy ?? null),
      cadence,
      state: v.state,
      reason: v.reason,
      verified: v.verified,
      evidence: v.evidence,
      via: [],
      timeline,
      runs7d,
    });
  }

  // 2. Owning agents with no source of their own take their automations' rollup.
  for (const [ownerId, autos] of owned) {
    const e = base.get(ownerId);
    if (!e || telemetry.get(ownerId)?.source !== "automations" || e.state === "inactive" || e.state === "archived") continue;
    const list = autos.map((a) => base.get(a.id)).filter((x): x is OpsEntry => !!x);
    Object.assign(e, rollup(list), { via: list.map((x) => x.id) });
  }

  const entries = [...base.values()];
  const current = (k: EntryKind) => entries.filter((e) => e.kind === k && e.state !== "archived");
  const agentStates = emptyStates();
  const automationStates = emptyStates();
  for (const e of current("agent")) agentStates[e.state]++;
  for (const e of current("automation")) automationStates[e.state]++;

  return {
    at: new Date(now).toISOString(),
    population: {
      agents: current("agent").length,
      automations: current("automation").length,
      skills: current("skill").length,
      inactiveAgents: agents.filter((a) => kindOf(a) === "agent" && isInactive(a)).length,
      inactiveAutomations: agents.filter((a) => kindOf(a) === "automation" && isInactive(a)).length,
      archived: agents.filter(isArchived).length,
    },
    entries,
    agentStates,
    automationStates,
    verifiedAgents: current("agent").filter((e) => e.verified).length,
    verifiedAutomations: current("automation").filter((e) => e.verified).length,
    executions: executionsOf(agents, telemetry, now),
    teams: teamsOf(entries),
    needsYou: needsYou(agents, (id) => base.get(id)?.state === "failed"),
    sources: (i.sources ?? []).map((s) => sourceHealth(s, now)),
    problems: entries
      .filter((e) => e.kind !== "skill" && PROBLEM_ORDER.includes(e.state))
      .sort((x, y) => PROBLEM_ORDER.indexOf(x.state) - PROBLEM_ORDER.indexOf(y.state) || x.name.localeCompare(y.name)),
  };
}

/** Run counts across every automation and agent, each run once. Owners' rolled-up copies are skipped. */
export function executionsOf(agents: readonly Agent[], telemetry: ReadonlyMap<string, { source: string | null; executions: ExecutionRecord[] }>, now: number): Executions {
  const seen = new Set<string>();
  let duplicatesDropped = 0;
  const out: Executions = { running: 0, succeeded24h: 0, failed24h: 0, succeeded7d: 0, failed7d: 0, duplicatesDropped: 0, recent: [] };
  const all: (ExecutionRecord & { entry: string })[] = [];
  for (const a of agents) {
    const t = telemetry.get(a.id);
    if (!t || t.source === "automations" || isArchived(a)) continue;
    for (const e of t.executions) if (!e.offMainline) all.push({ ...e, entry: a.id });
  }
  all.sort((x, y) => Date.parse(y.at) - Date.parse(x.at));
  for (const e of all) {
    const k = executionKey(e);
    if (seen.has(k)) {
      duplicatesDropped++;
      continue;
    }
    seen.add(k);
    const age = now - Date.parse(e.at);
    if (e.result === "running" && age <= 6 * 3_600_000) out.running++;
    if (age <= DAY) {
      if (e.result === "success") out.succeeded24h++;
      if (e.result === "failure") out.failed24h++;
    }
    if (age <= 7 * DAY) {
      if (e.result === "success") out.succeeded7d++;
      if (e.result === "failure") out.failed7d++;
    }
    if (out.recent.length < 50) out.recent.push({ ...evidenceOf(e), entry: e.entry });
  }
  out.duplicatesDropped = duplicatesDropped;
  return out;
}

function tally(list: readonly OpsEntry[]) {
  const live = list.filter((e) => e.state !== "inactive" && e.state !== "archived");
  return {
    total: live.length,
    verified: live.filter((e) => e.verified).length,
    failed: live.filter((e) => e.state === "failed").length,
    stale: live.filter((e) => e.state === "stale").length,
    unverified: live.filter((e) => !e.verified && e.state !== "failed" && e.state !== "stale").length,
  };
}

function teamsOf(entries: readonly OpsEntry[]): TeamOps[] {
  return ESSENTIAL_ROLES.map((r) => {
    const mine = entries.filter((e) => e.team === r.id);
    const agents = tally(mine.filter((e) => e.kind === "agent"));
    const automations = tally(mine.filter((e) => e.kind === "automation"));
    const failed = agents.failed + automations.failed;
    const parts = [`${agents.verified} of ${agents.total} agent${agents.total === 1 ? "" : "s"}`];
    if (automations.total) parts.push(`${automations.verified} of ${automations.total} automation${automations.total === 1 ? "" : "s"}`);
    const label = failed ? `${failed} failed · ${parts.join(" · ")} verified` : `${parts.join(" · ")} verified`;
    const tone = failed ? "bad" : agents.stale + automations.stale ? "warn" : agents.verified + automations.verified ? "good" : "unknown";
    const own = mine.filter((e) => !e.via.length);
    const runs7d = { ok: own.reduce((n, e) => n + e.runs7d.ok, 0), failed: own.reduce((n, e) => n + e.runs7d.failed, 0) };
    const short = failed ? `${failed} failed` : `${agents.verified} of ${agents.total} agent${agents.total === 1 ? "" : "s"} verified`;
    return { id: r.id, name: r.name, lead: r.agents[0], agents, automations, runs7d, label, short, tone };
  });
}
