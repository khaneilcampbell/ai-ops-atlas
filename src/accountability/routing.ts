// Who independently reviews a deliverable (Phase 2, section 6). Uses the organization that already
// exists, never a new reviewer agent:
//   professions and functions -> src/organization/staff.ts (STAFF) and functions.ts
//   reporting lines           -> src/catalog/essentialRoles.ts reportsTo()
//   permissions               -> src/intelligence/capabilities.ts (passed in, so this stays pure and
//                                can't widen anything: a reviewer without the grants a live review
//                                needs is still assigned, but marked "can't run live" and escalated)
// Rules: nobody reviews their own work; the accountable manager doesn't double as the only reviewer of
// a deliverable they also authored; no review chain may loop back to the author; with no qualified
// reviewer the review goes to the author's manager, then to Khaneil ("owner").

import { STAFF } from "../organization/staff";

/** What a review looks at. Each lens names the professions qualified to judge it. */
export const LENSES = {
  financial: { label: "Financial assumptions and calculations", professions: ["financial-analyst"] },
  commercial: { label: "Commercial usefulness and mission alignment", professions: ["operations-director", "executive-strategist"] },
  technical: { label: "Technical implementation", professions: ["software-engineer", "quality-engineer", "engineering-manager"] },
  security: { label: "Permissions, risks and security controls", professions: ["security-analyst"] },
  product: { label: "Product requirements and readiness", professions: ["product-manager"] },
  strategic: { label: "Strategic conflicts and consequential decisions", professions: ["executive-strategist"] },
} as const;
export type Lens = keyof typeof LENSES;

/** Deliverable kinds of the registry (0022 mission_deliverables.kind) and the lenses each needs. */
export const KIND_LENSES: Record<string, readonly Lens[]> = {
  financial_analysis: ["financial", "commercial"],
  research_findings: ["commercial"],
  product_specification: ["product", "commercial"],
  digital_product: ["product", "commercial"],
  marketplace_listing_draft: ["product", "commercial"],
  source_code: ["technical", "security"],
  workflow_automation: ["technical", "security"],
  operational_recommendation: ["commercial"],
  report: ["commercial"],
  dataset: ["technical"],
};

/** Named reviewer preferences that Khaneil's directive set (2026-12-17). Used before the general rule. */
export const PREFERRED: Partial<Record<Lens, readonly string[]>> = {
  financial: ["trade-desk"], // Marcus Reid: read-only financial review (ATLAS-008 finance-review)
  commercial: ["commerce-operations-manager"], // Sofia Mendes, Business Operations Director
};

export interface ReviewerContext {
  /** Catalog agents that are active (not retired or paused). */
  available: ReadonlySet<string>;
  /** Grants per agent (src/intelligence/capabilities.ts AGENT_GRANTS). */
  grants: Readonly<Record<string, readonly string[]>>;
  /** reportsTo() from essentialRoles. */
  managerOf: (agentId: string) => string | null;
}

export interface Assignment {
  lens: Lens;
  reviewer: string;
  /** Why this reviewer (profession, preference, or escalation). */
  basis: string;
  /** false: the reviewer lacks the grants for a live model review. The assignment stands; a person runs it. */
  canRunLive: boolean;
}

/** Grants a live, model-assisted review needs. A review never needs more (no write, no outside action). */
export const LIVE_REVIEW_GRANTS = ["model.advanced", "handoff.report"] as const;

const qualified = (agentId: string, lens: Lens): boolean =>
  (STAFF[agentId]?.professions ?? []).some((p) => (LENSES[lens].professions as readonly string[]).includes(p));

/**
 * One reviewer per lens, never the author, never someone whose own work this deliverable reviews
 * (`upstreamAuthors`: a reviewer who wrote an input it builds on would be marking their own homework).
 */
export function assignReviewers(author: string, lenses: readonly Lens[], ctx: ReviewerContext, upstreamAuthors: readonly string[] = []): Assignment[] {
  const out: Assignment[] = [];
  const conflicted = new Set([author, ...upstreamAuthors]);
  for (const lens of lenses) {
    const preferred = (PREFERRED[lens] ?? []).filter((id) => !conflicted.has(id) && ctx.available.has(id));
    const general = Object.keys(STAFF)
      .filter((id) => !conflicted.has(id) && ctx.available.has(id) && qualified(id, lens))
      .sort();
    const pick = preferred[0] ?? general[0];
    if (pick) {
      out.push({ lens, reviewer: pick, basis: preferred[0] ? "named reviewer for this lens" : `qualified ${(STAFF[pick]?.professions ?? []).join(", ")}`, canRunLive: LIVE_REVIEW_GRANTS.every((g) => (ctx.grants[pick] ?? []).includes(g)) });
      continue;
    }
    // No qualified, independent reviewer: the author's manager, then Khaneil.
    const manager = ctx.managerOf(author);
    const fallback = manager && manager !== "owner" && !conflicted.has(manager) && ctx.available.has(manager) ? manager : "owner";
    out.push({ lens, reviewer: fallback, basis: fallback === "owner" ? "no qualified independent reviewer: Khaneil decides" : "no qualified reviewer: the author's manager", canRunLive: fallback !== "owner" && LIVE_REVIEW_GRANTS.every((g) => (ctx.grants[fallback] ?? []).includes(g)) });
  }
  return out;
}

/**
 * Circular approval check over "who reviews whose work" edges for one mission. A cycle (A reviews B's
 * work while B reviews A's on the same chain) is reported, so the router can swap in another reviewer.
 */
export function reviewCycles(edges: ReadonlyArray<{ reviewer: string; author: string }>): string[][] {
  const g = new Map<string, Set<string>>();
  for (const e of edges) {
    if (!g.has(e.reviewer)) g.set(e.reviewer, new Set());
    g.get(e.reviewer)!.add(e.author);
  }
  const cycles: string[][] = [];
  const seen = new Set<string>();
  for (const e of edges) {
    if (e.reviewer === e.author) cycles.push([e.reviewer]);
    else if (g.get(e.author)?.has(e.reviewer)) {
      const key = [e.reviewer, e.author].sort().join("|");
      if (!seen.has(key)) {
        seen.add(key);
        cycles.push([e.reviewer, e.author]);
      }
    }
  }
  return cycles;
}
