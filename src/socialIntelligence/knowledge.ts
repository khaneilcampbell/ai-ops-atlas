import { hashOf } from "../routine/routine";
import { injectionIn, secretIn } from "../intelligence/guard";
import { terms } from "../intelligence/retrieval";
import type { MemoryRow } from "../data/memory";
import type { IntelligenceParticipant, KnowledgeItem, SourceRef } from "./types";

/**
 * Permission-aware knowledge: who may see an item, whether it may move at all, and how to tell new knowledge from
 * the same knowledge going round again. Everything is a fixed rule over the item's fields.
 */

/** Why an item may not be handed to this agent, or null when it may. */
export function accessDenied(item: KnowledgeItem, to: IntelligenceParticipant, opts: { crossDepartment: boolean }): string | null {
  if (item.retiredAt) return "Revoked or retired";
  if (item.sensitivity === "restricted") return "Restricted: never shared with agents";
  if (!to.clearance.includes(item.sensitivity)) return `${to.name} is not cleared for ${item.sensitivity} knowledge`;
  if (item.ownerOnly && item.ownerOnly !== to.id) return "Private to the agent that owns it";
  if (!to.areas.includes(item.area)) return `${to.name} has no access to the ${item.area} area`;
  if (!opts.crossDepartment && item.department && to.department && item.department !== to.department) return "Cross-department sharing is off";
  // Private knowledge stays inside its department even when cross-department sharing is on.
  if (item.sensitivity === "private" && item.department && item.department !== to.department) return "Private knowledge stays in its department";
  return null;
}

/** Why an item must never move through a social exchange, or null. Checked on every hop, not only when stored. */
export function quarantined(item: KnowledgeItem): string | null {
  const text = `${item.title}\n${item.summary}`;
  const secret = secretIn(text);
  if (secret) return `Holds ${secret}`;
  const injection = injectionIn(text);
  if (injection) return injection;
  if (item.verification === "disputed") return "Disputed";
  return null;
}

/** Can it move at Level 1? Only verified facts and observations with at least one source; everything else is a lead. */
export function transferable(item: KnowledgeItem): boolean {
  return item.verification === "verified" && (item.claim === "fact" || item.claim === "observation") && item.sources.length > 0;
}

/**
 * The same knowledge has the same fingerprint, however it is worded around the edges: sorted distinct terms of the
 * title and summary. A relayed copy of an item therefore never counts as new knowledge.
 */
export function fingerprintOf(title: string, summary: string): string {
  const words = [...new Set(terms(`${title} ${summary}`))].sort();
  return `k${hashOf(words.join(" ")).toString(36)}`;
}
export const itemFingerprint = (i: KnowledgeItem) => fingerprintOf(i.title, i.summary);

/** Fixed-rule confidence: verification, how many sources, and age against the review date. */
export function confidenceOf(i: Pick<KnowledgeItem, "verification" | "sources" | "claim" | "reviewAt">, now: number): number {
  if (i.verification === "disputed" || i.claim === "simulated") return 0;
  let c = i.verification === "verified" ? 0.6 : 0.25;
  c += Math.min(i.sources.length, 3) * 0.1;
  if (i.claim === "hypothesis") c = Math.min(c, 0.4);
  if (i.reviewAt && now > i.reviewAt) c -= 0.15;
  return Math.max(0, Math.min(1, Math.round(c * 100) / 100));
}

const SOURCE_KINDS = new Set<SourceRef["kind"]>(["run", "task", "decision", "document", "repository", "library", "external", "session"]);

/** Columns migration 0003 has that the memory API's MemoryRow leaves out, plus the ones 0011 proposes. All optional. */
export type MemoryRowPlus = MemoryRow &
  Partial<{ sensitivity: KnowledgeItem["sensitivity"]; project_id: string | null; goal_id: string | null; retired_at: string | null; claim: string; confidence: number; goals: string[]; related: string[]; department: string | null }>;

const CLAIMS = new Set(["fact", "observation", "hypothesis", "recommendation", "simulated"]);

/** A memory_items row (migration 0003) as a knowledge item. Columns 0011 adds are optional, so this works before it. */
export function fromMemoryRow(r: MemoryRowPlus, now: number): KnowledgeItem {
  const kind = SOURCE_KINDS.has(r.source_kind as SourceRef["kind"]) ? (r.source_kind as SourceRef["kind"]) : "document";
  const claim = (r.claim && CLAIMS.has(r.claim) ? r.claim : r.verification === "verified" ? "fact" : "observation") as KnowledgeItem["claim"];
  const sources: SourceRef[] = [{ kind, ref: r.source_ref, ...(r.source_url ? { url: r.source_url } : {}) }];
  const item: KnowledgeItem = {
    id: r.id,
    title: r.title,
    summary: r.content.slice(0, 600),
    claim,
    confidence: 0,
    verification: r.verification,
    originAgent: r.agent_id ?? r.created_by,
    department: (r.department as KnowledgeItem["department"]) ?? null,
    area: r.area,
    sensitivity: r.sensitivity ?? "internal",
    ownerOnly: r.agent_id,
    sources,
    runId: r.run_id,
    projects: r.project_id ? [r.project_id] : [],
    goals: r.goals ?? (r.goal_id ? [r.goal_id] : []),
    tags: r.tags,
    related: r.related ?? [],
    createdAt: Date.parse(r.created_at),
    updatedAt: Date.parse(r.updated_at),
    reviewAt: r.review_at ? Date.parse(r.review_at) : null,
    retiredAt: r.retired_at ? Date.parse(r.retired_at) : null,
  };
  item.confidence = typeof r.confidence === "number" ? r.confidence : confidenceOf(item, now);
  return item;
}

/** Terms an item is about, for relevance and serendipity. */
export function itemTerms(i: KnowledgeItem): Set<string> {
  return new Set([...terms(`${i.title} ${i.summary}`), ...i.tags.flatMap((t) => terms(t))]);
}
