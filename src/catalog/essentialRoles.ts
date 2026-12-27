import { isAiAgent, residentsLabel, worksThroughAutomations } from "./roles";
import type { Agent } from "./types";
import type { Operational } from "../registry/types";

// One team map for the whole app (Khaneil, 2026-12-11: "Teams decide"): the Agents tab, mission
// departments (src/missions/departments.ts), who reports to whom, the strategy registry and the n8n
// work reports (which read this file on main) all use these teams. Keep this file free of
// import.meta.glob so the server can load it; `placement` lives in ./placement for that reason.
//
// The Agents tab groups every entry under one of seven teams: Agent Organization 2.0 (Khaneil,
// 2026-12-01), which replaced the eight essential roles of 2026-11-17. A team is an organizational
// grouping only: it is not a new runtime, never runs anything, and never moves a desk or a building.
// Each team reuses its lead's agent id as its anchor and id, so ids saved against the old roles that
// kept their lead (agent-operations-lead, benjaire-product-lab, atlas-release-manager,
// atlas-health-monitor) still resolve. Agents join a team through `agents` below; an automation
// follows its `owned_by` agent, so it has exactly one owner. Grouping lives in code, so a registry
// refresh or sheet sync cannot undo it. The names keep "role" for the code that already reads them.

export interface EssentialRole {
  id: string;
  name: string;
  purpose: string;
  /** Existing agent ids in this team, lead (the team's stable identity) first. */
  agents: string[];
  /** Catalog entries that run inside the anchor agent as its skills (the Product Lab research steps).
   *  They belong to the team but are not agents of their own: never counted or drawn as agents. */
  skills?: string[];
}

export const ESSENTIAL_ROLES: EssentialRole[] = [
  { id: "agent-operations-lead", name: "Atlas Command Center", purpose: "Turns Khaneil's goals into plans, delegates them to team leads and consolidates the results.", agents: ["agent-operations-lead"] },
  { id: "career-studio-lead", name: "Personal & Career", purpose: "Career opportunities, professional development, professional brand and the personal website.", agents: ["career-studio-lead", "development-hub-lead", "github-profile-manager", "site-builder"] },
  { id: "commerce-operations-manager", name: "Business Operations", purpose: "Benjaire revenue, business performance, client relations and commerce.", agents: ["commerce-operations-manager", "benjaire-ops-monitor", "benjaire-inquiry-manager", "benjaire-shop-manager"] },
  { id: "benjaire-product-lab", name: "Product & Growth", purpose: "Product discovery and validation, competitor and market research.", agents: ["benjaire-product-lab", "market-research"], skills: ["benjaire-product-lab-research", "benjaire-product-lab-competitors", "benjaire-product-lab-customers", "benjaire-product-lab-scoring", "benjaire-product-lab-brief"] },
  { id: "atlas-release-manager", name: "Engineering & Release", purpose: "Repository intelligence, code quality, CI, releases, production operations and documentation.", agents: ["atlas-release-manager", "repo-intelligence", "atlas-engineering-review", "documentation-lead"] },
  { id: "atlas-health-monitor", name: "Reliability & Security", purpose: "Service and agent health, workflow failures, incidents and security findings.", agents: ["atlas-health-monitor", "soc-detection-lead"] },
  { id: "trade-desk", name: "Financial Intelligence", purpose: "Personal and business financial visibility. Read-only or recommend-only; every trade or transfer needs Khaneil.", agents: ["trade-desk"] },
];

type Item = Pick<Agent, "id" | "status" | "ownedBy" | "trigger" | "registry">;

/** Skill id -> the agent it runs inside. */
export const SKILL_OF: ReadonlyMap<string, string> = new Map(ESSENTIAL_ROLES.flatMap((r) => (r.skills ?? []).map((id) => [id, r.agents[0]] as const)));
export const isSkill = (a: Pick<Agent, "id">) => SKILL_OF.has(a.id);

export const isArchived = (a: Pick<Agent, "status">) => a.status === "retired";
/** Paused, draft or planned: listed apart so a role never looks busier than it is. */
export const isInactive = (a: Item) => !isArchived(a) && (a.status === "paused" || a.registry?.classification?.type === "F" || /\bdraft\b|until it is published/i.test(a.trigger ?? ""));

/** Idle: current and switched on, but with no work running right now. Still counted as active. */
export const isIdle = (a: Pick<Agent, "status">) => a.status === "idle";

/** What one catalog entry is. The catalog holds every entry ever registered, so its length is never
 *  the number of agents: skills run inside an agent, automations are workflows, retired entries are
 *  history (ATLAS-AUDIT-001, 2026-12-19: "105 agents" was the whole catalog). */
export type WorkforceClass = "agent" | "planned" | "skill" | "automation" | "retired";
type Classified = Pick<Agent, "id" | "status" | "registry">;

export function workforceClass(a: Classified): WorkforceClass {
  if (isArchived(a)) return "retired";
  if (isSkill(a)) return "skill";
  if (!isAiAgent(a)) return "automation";
  return a.registry?.classification?.type === "F" ? "planned" : "agent";
}

/** The professional AI agents: current AI and planned agents, without the skills that run inside
 *  them. Every count of "agents" reads this, so the tabs and the Context Bridge agree. */
export function professionalAgents<T extends Classified>(items: T[]): T[] {
  return items.filter((a) => { const c = workforceClass(a); return c === "agent" || c === "planned"; });
}

export interface WorkforceCounts {
  /** Every catalog entry, retired ones included. Not a number of agents. */
  catalogEntries: number;
  professionalAgents: { total: number; active: number; idle: number; paused: number; attention: number; planned: number };
  skills: number;
  automations: number;
  retired: number;
}

/** Counts read from the catalog at the moment of the call; no number is fixed in code. */
export function workforceCounts(items: Classified[]): WorkforceCounts {
  const pro = professionalAgents(items);
  const by = (s: string) => pro.filter((a) => a.status === s).length;
  const cls = items.map(workforceClass);
  const n = (c: WorkforceClass) => cls.filter((x) => x === c).length;
  return {
    catalogEntries: items.length,
    professionalAgents: { total: pro.length, active: by("active"), idle: pro.filter(isIdle).length, paused: by("paused"), attention: by("attention"), planned: n("planned") },
    skills: n("skill"),
    automations: n("automation"),
    retired: n("retired"),
  };
}

/**
 * The one "agents and automations" figure every count tile shows (ATLAS-UX-002): current
 * professional AI agents plus current automations, from workforceCounts. Skills (they run inside an
 * agent) and retired entries are named in the label but never added to the total.
 */
export function workforceSummary(items: Classified[]): { total: number; label: string } {
  const w = workforceCounts(items);
  const extra = [w.skills ? `${w.skills} ${w.skills === 1 ? "skill" : "skills"} inside agents` : "", w.retired ? `${w.retired} retired not counted` : ""].filter(Boolean);
  return { total: w.professionalAgents.total + w.automations, label: [residentsLabel(w.professionalAgents.total, w.automations), ...extra].join(" · ") };
}

/** Role id for each catalog entry; entries with no role (archived ones included) are absent. */
export function roleOf(items: Item[]): Map<string, string> {
  const byAgent = new Map(ESSENTIAL_ROLES.flatMap((r) => [...r.agents, ...(r.skills ?? [])].map((id) => [id, r.id] as const)));
  const out = new Map<string, string>();
  for (const a of items) {
    const role = isAiAgent(a) ? byAgent.get(a.id) : a.ownedBy ? byAgent.get(a.ownedBy) : undefined;
    if (role && !isArchived(a)) out.set(a.id, role);
  }
  return out;
}

export interface RoleDirectory {
  /** Current entries per role id, in catalog order. */
  members: Map<string, string[]>;
  inactive: string[];
  archived: string[];
  /** Current entries no role claims: shown as "No owning role" so the gap is visible. */
  unassigned: string[];
  /** aiAgents leaves out skills (see EssentialRole.skills); they are counted apart. */
  counts: { roles: number; automations: number; aiAgents: number; skills: number; inactive: number; archived: number };
}

/** Splits every entry into exactly one place: a role, Inactive, Archived or Unassigned. */
export function roleDirectory(items: Item[]): RoleDirectory {
  const roles = roleOf(items);
  const members = new Map(ESSENTIAL_ROLES.map((r) => [r.id, [] as string[]]));
  const out: RoleDirectory = { members, inactive: [], archived: [], unassigned: [], counts: { roles: ESSENTIAL_ROLES.length, automations: 0, aiAgents: 0, skills: 0, inactive: 0, archived: 0 } };
  for (const a of items) {
    if (isArchived(a)) out.archived.push(a.id);
    else if (isInactive(a)) out.inactive.push(a.id);
    else if (roles.has(a.id)) members.get(roles.get(a.id)!)!.push(a.id);
    else out.unassigned.push(a.id);
    if (!isArchived(a)) out.counts[isSkill(a) ? "skills" : isAiAgent(a) ? "aiAgents" : "automations"]++;
  }
  out.counts.inactive = out.inactive.length;
  out.counts.archived = out.archived.length;
  return out;
}

/** How a member is labelled: a deterministic workflow is always an Automation. */
export function memberKind(a: Pick<Agent, "runtime" | "registry">): "AI runtime" | "Coordinates automations" | "Planned" | "Automation" {
  if (!isAiAgent(a)) return "Automation";
  if (a.registry?.classification?.type === "F") return "Planned";
  return worksThroughAutomations(a) ? "Coordinates automations" : "AI runtime";
}

const STALE_MS = 35 * 864e5;
export interface Activity { verified: number; failing: number; unknown: number; stale: number; noEvidence: number }

/** Activity from observed runs only. An enabled schedule alone counts as no evidence. */
export function roleActivity(entries: { operational: Operational; lastVerifiedAt: string | null }[], now = Date.now()): Activity {
  const act: Activity = { verified: 0, failing: 0, unknown: 0, stale: 0, noEvidence: 0 };
  for (const e of entries) {
    if (e.operational === "failing") act.failing++;
    else if (e.operational === "unknown") act.unknown++;
    else if (e.operational !== "verified") act.noEvidence++;
    else if (e.lastVerifiedAt && now - Date.parse(e.lastVerifiedAt) > STALE_MS) act.stale++;
    else act.verified++;
  }
  return act;
}

/** The team an agent belongs to (by agent or skill id), or undefined. */
export const teamOf = (agentId: string): EssentialRole | undefined =>
  ESSENTIAL_ROLES.find((r) => r.agents.includes(agentId) || (r.skills ?? []).includes(agentId));

/** The Chief of Staff every team lead reports to; Yusuf reports to Khaneil. */
export const CHIEF_OF_STAFF = "agent-operations-lead";

/**
 * Who an agent reports to: a team member to its team lead, a team lead to the Chief of Staff, and the
 * Chief of Staff to Khaneil ("owner"). null for an id in no team. Derived from the teams, never stored.
 */
export function reportsTo(agentId: string): string | null {
  const t = teamOf(agentId);
  if (!t) return null;
  if (t.agents[0] !== agentId) return t.agents[0];
  return agentId === CHIEF_OF_STAFF ? "owner" : CHIEF_OF_STAFF;
}
