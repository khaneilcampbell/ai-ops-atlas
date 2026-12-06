import { newId } from "../tasks/lifecycle";
import type { Actor } from "../tasks/types";
import { authorize } from "./access";
import { parseMoney, type Outcome } from "./revenue";
import type { FbaCandidate, FbaDecision, FbaDecisionChoice, FbaEvidence, FbaEvidenceKind, FbaFigure, FbaReview, Provenance } from "./types";

// Benjaire's first private-label Amazon FBA pilot: compare up to three product candidates on dated
// evidence and decide by hand whether one is worth ordering a sample for. Everything here is manual:
// no data is collected, no supplier is contacted, nothing is bought or listed. Unknown values stay
// unknown (null), never zero, and every money figure says whether it is quoted or an estimate.

export const FBA_PILOT = {
  objective: "Compare three new product candidates using current evidence and decide whether one is worth ordering a sample for.",
  decisionOwner: "Khaneil",
  maxCandidates: 3,
  /** Linked life objective: "Launch a validated Benjaire commerce product" (src/strategy/seeds.ts). */
  linkedObjective: "LS-003",
} as const;

/**
 * The freshness rule. Demand and competition evidence counts as current for this many days after the
 * date it was observed. Older, undated or future-dated evidence keeps a candidate in Research needed.
 */
export const FRESHNESS_DAYS = 90;

/** The planning reference: Benjaire's FBA launch checklist (27 tasks, 7 phases). Progress was never recorded. */
export const FBA_CHECKLIST: { phase: string; tasks: string[] }[] = [
  { phase: "Business Foundations", tasks: ["Register LLC & EIN", "Open Business Bank Account & Credit Card", "Set up Accounting System"] },
  { phase: "Product & Supply Chain", tasks: ["Confirm Product Research", "Lock in Supplier & Finalize Terms", "Order Sample & QC Inspection", "Design Branding & Packaging"] },
  { phase: "Logistics & FBA Setup", tasks: ["Buy UPC/Barcodes", "Prep & Labeling", "Ship to Amazon Warehouse", "Inventory Management"] },
  { phase: "Listing Optimization", tasks: ["Optimize Product Title", "Write Bullet Points & Description", "Create High-Quality Images", "Build A+ Content"] },
  { phase: "Launch & Marketing", tasks: ["Set up Amazon PPC Campaigns", "Keyword Ranking Strategy", "Drive External Traffic", "Review Generation (Vine/Follow-ups)"] },
  { phase: "Operations & Scaling", tasks: ["Provide Customer Service", "Use Analytics Tools", "Manage Cash Flow", "Plan Scaling Strategy"] },
  { phase: "Long-Term Success", tasks: ["Create SOPs", "Automate Processes", "Expand Internationally", "Plan Exit Strategy (Aggregator Sale)"] },
];
/** The checklist tasks this pilot works on. */
export const PILOT_TASKS = ["Confirm Product Research", "Order Sample & QC Inspection"];

export const STATUS_LABEL: Record<FbaReview, string> = { research: "Research needed", ready: "Ready for sample review", pass: "Pass" };
export const CHOICE_LABEL: Record<FbaDecisionChoice, string> = { sample: "Sample", investigate: "Investigate further", pass: "Pass" };
export const KIND_LABEL: Record<FbaEvidenceKind, string> = { demand: "Demand", competition: "Competition" };

const DAY = 86_400_000;
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

/** Blank = unknown (null). Anything else must be a dollar amount. */
export function parseFigure(text: string, basis: FbaFigure["basis"]): Outcome<FbaFigure> {
  if (!text.trim()) return { ok: true, value: { cents: null, basis } };
  const cents = parseMoney(text.replace(/^\$/, ""));
  return cents === null ? { ok: false, error: `"${text}" isn't a dollar amount.` } : { ok: true, value: { cents, basis } };
}

export function parseCount(text: string): Outcome<number | null> {
  if (!text.trim()) return { ok: true, value: null };
  return /^\d+$/.test(text.trim()) ? { ok: true, value: Number(text.trim()) } : { ok: false, error: "The minimum order quantity must be a whole number." };
}

export type Freshness = { state: "current"; ageDays: number } | { state: "stale"; ageDays: number } | { state: "undated" } | { state: "future" };

export function freshness(e: Pick<FbaEvidence, "observedOn">, today: string): Freshness {
  if (!e.observedOn || !isDay(e.observedOn)) return { state: "undated" };
  const ageDays = daysBetween(e.observedOn, today);
  if (ageDays < 0) return { state: "future" };
  return ageDays <= FRESHNESS_DAYS ? { state: "current", ageDays } : { state: "stale", ageDays };
}

const isCurrent = (e: FbaEvidence, today: string) => !!e.source.trim() && freshness(e, today).state === "current";

/** What still stops a candidate from being ready for sample review. Empty = the evidence rule passes. */
export function evidenceGaps(c: FbaCandidate, today: string): string[] {
  const gaps: string[] = [];
  if (!c.niche.trim()) gaps.push("Niche is missing.");
  if (!c.differentiation.trim()) gaps.push("Proposed differentiation is missing.");
  for (const kind of ["demand", "competition"] as const) {
    const all = c.evidence.filter((e) => e.kind === kind);
    if (all.some((e) => isCurrent(e, today))) continue;
    if (!all.length) gaps.push(`${KIND_LABEL[kind]} evidence is missing.`);
    else if (all.every((e) => !e.source.trim())) gaps.push(`${KIND_LABEL[kind]} evidence has no source.`);
    else if (all.some((e) => freshness(e, today).state === "stale")) gaps.push(`${KIND_LABEL[kind]} evidence is older than ${FRESHNESS_DAYS} days.`);
    else gaps.push(`${KIND_LABEL[kind]} evidence needs a valid observation date.`);
  }
  if (c.sellingPrice.cents === null) gaps.push("Estimated selling price is unknown.");
  if (c.landedCost.cents === null) gaps.push("Estimated landed cost is unknown.");
  if (c.amazonFees.cents === null) gaps.push("Amazon fees are unknown.");
  if (c.adCost.cents === null) gaps.push("Ad cost per unit is unknown.");
  return gaps;
}

/** The status Khaneil sees. "Ready" holds only while the evidence rule passes; stale evidence drops it back. */
export function candidateStatus(c: FbaCandidate, today: string): FbaReview {
  if (c.review === "pass") return "pass";
  return c.review === "ready" && evidenceGaps(c, today).length === 0 ? "ready" : "research";
}

export interface Contribution {
  /** Selling price − landed cost − Amazon fees − ad cost, per unit. Null when any input is unknown. */
  cents: number | null;
  estimate: boolean;
  missing: string[];
  /** Contribution ÷ selling price. */
  margin: number | null;
  /** Contribution ÷ landed cost (the old profitability workbook's ROI). */
  roi: number | null;
}

export function contribution(c: Pick<FbaCandidate, "sellingPrice" | "landedCost" | "amazonFees" | "adCost">): Contribution {
  const parts: [string, FbaFigure][] = [["selling price", c.sellingPrice], ["landed cost", c.landedCost], ["Amazon fees", c.amazonFees], ["ad cost", c.adCost]];
  const missing = parts.filter(([, f]) => f.cents === null).map(([n]) => n);
  const estimate = parts.some(([, f]) => f.cents !== null && f.basis === "estimate");
  if (missing.length) return { cents: null, estimate, missing, margin: null, roi: null };
  const cents = c.sellingPrice.cents! - c.landedCost.cents! - c.amazonFees.cents! - c.adCost.cents!;
  return { cents, estimate, missing, margin: c.sellingPrice.cents! > 0 ? cents / c.sellingPrice.cents! : null, roi: c.landedCost.cents! > 0 ? cents / c.landedCost.cents! : null };
}

export interface CandidateInput {
  name: string;
  niche: string;
  differentiation: string;
  provenance: Provenance;
}

const UNKNOWN: FbaFigure = { cents: null, basis: "estimate" };

/** A new shortlist entry with every number unknown. At most three per kind of record. */
export function draftCandidate(input: CandidateInput, existing: readonly FbaCandidate[], actor: Actor, at: string): Outcome<FbaCandidate> {
  const refused = authorize(actor, input.provenance === "real" ? "record_real" : "record_test");
  if (refused) return { ok: false, error: refused };
  const name = input.name.trim();
  if (!name) return { ok: false, error: "A candidate needs a name." };
  if (existing.filter((c) => c.provenance === input.provenance).length >= FBA_PILOT.maxCandidates) return { ok: false, error: `The shortlist holds ${FBA_PILOT.maxCandidates} candidates. Remove one first.` };
  return {
    ok: true,
    value: {
      id: newId("fba"), rev: 1, provenance: input.provenance, name, niche: input.niche.trim(), differentiation: input.differentiation.trim(), evidence: [],
      sellingPrice: UNKNOWN, supplierQuote: UNKNOWN, moq: null, landedCost: UNKNOWN, amazonFees: UNKNOWN, adCost: UNKNOWN, adAssumption: "", openQuestions: [],
      review: "research", createdBy: actor, createdAt: at, updatedAt: at,
    },
  };
}

export function addEvidence(c: FbaCandidate, input: Omit<FbaEvidence, "id">, at: string): Outcome<FbaCandidate> {
  if (!input.summary.trim()) return { ok: false, error: "Say what the evidence shows." };
  const observedOn = input.observedOn?.trim() || null;
  if (observedOn && !isDay(observedOn)) return { ok: false, error: "The observation date must be a date." };
  const e: FbaEvidence = { id: newId("ev"), kind: input.kind, summary: input.summary.trim(), source: input.source.trim(), observedOn };
  return { ok: true, value: { ...c, evidence: [...c.evidence, e], updatedAt: at } };
}

/** Khaneil's review. Ready for sample review is refused while the evidence rule fails, with the reasons. */
export function setReview(c: FbaCandidate, review: FbaReview, actor: Actor, today: string, at: string): Outcome<FbaCandidate> {
  const refused = authorize(actor, "edit");
  if (refused) return { ok: false, error: refused };
  if (review === "ready") {
    const gaps = evidenceGaps(c, today);
    if (gaps.length) return { ok: false, error: `Not ready yet: ${gaps.join(" ")}` };
  }
  return { ok: true, value: { ...c, review, updatedAt: at } };
}

export interface BriefRow {
  candidate: FbaCandidate;
  status: FbaReview;
  gaps: string[];
  contribution: Contribution;
  evidence: (FbaEvidence & { freshness: Freshness })[];
}

/** The decision brief: every candidate with its dated evidence, contribution per unit and open questions. */
export function decisionBrief(candidates: readonly FbaCandidate[], today: string): { rows: BriefRow[]; ready: FbaCandidate[] } {
  const rows = candidates.map((c) => ({
    candidate: c,
    status: candidateStatus(c, today),
    gaps: evidenceGaps(c, today),
    contribution: contribution(c),
    evidence: [...c.evidence].sort((a, b) => (b.observedOn ?? "").localeCompare(a.observedOn ?? "")).map((e) => ({ ...e, freshness: freshness(e, today) })),
  }));
  return { rows, ready: rows.filter((r) => r.status === "ready").map((r) => r.candidate) };
}

export interface DecisionInput {
  candidateId: string | null;
  choice: FbaDecisionChoice;
  rationale: string;
  provenance: Provenance;
}

/** Records Khaneil's decision. Sample needs a candidate that is ready for sample review right now. */
export function recordDecision(input: DecisionInput, candidates: readonly FbaCandidate[], actor: Actor, today: string, at: string): Outcome<FbaDecision> {
  if (actor.kind !== "person") return { ok: false, error: `${actor.name} can't record the decision; only ${FBA_PILOT.decisionOwner} can.` };
  const rationale = input.rationale.trim();
  if (rationale.length < 10) return { ok: false, error: "Write why, in a sentence, so the decision can be reviewed later." };
  const c = input.candidateId ? candidates.find((x) => x.id === input.candidateId) : undefined;
  if (input.candidateId && !c) return { ok: false, error: "That candidate no longer exists." };
  if (input.choice === "sample" && (!c || candidateStatus(c, today) !== "ready")) return { ok: false, error: "Sample needs a candidate that is Ready for sample review." };
  return {
    ok: true,
    value: { id: newId("fbad"), rev: 1, provenance: input.provenance, candidateId: c?.id ?? null, candidateName: c?.name ?? "The whole shortlist", choice: input.choice, rationale, contributionCents: c ? contribution(c).cents : null, decidedBy: actor, decidedAt: at },
  };
}
