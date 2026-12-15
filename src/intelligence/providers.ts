// Intelligence providers: the model providers Atlas may call, their list prices, and the gateway's
// spending rules for the agents in the multi-provider pilot (Khaneil, 2026-12-08). One source of
// truth: routing.ts reads its prices from here, the site's gateway (server/intelligence/gateway.ts)
// enforces the budgets, and ops/claude-steps/engine.cjs carries a copy of the prices that a test
// keeps equal to this file.
//
// Prices are published list prices, used only for estimates and for stopping before a cap. Billed
// cost always comes from the provider's own console. Checked 2026-12-08:
//   Anthropic https://platform.claude.com/docs/en/about-claude/pricing
//   OpenAI    https://developers.openai.com/api/docs/pricing

export const PROVIDERS = ["anthropic", "openai"] as const;
export type ProviderId = (typeof PROVIDERS)[number];

export const PROVIDER_LABEL: Record<ProviderId, string> = { anthropic: "Anthropic (Claude)", openai: "OpenAI (GPT)" };

/** light: tier 1. advanced: tier 2. code: tier 2 code work. frontier: tier 2 high-value work only. */
export type ModelSlot = "light" | "advanced" | "code" | "frontier";

export interface ModelPrice {
  model: string;
  provider: ProviderId;
  inputPerM: number;
  outputPerM: number;
  /** Cached input, when the provider discounts it. */
  cachedInputPerM?: number;
}

export const PROVIDER_MODELS: Readonly<Record<ProviderId, Readonly<Record<ModelSlot, ModelPrice>>>> = {
  anthropic: {
    light: { model: "claude-haiku-5-5", provider: "anthropic", inputPerM: 0.1, outputPerM: 0.5 },
    advanced: { model: "claude-sonnet-5-5", provider: "anthropic", inputPerM: 2, outputPerM: 10 },
    code: { model: "claude-opus-5-5", provider: "anthropic", inputPerM: 4, outputPerM: 20 },
    frontier: { model: "claude-sonnet-5-5", provider: "anthropic", inputPerM: 2, outputPerM: 10 },
  },
  openai: {
    light: { model: "gpt-6-luna", provider: "openai", inputPerM: 0.1, cachedInputPerM: 0.01, outputPerM: 0.5 },
    advanced: { model: "gpt-6.1-terra", provider: "openai", inputPerM: 1, cachedInputPerM: 0.05, outputPerM: 5 },
    code: { model: "gpt-6.1-terra", provider: "openai", inputPerM: 1, cachedInputPerM: 0.05, outputPerM: 5 },
    frontier: { model: "gpt-6.2-sol", provider: "openai", inputPerM: 2, cachedInputPerM: 0.1, outputPerM: 10 },
  },
};

/** OpenAI's hosted web search tool: $10 per 1,000 calls, plus the search content billed as input tokens. */
export const OPENAI_WEB_SEARCH_USD_PER_CALL = 0.01;
/** Claude web search: $10 per 1,000 searches (Anthropic pricing, checked 2026-12-09). */
export const ANTHROPIC_WEB_SEARCH_USD_PER_CALL = 0.01;

/** Every model the gateway knows, by name, for pricing a provider-reported usage line. */
export function priceOfModel(model: string): ModelPrice | null {
  const m = model.toLowerCase();
  for (const p of PROVIDERS) for (const slot of Object.values(PROVIDER_MODELS[p])) if (m === slot.model || m.startsWith(`${slot.model}-`)) return slot;
  return null;
}

export function costUsd(p: ModelPrice | null, input: number, output: number, cachedInput = 0, searches = 0): number {
  if (!p) return 0;
  const fresh = Math.max(0, input - cachedInput);
  const usd = (fresh * p.inputPerM + cachedInput * (p.cachedInputPerM ?? p.inputPerM) + output * p.outputPerM) / 1_000_000 + searches * (p.provider === "openai" ? OPENAI_WEB_SEARCH_USD_PER_CALL : ANTHROPIC_WEB_SEARCH_USD_PER_CALL);
  return Math.round(usd * 1_000_000) / 1_000_000;
}

// ── The four intelligence modes ─────────────────────────────────────────────

export const MODES = ["independent", "research", "validation", "collaborative"] as const;
export type IntelligenceMode = (typeof MODES)[number];

export interface ModeRule {
  label: string;
  /** Plain words for the dashboard and docs. */
  what: string;
  /** Model calls one run may make in this mode. Bounded: no open-ended loops. */
  maxCalls: number;
  /** Web searches one run may make (OpenAI hosted tool). */
  maxSearches: number;
  /** The capability in AGENT_GRANTS an agent needs for this mode. */
  capability: string;
}

export const MODE_RULES: Readonly<Record<IntelligenceMode, ModeRule>> = {
  independent: { label: "Independent reasoning", what: "One provider answers alone.", maxCalls: 1, maxSearches: 0, capability: "intelligence.reason" },
  research: { label: "Research and learning", what: "One provider with web search; every source is kept with the finding.", maxCalls: 1, maxSearches: 3, capability: "intelligence.research" },
  validation: { label: "Cross-provider validation", what: "One provider produces, the other grades it blind against a fixed rubric.", maxCalls: 2, maxSearches: 0, capability: "intelligence.validate" },
  collaborative: { label: "Collaborative problem-solving", what: "Draft, critique, revise: at most three calls under one cap.", maxCalls: 3, maxSearches: 0, capability: "intelligence.collaborate" },
};

// ── Spending rules ──────────────────────────────────────────────────────────

export interface ProviderBudget {
  /** The hard limit set on the provider's own console for the project or workspace the key belongs to. */
  platformLimitUsd: number;
  /** Where Atlas stops, below the platform limit, because provider enforcement lags. */
  atlasStopUsd: number;
  where: { label: string; url: string };
  /** The Pages variable that must be "on" before the gateway allows any call to this provider. */
  enableVar: string;
}

export const PROVIDER_BUDGETS: Readonly<Record<ProviderId, ProviderBudget>> = {
  // Khaneil, 2026-12-15: OpenAI back on with minimal usage. Claude stays first for every agent; GPT is the
  // fallback and the independent second opinion in validation runs. Set the "Atlas agents" project hard
  // limit to $5 on OpenAI's console; Atlas stops at $4.
  openai: { platformLimitUsd: 5, atlasStopUsd: 4, where: { label: "OpenAI project limits", url: "https://platform.openai.com/settings/" }, enableVar: "INTELLIGENCE_OPENAI" },
  // Khaneil, 2026-12-08: gateway Claude calls share Benjaire's n8n key (workspace benjaire-flow, $5 a month), which
  // also pays for Flow intake and the four Claude steps. Khaneil, 2026-12-09 (Claude only for paid agent work): the gateway keeps
  // its Claude calls to $2.50 of it.
  // That key expires 2026-12-28.
  anthropic: { platformLimitUsd: 5, atlasStopUsd: 2.5, where: { label: "Claude Console workspaces", url: "https://platform.claude.com/settings/workspaces" }, enableVar: "INTELLIGENCE_ANTHROPIC" },
};

/** Worst-case cost of one model call, by slot. A request estimated over this isn't sent. */
export const CALL_CAP_USD: Readonly<Record<ModelSlot, number>> = { light: 0.02, advanced: 0.1, code: 0.1, frontier: 0.15 };
/** Retries after the first attempt, only on 429 (not a spend limit) or 5xx, after RETRY_WAIT_MS. */
export const MAX_RETRIES = 1;
export const RETRY_WAIT_MS = 5_000;
/** A reservation not reported back in this time counts at its estimate until the month ends. */
export const RESERVATION_TTL_MS = 30 * 60_000;

export interface AgentIntelligence {
  /** Providers in order of preference. The gateway falls back down this list, never past it. */
  providers: readonly ProviderId[];
  /** Monthly USD the agent may spend with each provider through the gateway. */
  monthlyUsd: Partial<Record<ProviderId, number>>;
  /** Runs (distinct run ids) a day. */
  runsPerDay: number;
  /** May use the frontier slot for tier 2 work. Frontier models are for high-value work only. */
  frontier: boolean;
  /** Why the agent is in the pilot and what it may do there, in plain words. */
  note: string;
}

/**
 * The six pilot agents (Khaneil's brief, 2026-12-08; minimal OpenAI usage, 2026-12-15). Claude is first
 * for every agent that has a Claude share, so GPT runs only as a fallback or when a validation run asks
 * for the other provider. OpenAI shares add up to $3.50 under the $4 Atlas stop and the $5 platform
 * limit. Anthropic shares add up to $2.25, under the gateway's $2.50 share of Benjaire's $5 workspace.
 */
export const AGENT_INTELLIGENCE: Readonly<Record<string, AgentIntelligence>> = {
  "atlas-executive": { providers: ["anthropic", "openai"], monthlyUsd: { anthropic: 0.5, openai: 1 }, runsPerDay: 4, frontier: true, note: "Plans and checks objectives; GPT gives an independent second view." },
  "market-research": { providers: ["anthropic", "openai"], monthlyUsd: { anthropic: 1.25, openai: 0.75 }, runsPerDay: 4, frontier: true, note: "Nadia: price and market facts with sources." },
  "career-studio-lead": { providers: ["anthropic", "openai"], monthlyUsd: { anthropic: 0.25, openai: 0.5 }, runsPerDay: 4, frontier: false, note: "Grace: role requirements; counts and roles only, never a resume." },
  "development-hub-lead": { providers: ["anthropic", "openai"], monthlyUsd: { anthropic: 0.25, openai: 0.75 }, runsPerDay: 4, frontier: true, note: "Elijah: learning plans checked across providers." },
  "atlas-release-manager": { providers: ["openai"], monthlyUsd: { openai: 0.25 }, runsPerDay: 2, frontier: false, note: "Daniel: review-only second opinion on release notes; never fixes or merges." },
  "documentation-lead": { providers: ["openai"], monthlyUsd: { openai: 0.25 }, runsPerDay: 2, frontier: false, note: "Eleanor: review-only docs drift check; never edits." },
};

/** Total the pilot agents may spend with a provider each month. */
export const allocatedUsd = (provider: ProviderId) => Object.values(AGENT_INTELLIGENCE).reduce((s, a) => s + (a.monthlyUsd[provider] ?? 0), 0);
