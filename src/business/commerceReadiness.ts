import type { StageState } from "../commerce/pipeline";
import type { ProductOpportunity } from "./types";

// Phase 6 of the Benjaire program: commerce readiness. Before Khaneil approves a launch, Atlas checks
// the product record and the existing commerce operations it will rely on: the publishing approval
// flow, checkout, payment verification, delivery, support, refunds, reporting, failure detection and
// escalation. The operations side reads what Atlas last observed for each catalog agent (the same
// rules as the Commerce module's publishing pipeline, commerce/pipeline.ts). Nothing here publishes,
// sends, charges or switches anything on: the existing event-driven workflows keep running as they
// are, and launching is still the person-only Launch gate on the product.

export type CheckState = "pass" | "fail" | "unverified";

export interface ReadinessCheck {
  label: string;
  state: CheckState;
  detail: string;
}

/** What Atlas last observed for a catalog agent, or null when it isn't in the catalog. */
export type AgentObservation = { name: string; state: StageState; detail: string } | null;

/**
 * BJR-007's commerce lifecycle, each step with the catalog agents that do it today. A step with no
 * agent is named, not hidden: it can't pass until something does that work.
 */
export const COMMERCE_STEPS: readonly { label: string; agents: readonly string[] }[] = [
  { label: "Product approval", agents: ["shopify-publisher"] },
  { label: "Product publishing", agents: ["shopify-publisher"] },
  { label: "Customer checkout", agents: ["benjaire-shop-manager"] },
  { label: "Payment verification", agents: ["atlas-sales-feed"] },
  { label: "Order delivery", agents: ["order-delivery", "benjaire-shop-delivery"] },
  { label: "Customer support", agents: ["benjaire-inquiry-manager"] },
  { label: "Refund handling", agents: [] },
  { label: "Fulfillment reporting", agents: ["sales-sync"] },
  { label: "Failure detection", agents: ["commerce-tests"] },
  { label: "Incident escalation", agents: ["commerce-operations-manager"] },
];

const STATE_WORD: Record<StageState, string> = { ok: "healthy", failing: "failing", silent: "silent", "not-running": "not running", unknown: "no run seen" };

/** One lifecycle step: passes only when every agent doing it was last seen healthy. */
export function stepCheck(step: (typeof COMMERCE_STEPS)[number], observe: (agentId: string) => AgentObservation): ReadinessCheck {
  if (step.agents.length === 0) return { label: step.label, state: "unverified", detail: "No workflow in the catalog does this yet." };
  const seen = step.agents.map((id) => ({ id, o: observe(id) }));
  const missing = seen.filter((x) => !x.o).map((x) => x.id);
  if (missing.length) return { label: step.label, state: "unverified", detail: `Not in the catalog: ${missing.join(", ")}` };
  const obs = seen.map((x) => x.o!);
  const detail = obs.map((o) => `${o.name}: ${STATE_WORD[o.state]}`).join(" · ");
  if (obs.some((o) => o.state === "failing" || o.state === "silent")) return { label: step.label, state: "fail", detail };
  if (obs.every((o) => o.state === "ok")) return { label: step.label, state: "pass", detail };
  return { label: step.label, state: "unverified", detail };
}

/** The product record's own launch checks, in the order the lifecycle needs them. */
export function productChecks(p: ProductOpportunity): ReadinessCheck[] {
  const latest = p.listing.versions[p.listing.versions.length - 1];
  const build = p.approvals.find((a) => a.stage === "build" && a.actor.kind === "person");
  return [
    { label: "Approved for development", state: build ? "pass" : "fail", detail: build ? `By ${build.actor.name} on ${build.at.slice(0, 10)}` : "Approve Build first." },
    { label: "Requirements listed", state: p.requirements.length ? "pass" : "fail", detail: p.requirements.length ? `${p.requirements.length} listed` : "List what the first version must do." },
    { label: "Listing priced", state: latest ? "pass" : "fail", detail: latest ? `v${latest.version}, ${latest.currency} ${(latest.priceCents / 100).toFixed(2)}` : "Save a listing version with a price." },
    { label: "Listing approved", state: p.listing.state === "draft" ? "fail" : "pass", detail: p.listing.state === "draft" ? "Approve the listing." : "Approved" },
    { label: "Product reference for sales", state: p.productRef ? "pass" : "fail", detail: p.productRef ? `Sales must use ${p.productRef}` : "Missing" },
  ];
}

export interface Readiness {
  product: ReadinessCheck[];
  operations: ReadinessCheck[];
  passed: number;
  total: number;
  /** Every check passes. Even then, launching is Khaneil's Launch approval. */
  ready: boolean;
}

export function commerceReadiness(p: ProductOpportunity, observe: (agentId: string) => AgentObservation): Readiness {
  const product = productChecks(p);
  const operations = COMMERCE_STEPS.map((s) => stepCheck(s, observe));
  const all = [...product, ...operations];
  const passed = all.filter((c) => c.state === "pass").length;
  return { product, operations, passed, total: all.length, ready: passed === all.length };
}

/** Products worth checking: approved for development and not yet measuring. */
export const needsReadiness = (p: Pick<ProductOpportunity, "stage">): boolean => p.stage === "build" || p.stage === "test" || p.stage === "launch";
