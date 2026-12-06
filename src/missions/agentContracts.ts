import { BENJAIRE_OBJECTIVES } from "../business/objectives";
import { isArchived, isSkill } from "../catalog/essentialRoles";
import { isAiAgent } from "../catalog/roles";
import type { Agent } from "../catalog/types";
import type { ContractPlay, MissionContract } from "../registry/types";
import { parseCron } from "../routine/cron";
import { LIFE_STRATEGY_SEEDS } from "../strategy/seeds";
import { SENSITIVE_CATEGORIES } from "../tasks/types";
import { department, WORK_KINDS } from "./departments";

// Agent Mission Contracts (Khaneil, 2026-12-06): each AI agent's catalog `registry.contract` says
// which strategic objectives it serves and the recurring plays it runs for them, so the chain
// Strategic Goal → Objective → Agent → Play → Run → Deliverable → Verified outcome can be followed.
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

/** The agents a contract is required for: AI agents in use, not Product Lab skills or retired ones. */
export const needsContract = (a: Agent) => isAiAgent(a) && !isArchived(a) && !isSkill(a);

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

  // The accountable agent of every seeded goal must have a contract that serves it.
  for (const [code, owner] of goalOwners()) {
    const agent = byId.get(owner);
    if (!agent) out.push(`${code}: owner ${owner} isn't in the catalog.`);
    else if (!contractOf(agent)?.serves.includes(code)) out.push(`${code}: owner ${owner}'s contract doesn't serve it.`);
  }
  return out;
}

function contractProblems(a: Agent, c: MissionContract, byId: ReadonlyMap<string, Agent>): string[] {
  const out: string[] = [];
  const at = (s: string) => out.push(`${a.id}: ${s}`);

  if (c.serves.length === 0) at("serves no objective.");
  for (const code of c.serves) if (!isKnownGoalCode(code)) at(`serves ${code}, which isn't a known goal code.`);
  if (c.modes.length === 0) at("names no mode.");
  if (c.plays.length === 0) at("has no play.");

  for (const k of c.approvals)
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

  for (const id of p.runs) {
    if (id === a.id) continue;
    const item = byId.get(id);
    if (!item) at(`runs ${id}, which isn't in the catalog.`);
    else if (item.ownedBy !== a.id) at(`runs ${id}, which ${a.id} doesn't own.`);
    else if (p.state === "live" && isArchived(item)) at(`is live but runs ${id}, which is retired.`);
  }
  if (p.state === "live" && p.runs.length === 0 && !p.workKind) at("is live but names nothing that runs it.");

  if (p.workKind) {
    const w = WORK_KINDS.find((k) => k.id === p.workKind);
    if (!w) at(`work kind ${p.workKind} isn't a mission work kind.`);
    else if (w.lead !== a.id && department(w.department)?.projectId !== a.projectId)
      at(`work kind ${p.workKind} belongs to another department.`);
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
  return hits.length === 1 ? hits[0] : null;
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
