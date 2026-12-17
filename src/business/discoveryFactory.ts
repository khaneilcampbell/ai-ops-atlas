import type { StoredReport } from "../reports/model";
import { PRODUCT_LAB_AGENT, type ProductLabReport, type ScoreRow } from "../reports/productLab";
import { PRODUCT_STAGES, type ProductOpportunity, type ProductStage } from "./types";

// Phase 4 of the Benjaire program: the Product Discovery Factory. Opportunity Scout and Benjaire
// Product Lab feed ideas and research briefs; a product then moves through the existing product
// lifecycle (types.ts PRODUCT_STAGES, products.ts moveProduct, with its approval gates). This file
// adds no second lifecycle and no new store: it reads a product and its Product Lab brief and says
// which of the factory's twelve stages the product has passed, what each still lacks, how the
// commercial scorecard stands on evidence, and whether it is ready for Khaneil's review.
// Scores in a brief are the agent's estimates; they stay labelled as estimates here.

export type ProductBrief = Pick<ProductLabReport, "at" | "month" | "status" | "evidence" | "top" | "scorecard" | "sources" | "plan">;

/** The brief a product came from, when it's one of these reports and a real Product Lab brief. */
export function briefFor(p: Pick<ProductOpportunity, "researchReportId">, reports: readonly StoredReport[]): ProductBrief | null {
  if (p.researchReportId === undefined) return null;
  const r = reports.find((x) => x.id === p.researchReportId);
  const b = r?.body as Partial<ProductLabReport> | undefined;
  if (!b || b.agent !== PRODUCT_LAB_AGENT || !b.top || !Array.isArray(b.scorecard) || !Array.isArray(b.sources)) return null;
  return b as ProductBrief;
}

const reached = (p: Pick<ProductOpportunity, "stage">, s: ProductStage) => PRODUCT_STAGES.indexOf(p.stage) >= PRODUCT_STAGES.indexOf(s);
const approvedBy = (p: Pick<ProductOpportunity, "approvals">, s: ProductStage) => p.approvals.some((a) => a.stage === s && a.actor.kind === "person");
const movedByPerson = (p: Pick<ProductOpportunity, "history">, s: ProductStage) => p.history.some((h) => h.to === s && h.actor.kind === "person");

interface Ctx {
  p: ProductOpportunity;
  brief: ProductBrief | null;
}
interface Check {
  label: string;
  ok: (c: Ctx) => boolean;
}

export interface FactoryStage {
  id: string;
  label: string;
  /** Where this sits in the product lifecycle Khaneil already uses. */
  productStage: ProductStage;
  /** What must be true to call this stage done. */
  checks: readonly Check[];
}

const hasBrief: Check = { label: "Product Lab brief linked", ok: (c) => !!c.brief };

/** The factory lifecycle from the program spec, each stage with explicit acceptance checks. */
export const FACTORY_STAGES: readonly FactoryStage[] = [
  { id: "discovered", label: "Opportunity discovered", productStage: "research", checks: [{ label: "Recorded in Atlas with its source", ok: (c) => !!c.p.source.trim() }] },
  { id: "research_pending", label: "Research pending", productStage: "research", checks: [hasBrief] },
  {
    id: "research_completed",
    label: "Research completed",
    productStage: "research",
    checks: [
      hasBrief,
      { label: "Sources with links", ok: (c) => (c.brief?.sources.length ?? 0) > 0 },
      { label: "Demand indicators listed", ok: (c) => (c.brief?.evidence.length ?? 0) > 0 },
      { label: "Risks named", ok: (c) => !!c.brief?.top.risk.trim() },
      { label: "Validation experiments planned", ok: (c) => (c.brief?.plan.length ?? 0) > 0 },
    ],
  },
  {
    id: "commercial_evaluation",
    label: "Commercial evaluation",
    productStage: "evaluate",
    checks: [
      { label: "Khaneil moved it to Evaluate", ok: (c) => reached(c.p, "evaluate") && movedByPerson(c.p, "evaluate") },
      { label: "Target customer named", ok: (c) => !!c.p.targetCustomer.trim() },
      { label: "Competitors listed", ok: (c) => c.p.competitors.length > 0 },
    ],
  },
  {
    id: "product_concept",
    label: "Product concept",
    productStage: "evaluate",
    checks: [
      { label: "Pricing hypothesis", ok: (c) => !!c.p.pricingHypothesis.trim() },
      { label: "Requirements listed", ok: (c) => c.p.requirements.length > 0 },
    ],
  },
  { id: "founder_review", label: "Founder review", productStage: "approve", checks: [{ label: "Sent to Approve for Khaneil", ok: (c) => reached(c.p, "approve") }] },
  { id: "approved_for_development", label: "Approved for development", productStage: "build", checks: [{ label: "Khaneil approved Build", ok: (c) => approvedBy(c.p, "build") }] },
  { id: "development", label: "Development", productStage: "build", checks: [{ label: "First version estimate recorded", ok: (c) => c.p.mvpHours !== undefined }, { label: "Moved to Test", ok: (c) => reached(c.p, "test") }] },
  {
    id: "launch_readiness",
    label: "Launch readiness",
    productStage: "test",
    checks: [
      { label: "Listing version saved", ok: (c) => c.p.listing.versions.length > 0 },
      { label: "Listing approved", ok: (c) => c.p.listing.state === "approved" || c.p.listing.state === "published" },
    ],
  },
  { id: "founder_launch_approval", label: "Founder launch approval", productStage: "launch", checks: [{ label: "Khaneil approved Launch", ok: (c) => approvedBy(c.p, "launch") }] },
  { id: "published", label: "Published", productStage: "launch", checks: [{ label: "Khaneil recorded the live page", ok: (c) => !!c.p.listing.publishedUrl }] },
  {
    id: "performance_review",
    label: "Performance review",
    productStage: "measure",
    checks: [
      { label: "Khaneil approved Measure", ok: (c) => approvedBy(c.p, "measure") },
      { label: "Customer feedback recorded", ok: (c) => c.p.feedback.some((f) => !f.summary.startsWith("Research risk:")) },
    ],
  },
];

export interface StageState {
  stage: FactoryStage;
  done: boolean;
  missing: string[];
}

export interface FactoryView {
  stages: StageState[];
  /** The last stage done in order, or null when none is. */
  current: FactoryStage | null;
  /** The first stage not done, and what it still needs. */
  next: StageState | null;
}

/** Stages pass in order: a later stage never counts as done while an earlier one isn't. */
export function factoryView(p: ProductOpportunity, brief: ProductBrief | null): FactoryView {
  const ctx = { p, brief };
  let blocked = false;
  const stages = FACTORY_STAGES.map((stage) => {
    const missing = stage.checks.filter((k) => !k.ok(ctx)).map((k) => k.label);
    const done = !blocked && missing.length === 0;
    if (!done) blocked = true;
    return { stage, done, missing };
  });
  const doneOnes = stages.filter((s) => s.done);
  return { stages, current: doneOnes.length ? doneOnes[doneOnes.length - 1].stage : null, next: stages.find((s) => !s.done) ?? null };
}

// ---- Research evidence ---------------------------------------------------------------------------

export interface EvidenceItem {
  label: string;
  present: boolean;
  detail: string;
}

const dateOf = (iso: string) => iso.slice(0, 10);

/** What the program asks of every research deliverable, against what the brief actually holds. */
export function researchEvidence(brief: ProductBrief | null): EvidenceItem[] {
  if (!brief) return [{ label: "Research brief", present: false, detail: "No Product Lab brief is linked to this product." }];
  const row = brief.scorecard.find((r) => r.idea === brief.top.title);
  const missingInFormat = "The Product Lab brief has no field for this yet.";
  return [
    { label: "Source links", present: brief.sources.length > 0, detail: brief.sources.length ? `${brief.sources.length} source${brief.sources.length === 1 ? "" : "s"}` : "None" },
    { label: "Retrieval dates", present: true, detail: `Retrieved by the run on ${dateOf(brief.at)}` },
    { label: "Supporting summaries", present: brief.evidence.length > 0, detail: brief.evidence.length ? `${brief.evidence.length} evidence line${brief.evidence.length === 1 ? "" : "s"}` : "None" },
    { label: "Confidence", present: true, detail: brief.status === "validated" ? "Validated with recorded evidence" : "Hypothesis: not validated" },
    { label: "Contradictory evidence", present: false, detail: missingInFormat },
    { label: "Assumptions", present: false, detail: missingInFormat },
    { label: "Demand indicators", present: brief.evidence.length > 0, detail: brief.evidence[0] ?? "None" },
    { label: "Financial estimates", present: !!row, detail: row ? `Margin ${row.margin} of 5 (agent estimate)` : "Not scored" },
    { label: "Risks", present: !!brief.top.risk.trim(), detail: brief.top.risk || "None" },
    { label: "Validation experiments", present: brief.plan.length > 0, detail: brief.plan.length ? `${brief.plan.length}-week plan` : "None" },
  ];
}

// ---- Commercial scorecard -----------------------------------------------------------------------

export type Score = { kind: "estimate" | "person"; text: string; basis: string } | { kind: "unknown"; reason: string };

/** BJR-003's ranking criteria, in the program's order. */
export const COMMERCIAL_CRITERIA = [
  "Evidence of demand",
  "Competition",
  "Differentiation",
  "Gross margin potential",
  "Startup capital",
  "Supplier availability",
  "Product complexity",
  "Regulatory risk",
  "Shipping and fulfillment",
  "Time to commercialization",
] as const;
export type CommercialCriterion = (typeof COMMERCIAL_CRITERIA)[number];

const NOT_RECORDED = "Not in the brief or the product record. Record it with evidence.";

/**
 * The commercial scorecard for one product. A brief's 1-5 scores are agent estimates and are only
 * mapped where the criterion is the same thing; a person's MVP estimate is labelled as theirs.
 * Everything else is unknown, never a guessed number.
 */
export function commercialScorecard(p: ProductOpportunity, brief: ProductBrief | null): Record<CommercialCriterion, Score> {
  const row: ScoreRow | undefined = brief?.scorecard.find((r) => r.idea === brief.top.title);
  const by = brief ? `Product Lab brief ${brief.month}` : "";
  const est = (n: number | undefined, what: string): Score =>
    n === undefined ? { kind: "unknown", reason: NOT_RECORDED } : { kind: "estimate", text: `${n} of 5`, basis: `${by}, ${what} (agent estimate)` };
  const demand: Score =
    row && brief?.status === "validated"
      ? { kind: "estimate", text: `${row.demand} of 5, validated`, basis: `${by}: ${brief.evidence.length} evidence line${brief.evidence.length === 1 ? "" : "s"}` }
      : est(row?.demand, "demand");
  const hours: Score = p.mvpHours === undefined ? { kind: "unknown", reason: NOT_RECORDED } : { kind: "person", text: `${p.mvpHours} hours to a first version`, basis: "Your estimate on the product" };
  return {
    "Evidence of demand": demand,
    Competition: est(row?.gap, "gap left by competitors"),
    Differentiation: { kind: "unknown", reason: NOT_RECORDED },
    "Gross margin potential": est(row?.margin, "margin"),
    "Startup capital": { kind: "unknown", reason: NOT_RECORDED },
    "Supplier availability": { kind: "unknown", reason: NOT_RECORDED },
    "Product complexity": hours,
    "Regulatory risk": { kind: "unknown", reason: NOT_RECORDED },
    "Shipping and fulfillment": { kind: "unknown", reason: NOT_RECORDED },
    "Time to commercialization": hours,
  };
}

// ---- Founder review ------------------------------------------------------------------------------

export interface FounderReview {
  /** Every stage up to and including the product concept is done. */
  ready: boolean;
  /** What still stands between the product and Khaneil's review. */
  blockers: string[];
  recommendation: string | null;
  evidence: string;
  unknownCriteria: CommercialCriterion[];
  risk: string | null;
  /** What approving does, in the existing lifecycle. */
  decision: string;
}

/** The proposal Khaneil reviews before approving development. The decision itself is the existing Approve: Build gate. */
export function founderReview(p: ProductOpportunity, brief: ProductBrief | null): FounderReview {
  const view = factoryView(p, brief);
  const conceptAt = FACTORY_STAGES.findIndex((s) => s.id === "product_concept");
  const before = view.stages.slice(0, conceptAt + 1).filter((s) => !s.done);
  const card = commercialScorecard(p, brief);
  return {
    ready: before.length === 0,
    blockers: before.flatMap((s) => s.missing.map((m) => `${s.stage.label}: ${m}`)),
    recommendation: brief?.top.offer ?? null,
    evidence: brief ? `${brief.sources.length} source${brief.sources.length === 1 ? "" : "s"}, ${brief.evidence.length} evidence line${brief.evidence.length === 1 ? "" : "s"}, ${brief.status === "validated" ? "validated" : "a hypothesis"}` : "No research brief",
    unknownCriteria: COMMERCIAL_CRITERIA.filter((k) => card[k].kind === "unknown"),
    risk: brief?.top.risk ?? null,
    decision: "Approving moves it to Build, which commits time and money. Nothing is bought, published or sent.",
  };
}

// ---- Objective measures --------------------------------------------------------------------------

/**
 * BJR-003: real opportunities that came from a checked Product Lab brief (sourced, with risks and a
 * validation plan) and that Khaneil moved to Evaluate, on or after `since`.
 */
export function evidencedOpportunities(products: readonly ProductOpportunity[], since: string | null): ProductOpportunity[] {
  return products.filter(
    (p) => p.provenance === "real" && p.researchReportId !== undefined && p.history.some((h) => h.to === "evaluate" && h.actor.kind === "person" && (!since || dateOf(h.at) >= since)),
  );
}

/** BJR-004: real product concepts Khaneil approved for development (the Build gate), on or after `since`. */
export function approvedConcepts(products: readonly ProductOpportunity[], since: string | null): ProductOpportunity[] {
  return products.filter((p) => p.provenance === "real" && p.approvals.some((a) => a.stage === "build" && a.actor.kind === "person" && (!since || dateOf(a.at) >= since)));
}
