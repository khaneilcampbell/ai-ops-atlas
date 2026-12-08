import { hashOf } from "../routine/routine";
import type { DepartmentId } from "../missions/types";
import { itemFingerprint, itemTerms } from "./knowledge";
import { goalsOf } from "./relevance";
import type { GoalArea, GoalRef, KnowledgeItem, Opportunity, OpportunityKind, OpportunityScore, OpportunityStatus } from "./types";

/**
 * The Serendipity Engine (level 1, rules only): finds knowledge from different departments that serves the same goal
 * and is about the same thing, and turns the strongest such connection into ONE structured opportunity. Quality over
 * quantity: at most `limit` per pass, only above a fixed score, and never one Atlas has proposed before.
 *
 * Status is about the evidence, not the wording: "evidence_backed" needs at least two verified, sourced items from two
 * departments; anything less is a "hypothesis". Only Khaneil moves an opportunity to "accepted".
 */

/** Words that mean an opportunity would act outside Atlas: higher risk and more of Khaneil's involvement. */
export const CONSEQUENTIAL = /\b(publish|deploy|launch|purchase|buy|pay|payment|email|message|post|trade|invoice|price change|release)\w*/i;

const AREA_KIND: Record<GoalArea, OpportunityKind> = { professional: "career", personal: "workflow", benjaire: "product", atlas: "infrastructure" };

export function kindOf(goal: GoalRef, items: readonly KnowledgeItem[]): OpportunityKind {
  const words = new Set(items.flatMap((i) => [...itemTerms(i)]));
  if (words.has("security") || words.has("vulnerability")) return "security";
  if (words.has("automation") || words.has("workflow")) return goal.area === "atlas" ? "automation" : AREA_KIND[goal.area];
  return AREA_KIND[goal.area];
}

export function scoreOf(goal: GoalRef, items: readonly KnowledgeItem[], departments: number, novel: boolean): OpportunityScore {
  const words = new Set(items.flatMap((i) => [...itemTerms(i)]));
  const kw = goal.keywords.length ? goal.keywords.filter((k) => k.toLowerCase().split(/\s+/).every((w) => words.has(w))).length / goal.keywords.length : 0;
  const alignment = Math.min(1, 0.5 + kw * 0.5);
  const evidence = items.length ? items.reduce((s, i) => s + i.confidence, 0) / items.length : 0;
  const impact = Math.min(1, 0.3 + 0.2 * departments);
  const consequential = items.some((i) => CONSEQUENTIAL.test(`${i.title} ${i.summary}`));
  const risk = consequential ? 0.5 : 0.2;
  const cost = 0.2;
  const feasibility = Math.max(0, 1 - risk * 0.6 - cost * 0.5);
  const novelty = novel ? 1 : 0;
  const humanInvolvement = consequential ? 0.7 : 0.3;
  const total = 0.25 * alignment + 0.25 * evidence + 0.15 * impact + 0.15 * feasibility + 0.1 * novelty + 0.05 * (1 - cost) + 0.05 * (1 - risk);
  const r = (n: number) => Math.round(n * 100) / 100;
  return { alignment: r(alignment), evidence: r(evidence), impact: r(impact), feasibility: r(feasibility), cost, risk, novelty, humanInvolvement, total: r(total) };
}

/** An opportunity is worth showing only at or above this rank, and with evidence at or above EVIDENCE_AT. */
export const SHOW_AT = 0.6;
export const EVIDENCE_AT = 0.5;

export interface SerendipityInput {
  items: readonly KnowledgeItem[];
  goals: readonly GoalRef[];
  /** Fingerprints of opportunities Atlas already has (any status, dismissed included): never proposed again. */
  existing: ReadonlySet<string>;
  names: ReadonlyMap<string, string>;
  sessionId: string | null;
  now: number;
  limit?: number;
}

export function opportunityFingerprint(goalId: string, items: readonly KnowledgeItem[]): string {
  return `o${hashOf(`${goalId}:${items.map(itemFingerprint).sort().join(",")}`).toString(36)}`;
}

export function findOpportunities(input: SerendipityInput): Opportunity[] {
  const { items, goals, existing, names, now } = input;
  const usable = items.filter((i) => i.verification !== "disputed" && i.claim !== "simulated" && !i.retiredAt && i.department);
  const out: Opportunity[] = [];
  for (const goal of goals) {
    const serving = usable.filter((i) => goalsOf(i, [goal]).length);
    const byDept = new Map<DepartmentId, KnowledgeItem[]>();
    for (const i of serving) byDept.set(i.department!, [...(byDept.get(i.department!) ?? []), i]);
    if (byDept.size < 2) continue;
    // The strongest item from each department, best first.
    const picks = [...byDept.values()].map((list) => [...list].sort((a, b) => b.confidence - a.confidence || a.id.localeCompare(b.id))[0]).sort((a, b) => b.confidence - a.confidence || a.id.localeCompare(b.id)).slice(0, 3);
    const fingerprint = opportunityFingerprint(goal.id, picks);
    const novel = !existing.has(fingerprint);
    if (!novel) continue;
    const score = scoreOf(goal, picks, byDept.size, novel);
    if (score.total < SHOW_AT || score.evidence < EVIDENCE_AT) continue;
    const verified = picks.filter((i) => i.verification === "verified" && i.sources.length > 0);
    const status: OpportunityStatus = verified.length >= 2 && new Set(verified.map((i) => i.department)).size >= 2 ? "evidence_backed" : "hypothesis";
    const who = (id: string) => (names.get(id) ?? id).split(" ")[0];
    const contributors = [...new Set(picks.map((i) => i.originAgent))];
    out.push({
      id: `opp-${fingerprint}`,
      fingerprint,
      kind: kindOf(goal, picks),
      title: `Toward "${goal.title}": ${picks.map((i) => `${who(i.originAgent)}'s ${i.title.charAt(0).toLowerCase()}${i.title.slice(1)}`).join(" + ")}`,
      summary: `Findings from ${byDept.size} departments serve the same goal. ${picks.map((i) => `${who(i.originAgent)}: ${i.summary.split(/(?<=\.)\s/)[0]}`).join(" ")}`.slice(0, 600),
      evidence: picks.map((i) => i.id),
      contributors,
      departments: [...byDept.keys()],
      goals: [goal.id],
      status,
      score,
      nextActions: [
        status === "hypothesis" ? "Verify the unverified findings it rests on" : "Review the evidence and accept or dismiss",
        "Approve the proposed task in the Task Center to start the work",
      ],
      sessionId: input.sessionId,
      origin: "rules",
      createdAt: now,
    });
  }
  return out.sort((a, b) => b.score.total - a.score.total || a.id.localeCompare(b.id)).slice(0, input.limit ?? 1);
}
