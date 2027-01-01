// Intelligence providers: the model providers Atlas may call, their list prices, and the gateway's
// spending rules for the agents in the multi-provider pilot (Khaneil, 2026-12-08). One source of
// truth: routing.ts reads its prices from here, the site's gateway (server/intelligence/gateway.ts)
// enforces the budgets, and ops/claude-steps/engine.cjs carries a copy of the prices that a test
// keeps equal to this file.
//
// Prices are published list prices, used only for estimates and for stopping before a cap. Billed
// cost always comes from the provider's own console. Checked 2026-12-08 (Claude rechecked 2026-12-31):
//   Anthropic https://platform.claude.com/docs/en/about-claude/pricing
//   OpenAI    https://developers.openai.com/api/docs/pricing

export const PROVIDERS = ["anthropic", "openai", "gemini"] as const;
export type ProviderId = (typeof PROVIDERS)[number];

export const PROVIDER_LABEL: Record<ProviderId, string> = { anthropic: "Anthropic (Claude)", openai: "OpenAI (GPT)", gemini: "Google (Gemini, free tier)" };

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
    // Khaneil, 2026-12-31 ("assign all agents a claude model"): the 5.6 Sonnet and Opus, same list price as 5.5.
    advanced: { model: "claude-sonnet-5-6", provider: "anthropic", inputPerM: 2, outputPerM: 10 },
    code: { model: "claude-opus-5-6", provider: "anthropic", inputPerM: 4, outputPerM: 20 },
    frontier: { model: "claude-sonnet-5-6", provider: "anthropic", inputPerM: 2, outputPerM: 10 },
  },
  openai: {
    light: { model: "gpt-6-luna", provider: "openai", inputPerM: 0.1, cachedInputPerM: 0.01, outputPerM: 0.5 },
    advanced: { model: "gpt-6.1-terra", provider: "openai", inputPerM: 1, cachedInputPerM: 0.05, outputPerM: 5 },
    code: { model: "gpt-6.1-terra", provider: "openai", inputPerM: 1, cachedInputPerM: 0.05, outputPerM: 5 },
    frontier: { model: "gpt-6.2-sol", provider: "openai", inputPerM: 2, cachedInputPerM: 0.1, outputPerM: 10 },
  },
  // INTEL-001 (2026-12-18): free tier only, so every price is $0. Defaults only: the site reads the
  // models it may use from GEMINI_FREE_MODELS below, never from a paid list.
  gemini: {
    light: { model: "gemini-3.5-flash-lite", provider: "gemini", inputPerM: 0, outputPerM: 0 },
    advanced: { model: "gemini-3.8-flash", provider: "gemini", inputPerM: 0, outputPerM: 0 },
    code: { model: "gemini-3.8-flash", provider: "gemini", inputPerM: 0, outputPerM: 0 },
    frontier: { model: "gemini-3.8-flash", provider: "gemini", inputPerM: 0, outputPerM: 0 },
  },
};

/** OpenAI's hosted web search tool: $10 per 1,000 calls, plus the search content billed as input tokens. */
export const OPENAI_WEB_SEARCH_USD_PER_CALL = 0.01;
/** Claude web search: $10 per 1,000 searches (Anthropic pricing, checked 2026-12-09). */
export const ANTHROPIC_WEB_SEARCH_USD_PER_CALL = 0.01;

/**
 * Claude models Atlas still prices but no slot names: the 5.5 Sonnet and Opus that n8n workflows and the Mac
 * app's own reviews may still call until they move to 5.6. Same list prices (checked 2026-12-31).
 */
export const OTHER_CLAUDE_MODELS: readonly ModelPrice[] = [
  { model: "claude-sonnet-5-5", provider: "anthropic", inputPerM: 2, outputPerM: 10 },
  { model: "claude-opus-5-5", provider: "anthropic", inputPerM: 4, outputPerM: 20 },
];

/** Every model the gateway knows, by name, for pricing a provider-reported usage line. */
export function priceOfModel(model: string): ModelPrice | null {
  const m = model.toLowerCase();
  const known = [...PROVIDERS.flatMap((p) => Object.values(PROVIDER_MODELS[p])), ...OTHER_CLAUDE_MODELS];
  for (const slot of known) if (m === slot.model || m.startsWith(`${slot.model}-`)) return slot;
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
  // Khaneil, 2026-12-08: gateway Claude calls share Benjaire's n8n key (workspace benjaire-flow, $25 a month, read from the
  // Claude Console on 2026-12-26; Atlas had $5 on record), which
  // also pays for Flow intake and the four Claude steps. Khaneil, 2026-12-09 (Claude only for paid agent work): the gateway keeps
  // its Claude calls to $2.50 of it. Khaneil, 2026-12-30 2:07 PM ET ("update claude to 10 dollars a month"): Yusuf's
  // share goes to $10, so the gateway stop rises to $12.50, the sum of all Claude shares, still half the $25 workspace limit.
  // Khaneil replaced that key on 2026-12-26 (the old one expired 2026-12-28).
  // Khaneil, 2026-12-30 (card "Crews: Claude first, Gemini backup"): +$1.00 for the three crew agents' Claude
  // shares (Leila $0.50, Andre $0.40, Connor $0.10) on top of 12.5 (PR 876, Yusuf's $10).
  // Khaneil's card 2026-12-31 ("Yes, both"): +$0.50 for Daniel's and Eleanor's Claude shares, so 14.
  anthropic: { platformLimitUsd: 25, atlasStopUsd: 14, where: { label: "Claude Console workspaces", url: "https://platform.claude.com/settings/workspaces" }, enableVar: "INTELLIGENCE_ANTHROPIC" },
  // INTEL-001 (Khaneil, 2026-12-18): $0. Free-tier Google AI Studio project only, no billing account.
  // The site holds the key and calls Gemini itself (server/intelligence/gemini.ts); n8n never does.
  gemini: { platformLimitUsd: 0, atlasStopUsd: 0, where: { label: "Google AI Studio rate limits", url: "https://aistudio.google.com/rate-limit" }, enableVar: "INTELLIGENCE_GEMINI" },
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
  /**
   * Larger tier 1 (light model) limits for this agent, in tokens. The CrewAI crews send public pages and
   * earlier answers, which don't fit tier 1's default 8,000 in / 1,000 out; the call cap still applies.
   */
  lightLimits?: { input: number; output: number };
}

/**
 * The six pilot agents (Khaneil's brief, 2026-12-08; minimal OpenAI usage, 2026-12-15). Claude is first
 * for every agent that has a Claude share, so GPT runs only as a fallback or when a validation run asks
 * for the other provider. OpenAI shares add up to $3.50 under the $4 Atlas stop and the $5 platform
 * limit. Anthropic shares stay within $1 of the Atlas stop below ($14.00: $12.50 with Yusuf's $10 from PR 876, plus the crews' $1.00, 2026-12-30, plus Daniel's and Eleanor's $0.50, 2026-12-31).
 */
export const AGENT_INTELLIGENCE: Readonly<Record<string, AgentIntelligence>> = {
  "atlas-executive": { providers: ["anthropic", "openai"], monthlyUsd: { anthropic: 0.5, openai: 1 }, runsPerDay: 4, frontier: true, note: "Plans and checks objectives; GPT gives an independent second view." },
  "market-research": { providers: ["anthropic", "openai"], monthlyUsd: { anthropic: 1.25, openai: 0.75 }, runsPerDay: 4, frontier: true, note: "Nadia: price and market facts with sources." },
  "career-studio-lead": { providers: ["anthropic", "openai"], monthlyUsd: { anthropic: 0.25, openai: 0.5 }, runsPerDay: 4, frontier: false, note: "Grace: role requirements; counts and roles only, never a resume." },
  "development-hub-lead": { providers: ["anthropic", "openai"], monthlyUsd: { anthropic: 0.25, openai: 0.75 }, runsPerDay: 4, frontier: true, note: "Elijah: learning plans checked across providers." },
  // Khaneil's card 2026-12-31 ("Yes, both"): Daniel and Eleanor get a Claude share ($0.25 each) and ask Claude first; GPT stays the fallback.
  "atlas-release-manager": { providers: ["anthropic", "openai"], monthlyUsd: { anthropic: 0.25, openai: 0.25 }, runsPerDay: 2, frontier: false, note: "Daniel: review-only check of release notes (Claude first, GPT as fallback); never fixes or merges." },
  "documentation-lead": { providers: ["anthropic", "openai"], monthlyUsd: { anthropic: 0.25, openai: 0.25 }, runsPerDay: 2, frontier: false, note: "Eleanor: review-only docs drift check (Claude first, GPT as fallback); never edits." },
  // Khaneil's card 2026-12-21 ("Claude, a few cents a run"): Samuel's repository health report on the Oracle worker.
  "agent-operations-lead": { providers: ["anthropic"], monthlyUsd: { anthropic: 10 }, runsPerDay: 40, frontier: false, lightLimits: { input: 24_000, output: 2_000 }, note: "Yusuf: reads an Ask Atlas request the word rules can't match and names the department work it needs (Claude Haiku, about $0.001 a request). His executive assessment on the Oracle worker (EXEC-ASSESS-001) uses this share first (Claude Haiku, capped at $0.01 a step), with Gemini's free tier as the backup; plans nothing himself. He also studies books Khaneil adds to the Learning Library, one chapter-sized call at a time (light slot, up to 24,000 tokens in), capped at $0.10 a book (ATLAS-LEARN-001)." },
  // Khaneil, 2026-12-30 (card "Crews: Claude first, Gemini backup", after Gemini's free daily quota stopped
  // ATLAS-019): the CrewAI crews ask Claude Haiku first and Gemini's free tier only if Claude can't answer
  // (server/runtime/crew.ts CREW_ROUTE). Each crew call is its own gateway run, so runsPerDay counts calls: one run plus its three automatic retries.
  "benjaire-product-lab": { providers: ["anthropic"], monthlyUsd: { anthropic: 0.5 }, runsPerDay: 36, frontier: false, lightLimits: { input: 24_000, output: 4_000 }, note: "Leila: her six-specialist product research crew on the Oracle worker (Claude Haiku, about 2 cents a run); Gemini's free tier is the backup. Recommends only." },
  "benjaire-ops-monitor": { providers: ["anthropic"], monthlyUsd: { anthropic: 0.4 }, runsPerDay: 48, frontier: false, lightLimits: { input: 24_000, output: 4_000 }, note: "Andre: the operations crew's review and action plan from Atlas-computed counts (Claude Haiku, about a cent a run); Gemini's free tier is the backup." },
  "soc-detection-lead": { providers: ["anthropic"], monthlyUsd: { anthropic: 0.1 }, runsPerDay: 6, frontier: false, lightLimits: { input: 16_000, output: 4_000 }, note: "Connor: the operations crew's security review, one call a run (Claude Haiku); Gemini's free tier is the backup." },
  "repo-intelligence": { providers: ["anthropic"], monthlyUsd: { anthropic: 0.25 }, runsPerDay: 2, frontier: false, note: "Samuel: repository health from GitHub facts, on the Oracle Cloud worker; never changes a repository." },
};

/** Total the pilot agents may spend with a provider each month. */
export const allocatedUsd = (provider: ProviderId) => Object.values(AGENT_INTELLIGENCE).reduce((s, a) => s + (a.monthlyUsd[provider] ?? 0), 0);

// ── Gemini, free tier only (INTEL-001, Khaneil 2026-12-18) ─────────────────
//
// Google's terms for the free tier ("Unpaid Services", ai.google.dev/gemini-api/terms, effective
// 2026-03-23): Google uses prompts and answers to improve its products and human reviewers may read
// them, so nothing that isn't public may be sent. The Gemini API is only paid when the Cloud project
// has an active billing account, so the key must come from a project with no billing account.
//
// Free-tier models, from ai.google.dev/gemini-api/docs/pricing (Free Tier = "Free of charge", read
// 2026-12-18) and docs/models (stable list, updated 2026-10-28). gemini-4-argon has no free tier and
// grounding with Google Search is "Not available" on the free tier for all of these, so search is off.
// Google can change this at any time: the site also asks Google for the model before using it.
export const GEMINI_FREE_MODELS = ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"] as const;
export const GEMINI_FREE_MODELS_CHECKED = "2026-12-18";

/**
 * Free-tier limits Atlas keeps to, per model. Google shows a project's real limits only in AI Studio
 * (aistudio.google.com/rate-limit), applied per project, with the daily count reset at midnight
 * Pacific. Until Khaneil copies them into GEMINI_LIMITS these cautious defaults hold, and the panel
 * says they're unverified.
 */
export interface GeminiLimits { rpm: number; tpm: number; rpd: number }
export const GEMINI_DEFAULT_LIMITS: GeminiLimits = { rpm: 5, tpm: 100_000, rpd: 50 };

export const GEMINI_MISSION_TYPES = ["market_research", "product_opportunity", "competitor_analysis", "documentation_review", "knowledge_classification", "career_market", "quality_review", "mission_planning", "operations_review", "security_review"] as const;
export type GeminiMissionType = (typeof GEMINI_MISSION_TYPES)[number];

export interface GeminiAgentPolicy {
  /** Slots it may use: light (Flash-Lite) or advanced (Flash). */
  slots: readonly ("light" | "advanced")[];
  /**
   * Highest data class it may send. "public": public pages only. "aggregate": also counts and states that
   * Atlas code computed from its own records (no names, ids, links, messages or keys), for the Andre +
   * Connor operations crew only, as Khaneil decided for ATLAS-INTEL-001.
   */
  maxClass: "public" | "aggregate";
  requestsPerDay: number;
  /** Input tokens, instructions and context together. */
  maxContextTokens: number;
  missionTypes: readonly GeminiMissionType[];
  /** Answer shapes (server/intelligence/geminiSchemas.ts) it may ask for. */
  schemas: readonly string[];
  /** Every answer is a recommendation; this says who checks it before it becomes knowledge. */
  review: string;
  note: string;
}

/** The pilot group. Nobody else may use Gemini; widen only after the pilot is checked. */
export const GEMINI_PILOT: Readonly<Record<string, GeminiAgentPolicy>> = {
  // maxClass "aggregate" and the crew_ops_review / crew_action_plan shapes: the Andre + Connor CrewAI crew
  // (ATLAS-INTEL-001, Khaneil's card 2026-12-19 "Counts and statuses only"). Aggregates come only from
  // server/runtime/crew.ts opsAggregate.
  "benjaire-ops-monitor": {
    slots: ["light", "advanced"], maxClass: "aggregate", requestsPerDay: 10, maxContextTokens: 24_000,
    missionTypes: ["market_research", "product_opportunity", "competitor_analysis", "mission_planning", "operations_review"],
    schemas: ["business_findings", "product_opportunities", "exam_answer", "crew_agent_step", "crew_ops_review", "crew_action_plan"],
    review: "Independent review (another agent or Khaneil) before any finding becomes knowledge; Khaneil approves any spend, listing or message.",
    note: "Andre Thompson, Business Operations: public market and product research for Benjaire's first revenue.",
  },
  // ATLAS-INTEL-001 (Khaneil's card 2026-12-19 "Counts and statuses only"): Connor Walsh in the Andre + Connor
  // operations crew, security review of Andre's findings. One call a run, Atlas-computed counts only.
  "soc-detection-lead": {
    slots: ["advanced"], maxClass: "aggregate", requestsPerDay: 4, maxContextTokens: 16_000,
    missionTypes: ["security_review"],
    schemas: ["crew_security_review"],
    review: "Andre consolidates it and Khaneil decides; nothing is changed in production from this review.",
    note: "Connor Walsh, Reliability & Security: security risks in the crew's operational findings.",
  },
  // ATLAS-INTEL-001 (Khaneil, 2026-12-19 card "Yes, Gemini free tier for Leila"): her CrewAI pilot. Each run is
  // three calls through /api/hooks/runtime/infer, so six a day is two runs.
  "benjaire-product-lab": {
    // 22 a day: one crew run (up to 11 calls: the scout and the analyst search and answer in up to 3 and 4
    // steps, then four specialists, Khaneil 2026-12-22) plus one retry. Still the free tier only.
    // aggregate: the shop sales tool's counts (Khaneil's card 2026-12-19, "New read-only shop sales tool"),
    // computed by Atlas and kept to numbers and state tokens; product names never go to Gemini.
    slots: ["light", "advanced"], maxClass: "aggregate", requestsPerDay: 22, maxContextTokens: 24_000,
    missionTypes: ["market_research", "product_opportunity", "competitor_analysis"],
    schemas: ["crew_niche_scout", "crew_market_analysis", "crew_niche_scout_step", "crew_market_analysis_step", "crew_brand_strategy", "crew_visual_identity", "crew_copy_seo", "crew_launch_plan"],
    review: "Khaneil reviews every research report and launch plan; nothing is published, priced, bought or sent without his approval.",
    note: "Leila Haddad, Product Innovation Lead: six-specialist CrewAI product research crew from public pages (ATLAS-INTEL-001).",
  },
  // ATLAS-EXEC-002 (Khaneil, 2026-12-30: "grant gemini free too"): Yusuf's executive assessment tries Gemini's
  // free tier first with Atlas-computed counts and states only (server/runtime/executiveAssessment.ts
  // execAggregate). Since Dec 30 10:06 AM ET Claude Haiku answers first (EXEC_ROUTE); Gemini is the free backup.
  // If both refuse or fail, the step fails and says why; Gemini never moves to a paid model.
  "agent-operations-lead": {
    slots: ["light"], maxClass: "aggregate", requestsPerDay: 4, maxContextTokens: 8_000,
    missionTypes: ["operations_review"],
    schemas: ["exec_assessment"],
    review: "Advice only: Khaneil decides; nothing is started, approved or changed from the assessment.",
    note: "Yusuf Demir, Chief of Staff: ranks the production gaps Atlas computes from its own records.",
  },
  "documentation-lead": {
    slots: ["light"], maxClass: "public", requestsPerDay: 6, maxContextTokens: 16_000,
    missionTypes: ["documentation_review", "knowledge_classification", "quality_review"],
    schemas: ["business_findings", "quality_review", "exam_answer", "doc_audit"],
    review: "Review only: Eleanor never edits; Khaneil or the owning agent decides.",
    note: "Eleanor Park, Documentation: summaries and gap checks of public documentation.",
  },
  "career-studio-lead": {
    slots: ["light", "advanced"], maxClass: "public", requestsPerDay: 6, maxContextTokens: 16_000,
    missionTypes: ["career_market", "quality_review"],
    schemas: ["business_findings", "exam_answer"],
    review: "Khaneil reviews; public job descriptions only, never a resume or personal details.",
    note: "Grace Mwangi, Career Development: public AI engineering job descriptions and skill gaps.",
  },
};
