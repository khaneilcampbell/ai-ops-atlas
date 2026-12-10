import type { ProductStage } from "../business/types";
import type { Actor } from "../tasks/types";
import type { CommerceRole } from "./initiative";

// The commercial product lifecycle (Passion Product 001, 2026-12-09), mapped onto the product stages
// Khaneil already uses (src/business/types.ts PRODUCT_STAGES and its person-only gates). This adds the
// finer steps the brief asks for, each with an owner, inputs, deliverables and completion checks. It is
// not a second lifecycle: every step names the product stage it lives in.

export const COMMERCE_STAGES = [
  "discovery",
  "research",
  "validation",
  "founder_approval",
  "development",
  "quality_assurance",
  "launch_approval",
  "publishing",
  "sales_monitoring",
  "optimization",
  "scale_or_retire",
] as const;
export type CommerceStage = (typeof COMMERCE_STAGES)[number];

/** Facts about an opportunity that completion checks read. Unknown stays undefined, never false-as-done. */
export interface OpportunityFacts {
  evidenceCount?: number;
  observedDemand?: boolean;
  scored?: boolean;
  confidence?: "high" | "medium" | "low" | "unproven";
  disqualified?: boolean;
  specWritten?: boolean;
  assetsWithProvenance?: number;
  assetsTotal?: number;
  ipReviewPassed?: boolean;
  qualityReviewPassed?: boolean;
  listingDraftId?: string;
  publishedListingId?: string;
  verifiedSales?: number;
  reviewDays?: number;
  /** Person-recorded approvals, by stage. */
  approvals?: readonly CommerceStage[];
}

interface Check {
  label: string;
  ok: (f: OpportunityFacts) => boolean;
}

export interface StageSpec {
  id: CommerceStage;
  label: string;
  productStage: ProductStage;
  owner: CommerceRole;
  inputs: readonly string[];
  deliverables: readonly string[];
  checks: readonly Check[];
  /** Advancing out of this stage needs a person's recorded approval. */
  personApproval: boolean;
}

const approved = (s: CommerceStage) => (f: OpportunityFacts) => !!f.approvals?.includes(s);

export const STAGE_SPECS: readonly StageSpec[] = [
  { id: "discovery", label: "Discovery", productStage: "research", owner: "market_intelligence", inputs: ["Interest area"], deliverables: ["Opportunity with a source link"], checks: [{ label: "At least one source", ok: (f) => (f.evidenceCount ?? 0) >= 1 }], personApproval: false },
  { id: "research", label: "Research", productStage: "research", owner: "market_intelligence", inputs: ["Opportunity"], deliverables: ["Demand, competitor and price evidence"], checks: [{ label: "Three or more evidence items", ok: (f) => (f.evidenceCount ?? 0) >= 3 }, { label: "Demand observed, not assumed", ok: (f) => f.observedDemand === true }], personApproval: false },
  { id: "validation", label: "Validation", productStage: "evaluate", owner: "product_strategy", inputs: ["Research evidence"], deliverables: ["Score, confidence and disqualifier check"], checks: [{ label: "Scored", ok: (f) => f.scored === true }, { label: "Not disqualified", ok: (f) => f.disqualified === false }, { label: "Confidence low or better", ok: (f) => !!f.confidence && f.confidence !== "unproven" }], personApproval: false },
  { id: "founder_approval", label: "Founder approval", productStage: "approve", owner: "commercial_director", inputs: ["Ranked comparison"], deliverables: ["Khaneil's decision"], checks: [{ label: "Khaneil approved the product", ok: approved("founder_approval") }], personApproval: true },
  { id: "development", label: "Product development", productStage: "build", owner: "creative_development", inputs: ["Approved concept"], deliverables: ["Spec", "Original assets with provenance"], checks: [{ label: "Spec written", ok: (f) => f.specWritten === true }, { label: "Every asset has provenance", ok: (f) => (f.assetsTotal ?? 0) > 0 && f.assetsWithProvenance === f.assetsTotal }], personApproval: false },
  { id: "quality_assurance", label: "Quality assurance", productStage: "test", owner: "governance_qa", inputs: ["Product files", "Listing draft"], deliverables: ["IP, policy and quality review"], checks: [{ label: "IP and policy review passed", ok: (f) => f.ipReviewPassed === true }, { label: "Quality review passed", ok: (f) => f.qualityReviewPassed === true }, { label: "Listing draft ready", ok: (f) => !!f.listingDraftId }], personApproval: false },
  { id: "launch_approval", label: "Launch approval", productStage: "test", owner: "commercial_director", inputs: ["Reviewed draft"], deliverables: ["Khaneil's go"], checks: [{ label: "Khaneil approved launch", ok: approved("launch_approval") }], personApproval: true },
  { id: "publishing", label: "Publishing", productStage: "launch", owner: "commerce_operations", inputs: ["Approved draft"], deliverables: ["Live listing"], checks: [{ label: "Listing is live (verified id)", ok: (f) => !!f.publishedListingId }], personApproval: true },
  { id: "sales_monitoring", label: "Sales monitoring", productStage: "measure", owner: "financial_intelligence", inputs: ["Live listing", "Etsy transactions"], deliverables: ["Verified sales and fees"], checks: [{ label: "14 days of verified data", ok: (f) => (f.reviewDays ?? 0) >= 14 }], personApproval: false },
  { id: "optimization", label: "Optimization", productStage: "measure", owner: "product_strategy", inputs: ["Sales and reviews"], deliverables: ["Changes tried and their effect"], checks: [{ label: "30 days of verified data", ok: (f) => (f.reviewDays ?? 0) >= 30 }], personApproval: false },
  { id: "scale_or_retire", label: "Scale or retire", productStage: "measure", owner: "commercial_director", inputs: ["Results against the milestone"], deliverables: ["Khaneil's call to scale or retire"], checks: [{ label: "Khaneil decided", ok: approved("scale_or_retire") }], personApproval: true },
];

export const stageSpec = (s: CommerceStage): StageSpec => STAGE_SPECS.find((x) => x.id === s)!;

export interface StageCheck {
  stage: CommerceStage;
  done: boolean;
  missing: string[];
  next: CommerceStage | null;
  nextAction: string;
}

export function checkStage(stage: CommerceStage, f: OpportunityFacts): StageCheck {
  const spec = stageSpec(stage);
  const missing = spec.checks.filter((c) => !c.ok(f)).map((c) => c.label);
  const i = COMMERCE_STAGES.indexOf(stage);
  const next = COMMERCE_STAGES[i + 1] ?? null;
  const nextAction = missing.length ? `${missing[0]} (${spec.label})` : next ? `Move to ${stageSpec(next).label}` : "Lifecycle complete";
  return { stage, done: missing.length === 0, missing, next, nextAction };
}

/**
 * Whether an actor may move an opportunity from one stage to the next. Only one step forward, only when
 * the stage's checks pass, and an agent can never pass a stage that needs a person's approval.
 * Moving back (to retire or redo) is allowed for a person only. System and n8n actors are agents here.
 */
export function canAdvance(from: CommerceStage, to: CommerceStage, f: OpportunityFacts, actor: Actor): { ok: boolean; reason: string } {
  const a = COMMERCE_STAGES.indexOf(from);
  const b = COMMERCE_STAGES.indexOf(to);
  if (b < a) return actor.kind === "person" ? { ok: true, reason: "Moved back by a person" } : { ok: false, reason: "Only a person can move an opportunity back" };
  if (b !== a + 1) return { ok: false, reason: "Stages can't be skipped" };
  const spec = stageSpec(from);
  if (spec.personApproval && actor.kind !== "person") return { ok: false, reason: `${spec.label} needs Khaneil's approval` };
  const c = checkStage(from, f);
  if (!c.done) return { ok: false, reason: `Not done: ${c.missing.join(", ")}` };
  return { ok: true, reason: "Completion checks passed" };
}
