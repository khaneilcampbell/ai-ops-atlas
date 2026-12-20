import type { ProductOpportunity, ProductStage } from "../business/types";
import { PRODUCT_STAGES } from "../business/types";
import type { N8nWorkflowRuns } from "../n8n/types";
import { INTEGRATION_REGISTRY, integrationStatus, STATE_LABEL, type IntegrationState } from "../modules/integrationRegistry";
import type { CommerceInitiative } from "./initiative";
import type { PaymentTotals } from "./payments";

// The "Path to First Revenue" Journey card on Business > Overview (layout A, Khaneil picked 2026-12-13).
// Everything comes from records: mission targets from the initiative's policies, revenue and customers
// from the Stripe-verified payment ledger, the product stage from Business products, tool status from
// real n8n runs. A figure Atlas can't prove says so; nothing is filled in.

/** The opportunity pipeline from the brief, each step tied to a product stage or a verified fact. */
export const PIPELINE = ["Discovered", "Validating", "Approved", "Developing", "Ready to launch", "Live", "Revenue generating", "Scaling or discontinued"] as const;

const STEP_OF: Record<ProductStage, number> = { research: 0, evaluate: 1, approve: 2, build: 3, test: 4, launch: 5, measure: 5 };

export type LedgerState =
  | { state: "loading" }
  | { state: "off" | "error"; message: string }
  | { state: "ready"; totals: PaymentTotals };

export interface Answer {
  label: string;
  /** null = not measurable yet; `why` says what's missing. */
  value: number | null;
  target: number | null;
  unit: "usd" | "count" | "days";
  why: string;
}

export interface Blocker {
  title: string;
  detail: string;
}

export interface ToolRow {
  id: string;
  name: string;
  state: IntegrationState;
  stateLabel: string;
  reason: string;
  usedBy: string[];
  allowance: string;
}

export interface Journey {
  mission: { code: string; name: string };
  answers: [Answer, Answer, Answer];
  /** Index into PIPELINE, or null when no real product is recorded. */
  step: number | null;
  product: string | null;
  blockers: Blocker[];
  tools: ToolRow[];
  responsible: string[];
}

const DAY_MS = 86_400_000;
/** Commercial tools shown in the card's details, in the brief's priority order. */
const SHOWN_TOOLS = ["stripe", "tavily", "payhip", "posthog", "brevo", "search-console"];

/** Most advanced real (not test, not retired) product. Ties go to the newest change. */
export function leadProduct(products: readonly ProductOpportunity[]): ProductOpportunity | null {
  const real = products.filter((p) => p.provenance === "real");
  if (!real.length) return null;
  return [...real].sort((a, b) => PRODUCT_STAGES.indexOf(b.stage) - PRODUCT_STAGES.indexOf(a.stage) || b.updatedAt.localeCompare(a.updatedAt))[0];
}

/** When the product reached "launch" (its history), which starts the mission's day count. */
export function launchedAt(p: ProductOpportunity | null): string | null {
  return p?.history.find((h) => h.to === "launch")?.at ?? null;
}

export function buildJourney(input: {
  initiative: CommerceInitiative;
  missionCode: string;
  missionName: string;
  products: readonly ProductOpportunity[];
  ledger: LedgerState;
  runs: readonly N8nWorkflowRuns[] | null;
  agentName: (id: string) => string;
  now: number;
}): Journey {
  const { initiative, ledger, now } = input;
  const m = initiative.policies.milestone as { target: number; revenueUsd?: number; withinDays?: number };
  const usd = ledger.state === "ready" ? ledger.totals.byCurrency.find((c) => c.currency === "usd") : undefined;
  const ledgerWhy = ledger.state === "ready" ? "" : ledger.state === "loading" ? "Reading the payment ledger…" : ledger.message;

  const revenue: Answer = {
    label: "Verified revenue",
    value: ledger.state === "ready" ? (usd ? (usd.grossCents - usd.refundCents) / 100 : 0) : null,
    target: m.revenueUsd ?? null,
    unit: "usd",
    why: ledger.state === "ready" ? "Stripe-verified payments, refunds taken off" : ledgerWhy,
  };
  const customers: Answer = {
    label: "Paying customers",
    value: ledger.state === "ready" ? (usd?.customersProxy ?? 0) : null,
    target: m.target,
    unit: "count",
    why: ledger.state === "ready" ? "Paid orders not fully refunded (a proxy)" : ledgerWhy,
  };

  const product = leadProduct(input.products);
  const launch = launchedAt(product);
  const days = m.withinDays ?? null;
  const time: Answer = launch && days
    ? { label: "Time and budget", value: Math.max(0, days - Math.floor((now - Date.parse(launch)) / DAY_MS)), target: days, unit: "days", why: `Spend: not recorded yet · $${initiative.policies.capitalLimitUsd} ceiling` }
    : { label: "Time and budget", value: null, target: days, unit: "days", why: `${days ? `The ${days}-day clock starts at launch` : "No time limit set"} · spend not recorded yet · $${initiative.policies.capitalLimitUsd} ceiling` };

  let step: number | null = product ? STEP_OF[product.stage] : null;
  if (product && step !== null && step >= 5 && (usd?.customersProxy ?? 0) > 0) step = 6;

  const tools: ToolRow[] = SHOWN_TOOLS.map((id) => INTEGRATION_REGISTRY.find((p) => p.id === id)!).map((p) => {
    const s = integrationStatus(p, input.runs, now);
    return { id: p.id, name: p.name, state: s.state, stateLabel: STATE_LABEL[s.state], reason: s.reason, usedBy: p.agents.map(input.agentName), allowance: p.quota?.freeAllowance ?? p.cost.fees };
  });

  const blockers: Blocker[] = [];
  if (!product) blockers.push({ title: "No product recorded.", detail: "Add the product in Business > Products so Atlas can track its stage." });
  else if (step !== null && step < 5) blockers.push({ title: `Not live yet: ${PIPELINE[step]}.`, detail: `"${product.title}" needs to pass ${step < 2 ? "your approval" : step < 4 ? "build and testing" : "your launch approval"} before it can sell.` });
  if (ledger.state === "off" || ledger.state === "error") blockers.push({ title: "Payment ledger not readable.", detail: ledger.message });
  const stripe = tools.find((t) => t.id === "stripe");
  if (stripe && stripe.state !== "operational") blockers.push({ title: `Stripe: ${stripe.stateLabel.toLowerCase()}.`, detail: stripe.reason });

  return {
    mission: { code: input.missionCode, name: input.missionName },
    answers: [revenue, customers, time],
    step,
    product: product?.title ?? null,
    blockers,
    tools,
    responsible: initiative.roles.filter((r) => r.kind === "agent").map((r) => input.agentName(r.agentId)),
  };
}
