import { type ModelSlot, PROVIDER_MODELS } from "./providers";

// The Claude model each AI agent works with, chosen by its role (Khaneil, 2026-12-31: "Assign all agents a
// claude model that best align with their purpose position etc."). One entry per AI agent in the catalog;
// src/consistency/agdc.test.ts fails when an AI agent has none or an entry names an agent the catalog lacks.
//
// What the assignment does:
// - It is the agent's model for tier 2 work (analysis, planning, writing, code) through the intelligence
//   gateway: routing.ts prices and names this model instead of the shared slot default.
// - Tier 1 work (quick reads, classification, the crews' high-volume calls) stays on Claude Haiku whatever
//   the assignment, so the volume work keeps costing what it did.
// - It never adds a provider, a budget or a capability: the agent's monthly share in providers.ts
//   AGENT_INTELLIGENCE, the per-call caps and the Atlas stop still decide whether a call is sent.
// - n8n workflows and the Mac app's own reviews name their models in their own code; the `today` line
//   says where they still differ, so no tab claims a model a run doesn't use.

export const CLAUDE_TIERS = ["opus", "sonnet", "haiku", "none"] as const;
export type ClaudeTier = (typeof CLAUDE_TIERS)[number];

/** The Claude model behind each tier. Fable 5.2 is left out on purpose: twice Opus's price ($8/$40 per M). */
export const CLAUDE_TIER_MODEL: Readonly<Record<Exclude<ClaudeTier, "none">, string>> = {
  opus: PROVIDER_MODELS.anthropic.code.model,
  sonnet: PROVIDER_MODELS.anthropic.advanced.model,
  haiku: PROVIDER_MODELS.anthropic.light.model,
};

export const CLAUDE_TIER_LABEL: Readonly<Record<ClaudeTier, string>> = {
  opus: "Claude Opus 5.6",
  sonnet: "Claude Sonnet 5.6",
  haiku: "Claude Haiku 5.5",
  none: "No model (on purpose)",
};

export interface AgentModel {
  tier: ClaudeTier;
  /** Why this model fits the agent's role, in plain words. */
  why: string;
  /** Where a run still uses another model today, until that workflow moves. Omitted when nothing differs. */
  today?: string;
}

export const AGENT_MODELS: Readonly<Record<string, AgentModel>> = {
  // Opus: the deepest reasoning, for code and money.
  "atlas-engineering-review": { tier: "opus", why: "Margaret reviews every repository's code, CI and security at once; missed problems are costly.", today: "The Mac app's review still calls Claude Sonnet 5.5 by default (Opus 5.5 for deep reviews)." },
  "atlas-release-manager": { tier: "opus", why: "Daniel decides whether a change is safe to release to Khaneil's Mac." },
  "site-builder": { tier: "opus", why: "Nina writes website code and pull requests that Khaneil merges.", today: "Works in Khaneil's Claude Code sessions, which choose their own model." },
  "trade-desk": { tier: "opus", why: "Marcus studies Khaneil's investments; careful reasoning matters most with money. Read only, never advice.", today: "Works in Khaneil's Claude Code sessions, which choose their own model." },
  // Sonnet: analysis, strategy and writing.
  "agent-operations-lead": { tier: "sonnet", why: "Yusuf is Chief of Staff: he ranks gaps and plans department work. His quick Ask Atlas reads stay on Haiku." },
  "benjaire-product-lab": { tier: "sonnet", why: "Leila leads product research and makes the final recommendation. Her crew's many calls stay on Haiku.", today: "Her monthly n8n agent still calls Claude Sonnet 5.5." },
  "benjaire-product-lab-scoring": { tier: "sonnet", why: "Scores ideas against Benjaire's weighted scorecard; judgment over speed.", today: "Its n8n step still calls Claude Sonnet 5.5." },
  "benjaire-product-lab-brief": { tier: "sonnet", why: "Writes the decision-ready product brief Khaneil reads.", today: "Its n8n step still calls Claude Sonnet 5.5." },
  "benjaire-ops-monitor": { tier: "sonnet", why: "Andre analyzes Benjaire's business performance and writes the monthly memo. His crew's calls stay on Haiku." },
  "market-research": { tier: "sonnet", why: "Nadia turns market and price facts into analysis with sources.", today: "Her weekly n8n price facts step uses Claude Haiku 5.5." },
  "commerce-operations-manager": { tier: "sonnet", why: "Sofia runs the commerce pipeline: listings, designs and copy buyers see.", today: "The commerce n8n workflow still calls Claude Sonnet 5.5." },
  "career-studio-lead": { tier: "sonnet", why: "Grace plans Khaneil's career moves from role requirements; strategy, not lookup." },
  "development-hub-lead": { tier: "sonnet", why: "Elijah builds learning plans and certification paths." },
  "repo-intelligence": { tier: "sonnet", why: "Samuel writes structured repository health reports from GitHub facts.", today: "The Mac app's report still calls Claude Sonnet 5.5." },
  "soc-detection-lead": { tier: "sonnet", why: "Connor weighs security risks; a missed risk is costly. His daily triage and crew review stay on Haiku." },
  "documentation-lead": { tier: "sonnet", why: "Eleanor checks documents for drift and gaps; careful reading and clear writing." },
  "github-profile-manager": { tier: "sonnet", why: "Jordan writes Khaneil's public GitHub profile; quality writing for a public page.", today: "Its n8n workflow uses Claude Haiku 5.5." },
  "benjaire-inquiry-manager": { tier: "sonnet", why: "Claire answers Benjaire's clients; replies need care. Sorting inquiries stays on Haiku.", today: "Flow intake classifies inquiries with Claude Haiku 5.5." },
  // Haiku: fast, fixed-format work.
  "atlas-health-monitor": { tier: "haiku", why: "Priya counts what Atlas reads and lists problems; fast and fixed-format." },
  "benjaire-product-lab-research": { tier: "haiku", why: "Gathers 6 to 10 product ideas with dated demand signals; search-heavy, many calls.", today: "Its n8n step still calls Claude Sonnet 5.5." },
  "benjaire-product-lab-competitors": { tier: "haiku", why: "Maps who already sells each idea and their prices; fact gathering.", today: "Its n8n step still calls Claude Sonnet 5.5." },
  "benjaire-product-lab-customers": { tier: "haiku", why: "Collects buyer pains and triggers in their own words; fact gathering.", today: "Its n8n step still calls Claude Sonnet 5.5." },
  // No model, on purpose.
  "benjaire-shop-manager": { tier: "none", why: "Mateo's buyer emails are fixed text that Khaneil approves; no model keeps them predictable." },
};

/** The Claude model id an agent's tier 2 work uses, or null when it has no assignment or none on purpose. */
export function assignedClaudeModel(agent: string): string | null {
  const a = AGENT_MODELS[agent];
  return a && a.tier !== "none" ? CLAUDE_TIER_MODEL[a.tier] : null;
}

/** The provider slot the assignment maps to, for pricing and limits. */
export function assignedSlot(agent: string): ModelSlot | null {
  const a = AGENT_MODELS[agent];
  if (!a || a.tier === "none") return null;
  return a.tier === "opus" ? "code" : a.tier === "sonnet" ? "advanced" : "light";
}
