import { hashOf } from "../routine/routine";
import { terms } from "../intelligence/retrieval";
import { accessDenied, itemFingerprint, itemTerms, quarantined, transferable } from "./knowledge";
import type { CityLocation, EncounterEvent, GoalRef, IntelligenceLevel, IntelligenceParticipant, InteractionType, KnowledgeItem, KnowledgeTransfer, TriggerKind } from "./types";

/**
 * The relevance gate: before any session, decide from fixed rules whether these agents have anything worth
 * exchanging. Most encounters end here at Level 0 (they just socialize), and nothing is retrieved twice or sent to a
 * model unless the knowledge involved is new, authorized and fits together.
 */

export interface RelevanceInput {
  event: EncounterEvent;
  participants: ReadonlyMap<string, IntelligenceParticipant>;
  knowledge: readonly KnowledgeItem[];
  goals: readonly GoalRef[];
  /** Fingerprints each agent already holds (learned or contributed), so relayed copies never count as new. */
  known: Readonly<Record<string, readonly string[]>>;
  crossDepartment: boolean;
  opportunityDiscovery: boolean;
  /** Highest level the policy allows right now (policy.ts levelCeiling). */
  ceiling: IntelligenceLevel;
}

export interface BlockedItem {
  itemId: string;
  to: string;
  reason: string;
}

export interface Assessment {
  level: IntelligenceLevel;
  /** Level the knowledge alone would justify, before the policy ceiling. */
  wanted: IntelligenceLevel;
  score: number;
  type: InteractionType;
  objective: string;
  reasons: string[];
  /** Agents taking part (busy ones are left out). */
  present: string[];
  transfers: KnowledgeTransfer[];
  /** Items each agent contributes, verified and authorized for at least one other participant. */
  pool: KnowledgeItem[];
  blocked: BlockedItem[];
  /** Unverified items that could matter: shown as leads needing validation, never transferred. */
  leads: string[];
  goals: string[];
  departments: string[];
  fingerprint: string;
}

const firstName = (p: IntelligenceParticipant | undefined, id: string) => (p?.name ?? id).split(" ")[0];

/** How well an item fits an agent: its expertise words and its goals' keywords. */
export function fit(item: KnowledgeItem, to: IntelligenceParticipant, goals: readonly GoalRef[]): number {
  const words = itemTerms(item);
  const expertise = new Set(to.expertise.flatMap((e) => terms(e)));
  let n = 0;
  for (const w of words) if (expertise.has(w)) n++;
  for (const g of goals) if (to.goalAreas.includes(g.area) && (item.goals.includes(g.id) || g.keywords.some((k) => terms(k).every((t) => words.has(t))))) n += 2;
  return n;
}

/** Goals an item serves: listed on it, or all its goal's keywords appear in it. */
export function goalsOf(item: KnowledgeItem, goals: readonly GoalRef[]): GoalRef[] {
  const words = itemTerms(item);
  return goals.filter((g) => item.goals.includes(g.id) || g.keywords.some((k) => terms(k).every((t) => words.has(t))));
}

const LOCATION_TYPE: Record<CityLocation, InteractionType> = {
  cafe: "knowledge_sharing",
  commons: "problem_solving",
  marketplace: "opportunity_discovery",
  marina: "strategic_discussion",
  residence: "lessons_learned",
  arena: "research_discussion",
  office: "technical_collaboration",
  anywhere: "knowledge_sharing",
};
const TRIGGER_TYPE: Partial<Record<TriggerKind, InteractionType>> = { problem: "problem_solving", opportunity: "opportunity_discovery", review: "peer_review", work_completed: "knowledge_sharing", discovery: "research_discussion" };

export function interactionFor(event: EncounterEvent, crossDept: boolean, sharedGoal: boolean): InteractionType {
  const t = TRIGGER_TYPE[event.kind];
  if (t) return t;
  // Location is a hint, not a rule: knowledge from different departments serving one goal is an opportunity anywhere.
  if (crossDept && sharedGoal && event.location !== "residence") return "opportunity_discovery";
  return LOCATION_TYPE[event.location];
}

export function assess(input: RelevanceInput): Assessment {
  const { event, participants, knowledge, goals, known } = input;
  const reasons: string[] = [];
  const present = event.participants.filter((id) => {
    const p = participants.get(id);
    if (!p) {
      reasons.push(`${id} is not a known agent`);
      return false;
    }
    if (p.busy) reasons.push(`${firstName(p, id)} has real work assigned, so stays out`);
    return !p.busy;
  });
  const base = { present, transfers: [] as KnowledgeTransfer[], pool: [] as KnowledgeItem[], blocked: [] as BlockedItem[], leads: [] as string[], goals: [] as string[], departments: [] as string[] };
  const nothing = (why: string): Assessment => ({
    ...base,
    level: 0,
    wanted: 0,
    score: 0,
    type: "knowledge_sharing",
    objective: "Social time",
    reasons: [...reasons, why],
    fingerprint: `s${hashOf(`${[...present].sort().join("|")}:social`).toString(36)}`,
  });
  if (event.fromSession) return nothing("Raised by another session: sessions never start sessions");
  if (present.length < 2) return nothing("Fewer than two agents free to take part");

  const transfers: KnowledgeTransfer[] = [];
  const blocked: BlockedItem[] = [];
  const pool = new Map<string, KnowledgeItem>();
  const leads = new Set<string>();
  const unknown = (agent: string, fp: string) => !(known[agent] ?? []).includes(fp);
  for (const giver of present) {
    const mine = knowledge.filter((k) => k.originAgent === giver && !k.retiredAt);
    for (const item of mine) {
      const fp = itemFingerprint(item);
      const q = quarantined(item);
      for (const to of present) {
        if (to === giver) continue;
        const receiver = participants.get(to)!;
        if (q) {
          blocked.push({ itemId: item.id, to, reason: q });
          continue;
        }
        const denied = accessDenied(item, receiver, { crossDepartment: input.crossDepartment });
        if (denied) {
          blocked.push({ itemId: item.id, to, reason: denied });
          continue;
        }
        if (fit(item, receiver, goals) === 0) continue;
        if (!transferable(item)) {
          leads.add(item.id);
          continue;
        }
        pool.set(item.id, item);
        if (!unknown(to, fp)) continue;
        transfers.push({ itemId: item.id, from: giver, to, fingerprint: fp, claim: item.claim, title: item.title });
      }
    }
  }

  const items = [...pool.values()];
  const departments = [...new Set(items.map((i) => i.department).filter((d): d is NonNullable<typeof d> => !!d))];
  const goalHits = new Map<string, Set<string>>();
  for (const i of items) for (const g of goalsOf(i, goals)) goalHits.set(g.id, new Set([...(goalHits.get(g.id) ?? []), i.originAgent]));
  const sharedGoals = [...goalHits].filter(([, who]) => who.size >= 2).map(([id]) => id);
  const anyGoals = [...goalHits.keys()];

  // Leads alone never start a session: they wait for verification instead of going round as talk.
  if (!transfers.length) {
    const why = items.length ? "Everything relevant is already known to the others (no new knowledge)" : "No authorized, relevant verified knowledge to exchange";
    return { ...nothing(leads.size ? `${why}; ${leads.size} unverified lead${leads.size === 1 ? "" : "s"} await verification` : why), blocked, leads: [...leads] };
  }

  const crossDept = departments.length >= 2;
  const complementary = new Set(present.map((id) => participants.get(id)!.department)).size >= 2;
  const problem = event.kind === "problem";
  const score = Math.round(
    (0.35 * Math.min(1, transfers.length / 3) + 0.2 * (complementary ? 1 : 0) + 0.2 * (sharedGoals.length ? 1 : anyGoals.length ? 0.5 : 0) + 0.15 * (problem ? 1 : 0) + 0.1 * (crossDept ? 1 : 0)) * 100,
  ) / 100;

  let wanted: IntelligenceLevel = 1;
  reasons.push(`${transfers.length} verified finding${transfers.length === 1 ? "" : "s"} the others don't have yet`);
  if (leads.size) reasons.push(`${leads.size} unverified lead${leads.size === 1 ? "" : "s"}: listed for validation, not shared as fact`);
  if (complementary) reasons.push("Complementary expertise from different departments");
  if (sharedGoals.length) reasons.push(`Serves a shared goal (${sharedGoals.length})`);
  if (input.opportunityDiscovery && crossDept && sharedGoals.length && score >= 0.6) wanted = 2;
  if (wanted === 2 && present.length >= 3 && (problem || event.kind === "opportunity" || event.kind === "review") && score >= 0.85) wanted = 3;
  const level = Math.min(wanted, input.ceiling) as IntelligenceLevel;
  if (level < wanted) reasons.push(`Level ${wanted} would fit, but the policy allows up to ${input.ceiling}${input.ceiling < 2 ? " (model levels are off)" : ""}`);

  const type = interactionFor(event, crossDept, sharedGoals.length > 0);
  const names = present.map((id) => firstName(participants.get(id), id));
  const objective = level === 0 ? "Social time" : `Share verified findings between ${names.join(", ")}${sharedGoals.length ? " toward a shared goal" : ""}`;
  const fingerprint = `s${hashOf(`${[...present].sort().join("|")}:${[...new Set(transfers.map((t) => t.fingerprint))].sort().join(",")}:${[...leads].sort().join(",")}`).toString(36)}`;
  return { present, transfers, pool: items, blocked, leads: [...leads], goals: sharedGoals.length ? sharedGoals : anyGoals, departments, level, wanted, score, type, objective, reasons, fingerprint };
}
