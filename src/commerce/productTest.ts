import { PROVENANCE_CODE, type IngestBody } from "../library/model";
import { breakEvenSales, ETSY_US_FEES, startupCosts, unitEconomics, type FeeSchedule, type StartupCosts, type StartupItem, type UnitEconomics } from "./economics";
import { blockedTermsIn, type CommerceInitiative, type FounderApproval } from "./initiative";
import type { EvidenceItem } from "./scoring";

// The product test packet (ATLAS-N8N-001 P01, 2027-01-02): the missing link between verified customer
// demand and an approval-ready product test. Leila's "Validate a customer problem" (n8n fLSNv8UT4wgZGlNz)
// plans one cheap demand test and Khaneil records go or no-go; Commerce · Product Lab hand-off
// (ABtXhTwIRF9FkNGv) proposes a shop product. Nothing turned a "go" into one reviewable record with the
// sources, the price and margin assumptions, the success criteria and the objective it serves. This does,
// with fixed rules and no model, and it sends nothing: it returns the Output Library body and the hand-off
// input for a person or a workflow to use after Khaneil approves.

/** Leila's validation result, as recorded after the demand test ran. */
export interface ValidationResult {
  /** Output Library id and version of Leila's validation plan (outputKey benjaire-product-lab:validation-result). */
  libraryOutputId: string;
  libraryVersion: number;
  metric: string;
  threshold: number;
  /** What the test measured. Null until it ran. */
  observed: number | null;
  decision: "go" | "no_go" | "pending";
  /** Only a person's go counts (Khaneil records it in Compass). */
  decidedBy: "person" | "agent" | null;
}

/** What the product test counts as success. Only verified paid orders count (initiative policy). */
export type SuccessMetric = "verified_orders" | "verified_revenue_usd";

export interface ProductTestInput {
  /** A stable code for the test, like PT-001. */
  id: string;
  /** "test" for fixtures and dry runs, "live" for a real proposal. A test packet is never proposed to the shop. */
  provenance: "test" | "live";
  initiative: CommerceInitiative;
  /** The objective it serves, like BJR-001 (atlas.goals code). */
  objectiveCode: string;
  product: {
    title: string;
    /** Buyer-facing text (title, description, tags). Checked against the initiative's blocked marks. */
    publicText: string;
    audience: string;
    /** doc and presentation are what the Product Lab hand-off takes today. */
    productType: string;
    needsInventory: boolean;
  };
  validation: ValidationResult;
  /** Demand, price and competitor evidence, each with where it was seen. */
  evidence: readonly EvidenceItem[];
  pricing: {
    priceUsd: number;
    productionCostUsd: number;
    fees?: FeeSchedule;
    startup: readonly StartupItem[];
  };
  test: {
    channel: string;
    days: number;
    budgetUsd: number;
    success: { metric: SuccessMetric; threshold: number };
    /** An early signal to watch, never counted as success. */
    leadingIndicator?: { metric: string; threshold: number };
    stopRule: string;
  };
  /** Lowest margin after fees and production cost that still makes a test worth running. Default 0.5. */
  minMargin?: number;
}

/** The input Commerce · Product Lab hand-off takes for action "propose" (checked in n8n 2027-01-02). */
export interface HandoffProposal {
  action: "propose";
  month: string;
  title: string;
  product_type: string;
  audience: string;
  price_usd: number;
  why: string;
  notes: string;
}

export interface ProductTestPacket {
  id: string;
  provenance: "test" | "live";
  objectiveCode: string;
  /** True only when every gate passed. Khaneil still approves before anything is listed or spent. */
  ready: boolean;
  blockers: string[];
  economics: UnitEconomics;
  breakEvenSales: number | null;
  startup: StartupCosts;
  sources: { claim: string; kind: EvidenceItem["kind"]; url: string | null; seenOn: string }[];
  successCriteria: string[];
  approvalsNeeded: FounderApproval[];
  markdown: string;
  /** POST /api/hooks/outputs body. Saved only by a person or workflow, never by this module. */
  library: IngestBody;
  /** The Product Lab hand-off input, or null with the reason. Never for a test packet. */
  handoff: HandoffProposal | null;
  handoffNote: string;
}

const HANDOFF_TYPES = ["doc", "presentation"];
const TEST_BUDGET_CAP_USD = 25;
const https = (u: string | null) => !!u && /^https:\/\/[^\s]+$/.test(u);
const usd = (n: number) => `$${n.toFixed(2)}`;
const pct = (n: number) => `${Math.round(n * 100)}%`;

function gates(i: ProductTestInput, econ: UnitEconomics, startup: StartupCosts, minMargin: number): string[] {
  const out: string[] = [];
  const v = i.validation;
  if (!PROVENANCE_CODE.test(i.objectiveCode)) out.push(`Objective code "${i.objectiveCode}" isn't a goal code like BJR-001`);
  if (v.observed == null) out.push("Demand not verified yet: Leila's validation test hasn't been run");
  else if (v.observed < v.threshold) out.push(`Demand not verified: the validation test saw ${v.observed}, below its threshold of ${v.threshold}`);
  if (v.decision !== "go") out.push(v.decision === "no_go" ? "Khaneil recorded no-go on the validation test" : "Khaneil hasn't recorded go on the validation test");
  else if (v.decidedBy !== "person") out.push("The go must be Khaneil's, not an agent's");
  const outside = i.evidence.filter((e) => (e.kind === "observed" || e.kind === "quoted") && https(e.url));
  if (!outside.length) out.push("No outside evidence with a link: at least one observed or quoted source is needed");
  const unlinked = i.evidence.filter((e) => e.kind !== "assumption" && !https(e.url));
  if (unlinked.length) out.push(`${unlinked.length} evidence item(s) claim a fact with no https link; mark them assumptions or add the source`);
  const blocked = blockedTermsIn(i.product.publicText, i.initiative.policies.blockedTerms);
  if (blocked.length) out.push(`Buyer-facing text uses blocked marks: ${blocked.join(", ")}`);
  if (i.product.needsInventory && !i.initiative.policies.inventoryAllowed) out.push("Needs inventory, which the initiative doesn't allow");
  if (econ.contributionUsd <= 0) out.push(`Loses money on each sale (${usd(econ.contributionUsd)} after fees and cost)`);
  else if (econ.margin < minMargin) out.push(`Margin ${pct(econ.margin)} is under the ${pct(minMargin)} floor`);
  if (startup.fitsCeiling === false) out.push(`Startup costs ${usd(startup.knownUsd)} pass the ${usd(i.initiative.policies.capitalLimitUsd)} ceiling`);
  const t = i.test;
  if (!(t.days >= 7 && t.days <= 30)) out.push(`Test runs ${t.days} days; keep it between 7 and 30`);
  if (!(t.budgetUsd >= 0 && t.budgetUsd <= TEST_BUDGET_CAP_USD)) out.push(`Test budget ${usd(t.budgetUsd)} is outside $0 to $${TEST_BUDGET_CAP_USD}`);
  if (!(t.success.threshold > 0) || (t.success.metric === "verified_orders" && !Number.isInteger(t.success.threshold))) out.push("Success needs one positive number (whole orders when counting orders)");
  if (t.stopRule.trim().length < 10) out.push("A stop rule is needed (when to end the test early)");
  return out;
}

function successLines(i: ProductTestInput): string[] {
  const s = i.test.success;
  const what = s.metric === "verified_orders" ? `at least ${s.threshold} verified paid order${s.threshold === 1 ? "" : "s"}` : `at least ${usd(s.threshold)} verified revenue`;
  const lines = [`Success: ${what} on ${i.test.channel} within ${i.test.days} days of Khaneil's launch approval. Only verified transactions count.`];
  if (i.test.leadingIndicator) lines.push(`Early signal (not success): ${i.test.leadingIndicator.metric} of ${i.test.leadingIndicator.threshold} or more.`);
  lines.push(`Stop: ${i.test.stopRule.trim()}`);
  return lines;
}

function renderMarkdown(i: ProductTestInput, p: Omit<ProductTestPacket, "markdown" | "library" | "handoff" | "handoffNote">): string {
  const v = i.validation;
  const L = [
    `# Product test ${i.id} · ${i.product.title}`,
    "",
    `${i.provenance === "test" ? "TEST PACKET (fixture or dry run, not a real proposal). " : ""}Objective ${i.objectiveCode}. Built by fixed rules from Leila's validation result (Output Library ${v.libraryOutputId} v${v.libraryVersion}); no model, nothing published, sent or charged.`,
    "",
    p.ready ? "**Ready for Khaneil's approval.**" : "**Not ready:** " + p.blockers.length + " gate(s) failed.",
    "",
  ];
  if (p.blockers.length) L.push("## What is missing", ...p.blockers.map((b) => `- ${b}`), "");
  L.push(
    "## Demand",
    `- Validation test: ${v.metric}, threshold ${v.threshold}, saw ${v.observed ?? "not run"}; decision ${v.decision.replace("_", "-")}${v.decidedBy ? ` (${v.decidedBy})` : ""}`,
    "",
    "## Sources",
    ...p.sources.map((s) => `- ${s.kind}: ${s.claim}${s.url ? ` (${s.url}, seen ${s.seenOn})` : ` (seen ${s.seenOn}, no link)`}`),
    "",
    "## Price and margin (assumptions until sales prove them)",
    `- Price ${usd(p.economics.priceUsd)}, fees ${usd(p.economics.feesUsd)}, production cost ${usd(p.economics.productionCostUsd)}`,
    `- Left per sale ${usd(p.economics.contributionUsd)} (margin ${pct(p.economics.margin)}); break-even after ${p.breakEvenSales ?? "never (a sale loses money)"} sale(s)`,
    `- Startup known ${usd(p.startup.knownUsd)} of the ${usd(i.initiative.policies.capitalLimitUsd)} ceiling${p.startup.unknownItems.length ? `; unknown: ${p.startup.unknownItems.join(", ")}` : ""}`,
    `- Fee source: ${(i.pricing.fees ?? ETSY_US_FEES).sources.map((s) => `${s.label} (read ${s.readOn})`).join("; ")}`,
    "",
    "## Test",
    `- ${i.test.channel}, ${i.test.days} days, budget ${usd(i.test.budgetUsd)}`,
    ...p.successCriteria.map((s) => `- ${s}`),
    "",
    "## Khaneil approves",
    ...p.approvalsNeeded.map((a) => `- ${a.replace(/_/g, " ")}`),
    "",
    "This is a proposed experiment, not a forecast. No revenue is claimed until verified orders exist.",
  );
  return L.join("\n") + "\n";
}

/** Builds the packet. Same inputs, same packet, so a reviewer can recompute it. `now` is an ISO time. */
export function buildProductTest(i: ProductTestInput, now: string): ProductTestPacket {
  const fees = i.pricing.fees ?? ETSY_US_FEES;
  const economics = unitEconomics(i.pricing.priceUsd, i.pricing.productionCostUsd, fees);
  const startup = startupCosts(i.pricing.startup, i.initiative.policies.capitalLimitUsd);
  const blockers = gates(i, economics, startup, i.minMargin ?? 0.5);
  const approvalsNeeded: FounderApproval[] = ["product_selection", "marketplace_publication"];
  if (i.test.budgetUsd > 0 || startup.knownUsd > 0) approvalsNeeded.unshift("financial_commitment");
  const base = {
    id: i.id,
    provenance: i.provenance,
    objectiveCode: i.objectiveCode,
    ready: blockers.length === 0,
    blockers,
    economics,
    breakEvenSales: breakEvenSales(startup.knownUsd, economics),
    startup,
    sources: i.evidence.map((e) => ({ claim: e.claim, kind: e.kind, url: e.url, seenOn: e.seenOn })),
    successCriteria: successLines(i),
    approvalsNeeded,
  };
  const markdown = renderMarkdown(i, base);
  const library: IngestBody = {
    source: {
      agent: "benjaire-product-lab",
      execution: `product-test-${i.id}-${now.replace(/[^0-9]/g, "").slice(0, 14)}`,
      task: "product-test",
      project: "benjaire",
      producedAt: now,
      via: "atlas",
      goal: PROVENANCE_CODE.test(i.objectiveCode) ? i.objectiveCode : null,
    },
    artifacts: [
      {
        id: `product-test-${i.id.toLowerCase()}.md`,
        outputKey: "benjaire-product-lab:product-test",
        title: `Product test ${i.id}: ${i.product.title}`.slice(0, 200),
        mime: "text/markdown",
        text: markdown,
        summary: (base.ready ? "Ready for Khaneil's approval: " : `Not ready (${blockers.length} gate(s) failed): `) + i.product.title,
        requiresApproval: true,
        category: "recommendations",
        tags: ["product-test", i.provenance, i.objectiveCode.toLowerCase()],
        confidentiality: "internal",
      },
    ],
  };
  let handoff: HandoffProposal | null = null;
  let handoffNote: string;
  if (i.provenance === "test") handoffNote = "Test packet: never proposed to the shop.";
  else if (!base.ready) handoffNote = "Not proposed: gates failed.";
  else if (!HANDOFF_TYPES.includes(i.product.productType)) handoffNote = `The Product Lab hand-off only takes Canva docs and presentations, not "${i.product.productType}"; Khaneil lists this one through the listing package.`;
  else if (!(i.pricing.priceUsd >= 3 && i.pricing.priceUsd <= 200)) handoffNote = "The Product Lab hand-off takes prices from $3 to $200 only.";
  else {
    handoffNote = "Ready to propose after Khaneil approves this packet. The hand-off still emails him to queue or skip it.";
    handoff = {
      action: "propose",
      month: now.slice(0, 7),
      title: i.product.title.slice(0, 120),
      product_type: i.product.productType,
      audience: i.product.audience.slice(0, 200),
      price_usd: i.pricing.priceUsd,
      why: `Validation test met ${i.validation.threshold} (${i.validation.metric}); margin ${pct(economics.margin)}.`.slice(0, 600),
      notes: `Product test ${i.id} for ${i.objectiveCode} (Output Library benjaire-product-lab:product-test). ${successLines(i)[0]}`.slice(0, 1800),
    };
  }
  return { ...base, markdown, library, handoff, handoffNote };
}
