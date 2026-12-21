import type { SensitiveCategory } from "../tasks/types";
import type { N8nWorkflowRuns } from "../n8n/types";
import { FAILED } from "../n8n/types";
import { INTEGRATION_IDS, INTEGRATIONS, type IntegrationId } from "./integrations";

// Integration Intelligence Registry (Commercial Integration Hub, step 1, 2026-12-11).
//
// One profile per outside tool Atlas uses or plans to use. It extends the integration contracts in
// integrations.ts (every contract id has a profile here, checked by the test) instead of starting a
// second list: contracts say how a data source is read; profiles add what it is for, who may use it,
// what it costs, what it may change and what proves it works.
//
// Truth rules:
// - Status is computed from evidence (real n8n runs), never written by hand. A tool with no run seen
//   is never "operational".
// - Quotas, costs and fees are the provider's published numbers, with the date they were checked.
//   Remaining quota is null ("Not documented") until something measures it.
// - Nothing here holds a credential. `credential` says only where one is kept, by name.

/** Lifecycle, weakest first. "not_connected" = no credential anywhere yet. */
export const INTEGRATION_STATES = ["not_connected", "disconnected", "configured", "connected", "verified", "degraded", "operational"] as const;
export type IntegrationState = (typeof INTEGRATION_STATES)[number];

export const STATE_LABEL: Record<IntegrationState, string> = {
  not_connected: "Not connected",
  disconnected: "Disconnected",
  configured: "Configured, never run",
  connected: "Connected, no recent success",
  verified: "Verified (older success)",
  degraded: "Degraded",
  operational: "Operational",
};

export type IntegrationRisk = "low" | "medium" | "high";
export type Priority = "P0" | "P1" | "P2";
/** The registry's own verdict from the Phase 1 check. */
export type Plan = "in_use" | "now" | "later" | "optional" | "apply" | "skip";

export interface IntegrationProfile {
  id: string;
  name: string;
  provider: string;
  /** Contract in integrations.ts when Atlas already reads it. */
  contract: IntegrationId | null;
  purpose: string;
  priority: Priority | null;
  plan: Plan;
  /** What the provider's API can do, in plain words. */
  apiCapabilities: string[];
  /** What Atlas may do with it. Writes always need the approvals listed. */
  access: { read: boolean; write: boolean };
  /** Agents allowed to use it (catalog ids). Empty = none yet. */
  agents: string[];
  /** Capability ids in src/intelligence/capabilities.ts that run through it. */
  capabilities: string[];
  /** Where its credential is kept, by name only. null = no credential exists. */
  credential: { holder: "n8n" | "site-server" | "desktop-keychain" | "none-needed"; name: string } | null;
  /** n8n workflows whose runs are this tool's evidence. */
  evidenceWorkflows: string[];
  /** Published free allowance and fees, with the date checked. */
  quota: { freeAllowance: string; remaining: number | null; checkedOn: string } | null;
  cost: { monthlyUsd: number; fees: string };
  missions: string[];
  risk: IntegrationRisk;
  /** Actions with it that always need Khaneil's approval. */
  approvals: SensitiveCategory[];
  /** Limits or manual steps the API can't do. */
  notes: string[];
}

const CHECKED = "2026-12-11";
const MISSION = "PASSION-001";

// n8n workflow ids (Commerce folder and others), checked live 2026-12-11.
const WF = {
  salesFeed: "mlS4G62If6tl4TGv",
  delivery: "pjj7ORgRjeGGTIFL",
  approve: "nbjCeZ80noaGMzXr",
  shopPage: "ORa0g93GhM4CdKTu",
  designProduct: "Pu57gD8f9Dz9gIbq",
  registrySheet: "JCjTTvb7qZLpVXhs",
} as const;

/** The tools already read through a contract: thin profiles, so every contract is in one registry. */
const CONTRACT_PROFILES: IntegrationProfile[] = (
  [
    ["github", "GitHub", "Repositories, CI and pull requests"],
    ["agent-feed", "Atlas", "Phase results from pipelines outside Atlas"],
    ["live-feed", "Atlas", "Webhook events and agent runs"],
    ["atlas-intel", "Atlas", "Repository Intelligence and engineering review"],
    ["usage-sync", "Atlas", "AI and API usage and estimated spend"],
    ["n8n", "n8n", "Workflow state and recent runs"],
    ["github-security", "GitHub", "Security alert counts"],
  ] as const
).map(([id, provider, purpose]) => ({
  id, name: INTEGRATIONS[id].label, provider, contract: id, purpose, priority: null, plan: "in_use", apiCapabilities: [], access: { read: true, write: false },
  agents: [], capabilities: [], credential: { holder: "site-server", name: "Site secret" }, evidenceWorkflows: [], quota: null,
  cost: { monthlyUsd: 0, fees: "None" }, missions: [], risk: "low", approvals: [], notes: [],
}));

const COMMERCIAL: IntegrationProfile[] = [
  {
    id: "tavily", name: "Tavily", provider: "Tavily", contract: null, purpose: "Market research: demand, competitors, pricing signals",
    priority: "P0", plan: "now", apiCapabilities: ["Web search (basic, advanced)", "Extract page content", "Crawl a site"],
    access: { read: true, write: false }, agents: ["market-research"], capabilities: [], credential: null, evidenceWorkflows: [],
    quota: { freeAllowance: "1,000 credits a month (basic search 1, advanced 2), no card", remaining: null, checkedOn: CHECKED },
    cost: { monthlyUsd: 0, fees: "Pay-as-you-go $0.008/credit past the free allowance: never turned on" }, missions: [MISSION], risk: "low",
    approvals: ["financial"], notes: ["Commercial-use terms to confirm at signup", "Khaneil creates the key and adds it to n8n himself"],
  },
  {
    id: "stripe", name: "Stripe", provider: "Stripe", contract: "stripe-sales", purpose: "Payments, payment links and verified revenue",
    priority: "P0", plan: "in_use", apiCapabilities: ["Products, prices, payment links", "Checkout sessions and signed webhooks", "Charges, refunds, balance transactions"],
    access: { read: true, write: true }, agents: ["commerce-operations-manager", "benjaire-shop-manager", "benjaire-ops-monitor"], capabilities: [],
    credential: { holder: "n8n", name: "Stripe account (read) + stripe commerce (write)" },
    evidenceWorkflows: [WF.salesFeed, WF.delivery, WF.approve, WF.shopPage],
    quota: { freeAllowance: "No monthly fee", remaining: null, checkedOn: CHECKED },
    cost: { monthlyUsd: 0, fees: "US cards 2.9% + $0.30 per sale" }, missions: [MISSION], risk: "high",
    approvals: ["financial", "customer_message"], notes: ["Prices, refunds and payment settings change only from Khaneil's approval form", "Test-mode payments never count as revenue"],
  },
  {
    id: "payhip", name: "Payhip", provider: "Payhip", contract: null, purpose: "Hosted storefront for digital downloads",
    priority: "P0", plan: "optional", apiCapabilities: ["Coupons (create, list)", "License keys (verify, enable, disable)", "Webhooks: paid, refunded, subscription created/deleted"],
    access: { read: true, write: false }, agents: [], capabilities: [], credential: null, evidenceWorkflows: [],
    quota: { freeAllowance: "Free plan, unlimited products", remaining: null, checkedOn: CHECKED },
    cost: { monthlyUsd: 0, fees: "5% per sale on the free plan, plus Stripe/PayPal fees" }, missions: [MISSION], risk: "medium",
    approvals: ["financial", "customer_message"],
    notes: ["No product or sales API: listings are made by hand", "Webhook signature is a hash of the API key, not the payload: a sale counts only after it matches a Stripe charge"],
  },
  {
    id: "posthog", name: "PostHog", provider: "PostHog", contract: null, purpose: "Store visits, funnels and conversion",
    priority: "P1", plan: "later", apiCapabilities: ["Event capture", "Query API", "Web analytics"], access: { read: true, write: false },
    agents: [], capabilities: [], credential: null, evidenceWorkflows: [],
    quota: { freeAllowance: "1M events and 5,000 replays a month, 1 project, no card", remaining: null, checkedOn: CHECKED },
    cost: { monthlyUsd: 0, fees: "None on the free tier" }, missions: [MISSION], risk: "low", approvals: [], notes: ["Needs a store page Atlas controls"],
  },
  {
    id: "brevo", name: "Brevo", provider: "Brevo", contract: null, purpose: "Customer list and consented email marketing",
    priority: "P1", plan: "later", apiCapabilities: ["Contacts", "Transactional and campaign email"], access: { read: true, write: true },
    agents: [], capabilities: [], credential: null, evidenceWorkflows: [],
    quota: { freeAllowance: "300 emails a day, 100,000 contacts", remaining: null, checkedOn: CHECKED },
    cost: { monthlyUsd: 0, fees: "None; free emails carry a Brevo footer" }, missions: [MISSION], risk: "high", approvals: ["customer_message"],
    notes: ["Only consented contacts", "Receipts stay on Resend"],
  },
  {
    id: "google-trends", name: "Google Trends", provider: "Google", contract: null, purpose: "Search demand over time",
    priority: "P1", plan: "apply", apiCapabilities: ["Scaled interest over 5 years, by region (alpha)"], access: { read: true, write: false },
    agents: [], capabilities: [], credential: null, evidenceWorkflows: [], quota: { freeAllowance: "Alpha by application; cost not stated", remaining: null, checkedOn: CHECKED },
    cost: { monthlyUsd: 0, fees: "Not stated" }, missions: [MISSION], risk: "low", approvals: [], notes: ["Khaneil applies for alpha access", "No unofficial scrapers"],
  },
  {
    id: "search-console", name: "Google Search Console", provider: "Google", contract: null, purpose: "Organic search traffic to the store",
    priority: "P1", plan: "later", apiCapabilities: ["Search analytics", "URL inspection"], access: { read: true, write: false },
    agents: [], capabilities: [], credential: null, evidenceWorkflows: [], quota: { freeAllowance: "Free; 1,200 queries a minute per site", remaining: null, checkedOn: CHECKED },
    cost: { monthlyUsd: 0, fees: "None" }, missions: [MISSION], risk: "low", approvals: [], notes: ["Needs a verified property for the store's domain"],
  },
  {
    id: "canva", name: "Canva", provider: "Canva", contract: null, purpose: "Product and listing artwork",
    priority: "P2", plan: "skip", apiCapabilities: ["Designs, exports, brand templates"], access: { read: true, write: true },
    agents: ["commerce-operations-manager"], capabilities: [], credential: { holder: "n8n", name: "Canva account" }, evidenceWorkflows: [WF.designProduct],
    quota: { freeAllowance: "Credits used up", remaining: 0, checkedOn: CHECKED }, cost: { monthlyUsd: 0, fees: "None" }, missions: [], risk: "medium",
    approvals: ["customer_message"], notes: ["Private API apps need Canva Enterprise", "Orshot (free) and Blender cover artwork"],
  },
  {
    id: "instagram", name: "Instagram", provider: "Meta", contract: null, purpose: "Publish Benjaire Reels and read their insights (ATLAS-MKT-001)",
    priority: "P1", plan: "apply", apiCapabilities: ["Publish Reels to a professional account (Instagram API with Instagram Login)", "Read media insights"], access: { read: true, write: true },
    agents: ["benjaire-inquiry-manager", "benjaire-ops-monitor"], capabilities: [], credential: null, evidenceWorkflows: [],
    quota: { freeAllowance: "100 API-published posts per 24 hours", remaining: null, checkedOn: "2026-12-20" }, cost: { monthlyUsd: 0, fees: "None" }, missions: ["MKT-001"], risk: "high",
    approvals: ["customer_message"], notes: ["Needs a professional (business or creator) account", "Scopes: instagram_business_basic, instagram_business_content_publish only", "Video must be at a public HTTPS URL when Meta fetches it", "Not connected: manual publishing package until it is"],
  },
  {
    id: "tiktok", name: "TikTok", provider: "TikTok", contract: null, purpose: "Upload Benjaire videos as drafts, later publish, and read results (ATLAS-MKT-001)",
    priority: "P1", plan: "apply", apiCapabilities: ["Content Posting API: upload to the creator's inbox as a draft", "Direct post after TikTok's app audit"], access: { read: true, write: true },
    agents: ["benjaire-inquiry-manager", "benjaire-ops-monitor"], capabilities: [], credential: null, evidenceWorkflows: [],
    quota: { freeAllowance: "Free API; unaudited apps post private only", remaining: null, checkedOn: "2026-12-20" }, cost: { monthlyUsd: 0, fees: "None" }, missions: ["MKT-001"], risk: "high",
    approvals: ["customer_message"], notes: ["Scopes: user.info.basic, video.upload (video.publish only after the audit)", "PULL_FROM_URL needs a verified domain", "Not connected: manual publishing package until it is"],
  },
  {
    id: "youtube", name: "YouTube Shorts", provider: "Google", contract: null, purpose: "Optional third channel for the same vertical videos",
    priority: "P2", plan: "later", apiCapabilities: ["Upload videos (YouTube Data API)"], access: { read: true, write: true },
    agents: [], capabilities: [], credential: null, evidenceWorkflows: [], quota: null, cost: { monthlyUsd: 0, fees: "None" }, missions: [], risk: "medium",
    approvals: ["customer_message"], notes: ["Not authorized by Khaneil yet"],
  },
  {
    id: "ollama", name: "Ollama", provider: "Ollama", contract: null, purpose: "Low-cost local model runs",
    priority: "P2", plan: "skip", apiCapabilities: ["Local chat and embeddings API"], access: { read: true, write: false },
    agents: [], capabilities: [], credential: null, evidenceWorkflows: [], quota: { freeAllowance: "Free software (MIT license)", remaining: null, checkedOn: CHECKED },
    cost: { monthlyUsd: 0, fees: "None" }, missions: [], risk: "low", approvals: [], notes: ["n8n Cloud can't reach a Mac-only server without a tunnel"],
  },
  {
    id: "printful", name: "Printful", provider: "Printful", contract: null, purpose: "Print-on-demand physical products",
    priority: "P2", plan: "skip", apiCapabilities: ["Products, mockups, orders, shipping rates"], access: { read: true, write: true },
    agents: [], capabilities: [], credential: null, evidenceWorkflows: [], quota: { freeAllowance: "No monthly fee", remaining: null, checkedOn: CHECKED },
    cost: { monthlyUsd: 0, fees: "Product, printing and shipping charged per order" }, missions: [], risk: "high", approvals: ["financial"],
    notes: ["Every order spends money", "Mission is digital-first"],
  },
  {
    id: "merchant-center", name: "Google Merchant Center", provider: "Google", contract: null, purpose: "Product listings in Google Shopping",
    priority: "P2", plan: "skip", apiCapabilities: ["Product feed", "Listing status"], access: { read: true, write: true },
    agents: [], capabilities: [], credential: null, evidenceWorkflows: [], quota: { freeAllowance: "Free listings", remaining: null, checkedOn: CHECKED },
    cost: { monthlyUsd: 0, fees: "None for free listings" }, missions: [], risk: "medium", approvals: ["customer_message"],
    notes: ["eBooks and digital books are not allowed in Shopping ads", "Revisit with a physical product"],
  },
  {
    id: "google-sheets", name: "Google Sheets", provider: "Google", contract: null, purpose: "Shared records (agent registry sheet)",
    priority: "P2", plan: "in_use", apiCapabilities: ["Read and update rows"], access: { read: true, write: true },
    agents: [], capabilities: [], credential: { holder: "n8n", name: "Google Sheets account" }, evidenceWorkflows: [WF.registrySheet],
    quota: { freeAllowance: "Free", remaining: null, checkedOn: CHECKED }, cost: { monthlyUsd: 0, fees: "None" }, missions: [], risk: "low", approvals: [],
    notes: ["Update existing sheets in place; never make new ones", "The Atlas database stays the source of truth"],
  },
];

export const INTEGRATION_REGISTRY: readonly IntegrationProfile[] = [...CONTRACT_PROFILES, ...COMMERCIAL];

export const profileFor = (id: string): IntegrationProfile | undefined => INTEGRATION_REGISTRY.find((p) => p.id === id);

/** Contract ids with no profile. Always empty (the test checks), so the registry covers every contract. */
export const unprofiledContracts = (): IntegrationId[] =>
  INTEGRATION_IDS.filter((id) => !INTEGRATION_REGISTRY.some((p) => p.contract === id));

export interface IntegrationStatus {
  state: IntegrationState;
  lastSuccessAt: string | null;
  /** Plain reason, shown beside the state. */
  reason: string;
}

/** A success older than this is "verified", not "operational". */
export const FRESH_MS = 14 * 24 * 60 * 60_000;

const finished = (w: N8nWorkflowRuns) => w.runs.filter((r) => r.status !== "running" && r.status !== "waiting" && r.status !== "new");

/**
 * The state from evidence only. `runs` is the live n8n summary, or null when n8n couldn't be read
 * (then nothing can be proved, so a credentialed tool stays "configured" at best).
 */
export function integrationStatus(p: IntegrationProfile, runs: readonly N8nWorkflowRuns[] | null, now: number): IntegrationStatus {
  if (!p.credential) return { state: "not_connected", lastSuccessAt: null, reason: "No credential anywhere yet" };
  if (!p.evidenceWorkflows.length) return { state: "configured", lastSuccessAt: null, reason: "No workflow uses it yet, so nothing proves it works" };
  if (!runs) return { state: "configured", lastSuccessAt: null, reason: "n8n couldn't be read, so no run evidence" };
  const ws = runs.filter((w) => p.evidenceWorkflows.includes(w.id));
  if (!ws.length) return { state: "disconnected", lastSuccessAt: null, reason: "None of its workflows exist in n8n" };
  const active = ws.filter((w) => w.active);
  if (!active.length) return { state: "disconnected", lastSuccessAt: null, reason: "All of its workflows are switched off" };
  const done = active.flatMap(finished);
  const successes = done.filter((r) => r.status === "success" && r.startedAt).map((r) => r.startedAt!).sort();
  const lastSuccessAt = successes.length ? successes[successes.length - 1] : null;
  const newestFailed = active.some((w) => {
    const last = finished(w)[0];
    return !!last && FAILED.has(last.status);
  });
  if (newestFailed) return { state: "degraded", lastSuccessAt, reason: "A workflow's newest run failed" };
  if (!lastSuccessAt) {
    const hidden = active.every((w) => w.savesSuccess === false);
    return { state: "connected", lastSuccessAt: null, reason: hidden ? "Successful runs aren't saved in n8n, so none can be shown" : "Switched on, no successful run in n8n's recent history" };
  }
  if (now - Date.parse(lastSuccessAt) > FRESH_MS) return { state: "verified", lastSuccessAt, reason: "Worked before, no success in the last 14 days" };
  return { state: "operational", lastSuccessAt, reason: "Successful run in the last 14 days" };
}

/** Commercial tools an agent may use, for capability-based tool discovery. */
export const toolsForAgent = (agentId: string): IntegrationProfile[] => INTEGRATION_REGISTRY.filter((p) => p.agents.includes(agentId));
