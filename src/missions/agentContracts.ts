import { teamOf } from "../catalog/essentialRoles";
import { BENJAIRE_OBJECTIVES } from "../business/objectives";
import { isArchived, isSkill } from "../catalog/essentialRoles";
import { isAiAgent } from "../catalog/roles";
import type { Agent } from "../catalog/types";
import type { ContractPlay, IntelligenceLevel, MissionContract } from "../registry/types";
import { parseCron } from "../routine/cron";
import { PROGRAMS } from "../strategy/programs";
import { LIFE_STRATEGY_SEEDS } from "../strategy/seeds";
import { SENSITIVE_CATEGORIES } from "../tasks/types";
import { department, WORK_KINDS } from "./departments";

// Agent Mission Contracts (Khaneil, 2026-12-06): each AI agent's catalog `registry.contract` gives the
// 12 parts of its mission (purpose, objectives served and owned, capabilities by intelligence level,
// plays, inputs, deliverables, outcome KPIs, verification, collaboration, authority, budget), so the
// chain Goal → Objective → Agent → Play → Run → Deliverable → Verified outcome → Learning can be
// followed. A run is never an outcome: KPIs read goal_measurements, Khaneil's confirmation, accepted
// mission deliverables or run_feedback verdicts, and plays say whether they are verified by a
// recorded run, configured but unproven, simulated in the app, or only planned.
//
// The objective registry is atlas.goals (codes from the Life Strategy seeds, the Benjaire objectives
// and OBJ-### objectives saved from Mission Control); this file adds no second list of goals. A
// contract grants nothing: permissions, autonomy and approvals stay where the catalog and the
// approvals table already keep them. This is the cross-check the manifest parser can't do alone,
// because it needs the whole catalog. Design: project doc "Atlas Agent Purpose Audit and Mission
// Contracts" (2026-12-06).

/** Objectives saved from Mission Control (Atlas Intelligence 2.0, src/objectives/persist.ts). */
const OBJECTIVE_CODE = /^OBJ-[0-9]{3}$/;

/** Every goal code a contract may serve: the strategy seeds and the Benjaire objectives. */
export const KNOWN_GOAL_CODES: ReadonlySet<string> = new Set([
  ...LIFE_STRATEGY_SEEDS.map((s) => s.code),
  ...BENJAIRE_OBJECTIVES.map((o) => o.id),
]);

export const isKnownGoalCode = (code: string) => KNOWN_GOAL_CODES.has(code) || OBJECTIVE_CODE.test(code);

/** Monthly AI spend Khaneil set for all agents together (2026-12-06, matching the Anthropic organization limit
 *  he is raising to $40). The contracts' monthly caps must add up to no more than this. */
export const ALL_AGENTS_MONTHLY_CAP_USD = 40;

/** The orchestration automations that act as agents (Atlas Executive, Engineer, QA): they carry their own
 *  contract although the catalog files them as automations owned by an agent. */
export const ORCHESTRATION_AGENT_IDS: readonly string[] = ["atlas-executive", "atlas-engineer", "atlas-qa"];

/** The agents a contract is required for: AI agents in use (not Product Lab skills or retired ones) and
 *  the orchestration agents. */
export const needsContract = (a: Agent) =>
  !isArchived(a) && ((isAiAgent(a) && !isSkill(a)) || ORCHESTRATION_AGENT_IDS.includes(a.id));

/** Levels that act in the world; a goal owner needs at least one such play that is built. */
const ACTING: readonly IntelligenceLevel[] = ["execute", "adapt"];

export const contractOf = (a: Pick<Agent, "registry">): MissionContract | undefined => a.registry?.contract;

/** Who is accountable for each seeded goal today (atlas.goals owner_agent_id comes from these). */
export function goalOwners(): Map<string, string> {
  const out = new Map<string, string>();
  for (const s of LIFE_STRATEGY_SEEDS) if (s.ownerAgentId) out.set(s.code, s.ownerAgentId);
  return out;
}

/** Contract problems across the whole catalog, in plain words. Empty means every contract holds. */
export function agentContractProblems(agents: readonly Agent[]): string[] {
  const out: string[] = [];
  const byId = new Map(agents.map((a) => [a.id, a]));

  for (const a of agents) {
    const c = contractOf(a);
    if (!c) {
      if (needsContract(a)) out.push(`${a.id}: has no mission contract.`);
      continue;
    }
    if (!needsContract(a)) out.push(`${a.id}: only AI agents in use carry a mission contract.`);
    out.push(...contractProblems(a, c, byId));
  }

  // Ownership mirrors atlas.goals exactly: a contract records today's owner and never moves a goal.
  const owners = goalOwners();
  for (const [code, owner] of owners) {
    const agent = byId.get(owner);
    if (!agent) out.push(`${code}: owner ${owner} isn't in the catalog.`);
    else if (!contractOf(agent)?.owns.includes(code)) out.push(`${code}: owner ${owner}'s contract doesn't own it.`);
  }
  for (const a of agents)
    for (const code of contractOf(a)?.owns ?? [])
      if (owners.has(code) && owners.get(code) !== a.id) out.push(`${a.id}: owns ${code}, but atlas.goals names ${owners.get(code)}.`);

  // Every automation an agent owns is classified once, by its owner.
  for (const item of agents) {
    if (!item.ownedBy || isArchived(item)) continue;
    const owner = byId.get(item.ownedBy);
    const c = owner && contractOf(owner);
    if (c && !c.automations[item.id]) out.push(`${owner.id}: automation ${item.id} has no intelligence level.`);
  }

  for (const loop of handoffLoops(agents)) out.push(`Handoffs loop: ${loop.join(" -> ")}.`);

  for (const p of PROGRAMS)
    for (const code of p.goals) if (!isKnownGoalCode(code)) out.push(`${p.name}: ${code} isn't a known goal code.`);
  const total = agents.reduce((sum, a) => sum + (contractOf(a)?.budget.monthlyCapUsd ?? 0), 0);
  if (total > ALL_AGENTS_MONTHLY_CAP_USD) out.push(`Contract caps add up to $${total} a month, over the $${ALL_AGENTS_MONTHLY_CAP_USD} Khaneil set for all agents.`);
  return out;
}

function contractProblems(a: Agent, c: MissionContract, byId: ReadonlyMap<string, Agent>): string[] {
  const out: string[] = [];
  const at = (s: string) => out.push(`${a.id}: ${s}`);

  if (c.serves.length === 0) at("serves no objective.");
  for (const code of c.serves) if (!isKnownGoalCode(code)) at(`serves ${code}, which isn't a known goal code.`);
  for (const code of c.owns) if (!c.serves.includes(code)) at(`owns ${code} but doesn't serve it.`);
  if (c.accountableTo !== "Khaneil") at("is accountable to Khaneil.");
  if (c.plays.length === 0) at("has no play.");
  if (c.kpis.length === 0) at("has no outcome KPI.");
  for (const k of c.kpis) if (!c.serves.includes(k.goal)) at(`KPI "${k.name}" is for ${k.goal}, which the contract doesn't serve.`);
  for (const code of c.owns)
    if (!c.kpis.some((k) => k.goal === code)) at(`owns ${code} but has no outcome KPI for it.`);

  for (const id of Object.keys(c.automations)) {
    if (id === a.id) continue;
    const item = byId.get(id);
    if (!item) at(`classifies ${id}, which isn't in the catalog.`);
    else if (item.ownedBy !== a.id) at(`classifies ${id}, which ${a.id} doesn't own.`);
  }

  const ceiling = a.registry?.governance?.autonomy;
  if (ceiling !== undefined && c.authority.autonomy > ceiling)
    at(`authority autonomy ${c.authority.autonomy} is above its governance level ${ceiling}.`);
  for (const k of c.authority.approvals)
    if (!(SENSITIVE_CATEGORIES as readonly string[]).includes(k)) at(`approval ${k} isn't a sensitive category.`);
  for (const id of c.collaborates) {
    const other = byId.get(id);
    if (!other) at(`collaborates with ${id}, which isn't in the catalog.`);
    else if (!needsContract(other)) at(`collaborates with ${id}, which isn't an AI agent in use.`);
    else if (id === a.id) at("collaborates with itself.");
  }

  for (const p of c.plays) out.push(...playProblems(a, c, p, byId));
  return out;
}

function playProblems(a: Agent, c: MissionContract, p: ContractPlay, byId: ReadonlyMap<string, Agent>): string[] {
  const out: string[] = [];
  const at = (s: string) => out.push(`${a.id} play ${p.key}: ${s}`);

  if (p.serves.length === 0) at("serves no objective.");
  for (const code of p.serves) if (!c.serves.includes(code)) at(`serves ${code}, which the contract doesn't.`);
  if (p.measures && !c.serves.includes(p.measures)) at(`measures ${p.measures}, which the contract doesn't serve.`);

  if (p.trigger === "schedule") {
    if (!p.cadence || !parseCron(p.cadence)) at(`cadence ${p.cadence ?? "(none)"} isn't a cron schedule.`);
  } else if (p.cadence) at("only a scheduled play has a cadence.");

  const built = p.evidence.state !== "planned";
  for (const id of p.runs) {
    if (id === a.id) continue;
    const item = byId.get(id);
    if (!item) at(`runs ${id}, which isn't in the catalog.`);
    else if (item.ownedBy !== a.id) at(`runs ${id}, which ${a.id} doesn't own.`);
    else if (built && isArchived(item)) at(`runs ${id}, which is retired.`);
    if (item && !c.automations[id]) at(`runs ${id}, which the contract doesn't classify.`);
  }
  if (p.evidence.state === "verified" && p.runs.length === 0) at("is verified but names no automation whose runs prove it.");
  if (p.evidence.state === "configured" && p.runs.length === 0 && !p.workKind) at("is configured but names nothing that runs it.");
  if (p.evidence.state === "simulated" && p.runs.length > 0) at("is simulated, so it can't name automations as if they ran it.");

  if (p.verify.by === a.id) at("is verified by its own agent; verification is independent.");
  else if (p.verify.by !== "khaneil" && !(byId.get(p.verify.by) && needsContract(byId.get(p.verify.by)!)))
    at(`is verified by ${p.verify.by}, which is neither khaneil nor an agent in use.`);

  if (p.workKind) {
    const w = WORK_KINDS.find((k) => k.id === p.workKind);
    if (!w) at(`work kind ${p.workKind} isn't a mission work kind.`);
    else if (w.lead !== a.id && department(w.department)?.team !== teamOf(a.id)?.id)
      at(`work kind ${p.workKind} belongs to another department.`);
  }

  for (const h of p.handsTo ?? []) {
    const [to, key] = h.split("/");
    const target = byId.get(to);
    const tc = target && contractOf(target);
    if (!tc) at(`hands to ${h}, but ${to} has no mission contract.`);
    else if (!tc.plays.some((q) => q.key === key)) at(`hands to ${h}, but ${to} has no play ${key}.`);
    else if (to === a.id && key === p.key) at("hands to itself.");
    else if (to !== a.id && !c.collaborates.includes(to)) at(`hands to ${to}, which it doesn't list as a collaborator.`);
  }

  if (p.deliverable.format === "measurement" && p.deliverable.home !== "goal_measurements")
    at("a measurement is filed in goal_measurements.");
  if (p.deliverable.home === "goal_measurements" && !p.measures) at("files a measurement but names no goal it measures.");
  return out;
}

/** The play a recorded run belongs to, when exactly one contract play runs that automation.
 *  Ambiguous or unknown runs return null: a run is never attributed by guess. */
export function playForAutomation(agents: readonly Agent[], automationId: string): { agentId: string; play: ContractPlay } | null {
  const hits: { agentId: string; play: ContractPlay }[] = [];
  for (const a of agents)
    for (const p of contractOf(a)?.plays ?? []) if (p.runs.includes(automationId)) hits.push({ agentId: a.id, play: p });
  if (hits.length === 1) return hits[0];
  // An orchestration agent's own runs belong to its own contract, not to the owner who plans with it.
  const own = hits.filter((h) => h.agentId === automationId);
  return own.length === 1 ? own[0] : null;
}

/** Goal owners with no built play that acts (execute or adapt): they watch and explain but can't move
 *  their own goal yet. A finding for Khaneil, not a failure. */
export function ownersWithoutExecution(agents: readonly Agent[]): { agentId: string; owns: string[] }[] {
  return agents.flatMap((a) => {
    const c = contractOf(a);
    if (!c || c.owns.length === 0) return [];
    const acts = c.plays.some((p) => ACTING.includes(p.level) && p.evidence.state !== "planned" && p.evidence.state !== "simulated");
    return acts ? [] : [{ agentId: a.id, owns: c.owns }];
  });
}

/** How many owned automations sit at each intelligence level, across every contract. */
export function intelligenceMix(agents: readonly Agent[]): Record<IntelligenceLevel, number> {
  const out: Record<IntelligenceLevel, number> = { observe: 0, understand: 0, decide: 0, execute: 0, adapt: 0 };
  for (const a of agents)
    for (const [id, lvl] of Object.entries(contractOf(a)?.automations ?? {})) if (id !== a.id) out[lvl]++;
  return out;
}

/** The single goal a run of this automation moves, or null when its play serves several or none. */
export function goalForAutomation(agents: readonly Agent[], automationId: string): string | null {
  const hit = playForAutomation(agents, automationId);
  return hit && hit.play.serves.length === 1 ? hit.play.serves[0] : null;
}

/** Agents whose contract serves a goal code, for team selection (goal engine teamFor, optional input). */
export function agentsServing(agents: readonly Agent[], code: string): string[] {
  return agents.filter((a) => contractOf(a)?.serves.includes(code)).map((a) => a.id);
}

/** "agent/play" for a play. */
export const playRef = (agentId: string, key: string) => `${agentId}/${key}`;

/** Every handoff from one play to the next, as "agent/play" pairs. */
export function handoffEdges(agents: readonly Agent[]): [string, string][] {
  return agents.flatMap((a) => (contractOf(a)?.plays ?? []).flatMap((p) => (p.handsTo ?? []).map((h): [string, string] => [playRef(a.id, p.key), h])));
}

/** Chains of handoffs that come back to where they started (a run would queue work forever). */
export function handoffLoops(agents: readonly Agent[]): string[][] {
  const next = new Map<string, string[]>();
  for (const [from, to] of handoffEdges(agents)) next.set(from, [...(next.get(from) ?? []), to]);
  const loops: string[][] = [];
  const done = new Set<string>();
  const walk = (at: string, path: string[]) => {
    const i = path.indexOf(at);
    if (i >= 0) return void loops.push([...path.slice(i), at]);
    if (done.has(at)) return;
    for (const n of next.get(at) ?? []) walk(n, [...path, at]);
    done.add(at);
  };
  for (const start of [...next.keys()].sort()) walk(start, []);
  return loops;
}
