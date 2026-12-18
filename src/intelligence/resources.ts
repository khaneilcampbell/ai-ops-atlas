import type { Sensitivity } from "../registry/types";
import { SENSITIVITIES } from "../registry/types";
import { profileFor } from "../modules/integrationRegistry";
import { AGENT_GRANTS } from "./capabilities";
import { AGENT_INTELLIGENCE, GEMINI_PILOT, PROVIDER_BUDGETS, PROVIDER_MODELS, type ProviderId } from "./providers";

// AI Capability Registry (Intelligence Evolution, Phase 1, 2026-12-15).
//
// One entry per intelligence resource an Atlas agent could use: Atlas's own rules and memory, the two
// model APIs behind the intelligence gateway, the Claude Code runner, n8n workflows, a local model
// runtime, and the consumer apps Khaneil uses by hand (Claude Chat, Claude Duet, ChatGPT).
//
// It extends sources of truth instead of copying them:
//   models, prices, budgets, enable switches   providers.ts (PROVIDER_MODELS, PROVIDER_BUDGETS)
//   which agents may use a resource            capabilities.ts AGENT_GRANTS + providers.ts AGENT_INTELLIGENCE
//   outside tools (Ollama)                     modules/integrationRegistry.ts
// Nothing here holds a credential, and status is computed from facts handed in (switches and proven
// successes), never written by hand. A resource with no proven success is never "verified".
//
// Consumer subscriptions are not API access. ChatGPT Plus doesn't include OpenAI API usage (OpenAI help
// center, "Is API usage included in ChatGPT subscriptions", checked 2026-12-15) and Claude Duet has no
// developer API (generally available Dec 10 2026 on Pro/Max/Ultra/Team; it reaches tools through its own
// connectors). So those are founder-mediated handoffs: Atlas writes the assignment, Khaneil carries it,
// and the result comes back through the Shared Intelligence Inbox (src/intelInbox) to be checked.

export const RESOURCE_STATES = ["unavailable", "restricted", "manual_handoff", "configured", "connected", "verified"] as const;
export type ResourceState = (typeof RESOURCE_STATES)[number];

export const RESOURCE_STATE_LABEL: Record<ResourceState, string> = {
  unavailable: "Unavailable",
  restricted: "Restricted by Khaneil",
  manual_handoff: "Manual handoff",
  configured: "Configured, switched off",
  connected: "Connected, not proven",
  verified: "Verified",
};

export type Integration = "atlas-rules" | "atlas-memory" | "gateway-api" | "github-actions" | "n8n" | "manual-handoff" | "local-runtime";

/** What a resource is good for. Routing matches needs against these. */
export const RESOURCE_SKILLS = ["deterministic", "retrieval", "classification", "summary", "reasoning", "research", "analysis", "long-context", "code", "verification", "planning", "documents", "automation"] as const;
export type ResourceSkill = (typeof RESOURCE_SKILLS)[number];

export interface AiResource {
  id: string;
  name: string;
  provider: string;
  integration: Integration;
  skills: readonly ResourceSkill[];
  /** Models, from providers.ts for the APIs. Empty for no-model resources. */
  models: readonly string[];
  /** Capability ids in capabilities.ts that run through it. Agents need one of these granted. */
  capabilities: readonly string[];
  /** Where its credential lives, by name only. null = no credential needed or none exists. */
  credential: string | null;
  /** The Pages variable that must be "on" before Atlas sends anything (names only). */
  enableVar: string | null;
  /** Billing in plain words, with the monthly stop when Atlas enforces one. */
  billing: { note: string; atlasStopUsd: number | null };
  /** Highest data sensitivity that may be sent to it. Restricted never leaves Atlas. */
  maxSensitivity: Sensitivity;
  /** Relative cost rank for routing: 0 free and local, 3 most expensive. */
  costRank: 0 | 1 | 2 | 3;
  /** Founder decision that switches it off, whatever the switches say. */
  restriction: { decided: string; note: string } | null;
  /** Agents may start it themselves (true) or only Khaneil can carry the work (false). */
  autonomous: boolean;
  limitations: readonly string[];
}

const GATEWAY_CAPS = ["intelligence.reason", "intelligence.research", "intelligence.validate", "intelligence.collaborate"];
const models = (p: ProviderId) => [...new Set(Object.values(PROVIDER_MODELS[p]).map((m) => m.model))];

export const AI_RESOURCES: readonly AiResource[] = [
  {
    id: "atlas-rules", name: "Atlas rules and code", provider: "Atlas", integration: "atlas-rules",
    skills: ["deterministic", "verification", "classification"], models: [], capabilities: ["executive.verify", "qa.verify_change", "status.read", "decision.record"],
    credential: null, enableVar: null, billing: { note: "No model cost", atlasStopUsd: null }, maxSensitivity: "restricted", costRank: 0,
    restriction: null, autonomous: true, limitations: ["Only checks it was written for: no open-ended reasoning"],
  },
  {
    id: "atlas-memory", name: "Atlas organizational memory", provider: "Atlas", integration: "atlas-memory",
    skills: ["retrieval"], models: [], capabilities: ["memory.retrieve"],
    credential: "Postgres atlas_app role (site server)", enableVar: null, billing: { note: "No model cost", atlasStopUsd: null }, maxSensitivity: "restricted", costRank: 0,
    restriction: null, autonomous: true, limitations: ["Keyword retrieval with visibility rules, no vector search yet", "Holds only what was saved and approved"],
  },
  {
    id: "anthropic-api", name: "Claude API (intelligence gateway)", provider: "Anthropic", integration: "gateway-api",
    skills: ["reasoning", "research", "analysis", "long-context", "summary", "classification", "planning", "documents", "verification"], models: models("anthropic"), capabilities: GATEWAY_CAPS,
    credential: "n8n credential \"Anthropic (Benjaire)\"", enableVar: PROVIDER_BUDGETS.anthropic.enableVar,
    billing: { note: "Pay as you go, shared Benjaire workspace", atlasStopUsd: PROVIDER_BUDGETS.anthropic.atlasStopUsd }, maxSensitivity: "internal", costRank: 2,
    restriction: null, autonomous: true, limitations: ["Shared key expires 2026-12-28", "A Claude Max or Pro plan doesn't pay for API calls"],
  },
  {
    id: "openai-api", name: "OpenAI API (intelligence gateway)", provider: "OpenAI", integration: "gateway-api",
    skills: ["reasoning", "research", "analysis", "summary", "classification", "verification"], models: models("openai"), capabilities: GATEWAY_CAPS,
    credential: "n8n credential \"OpenAI (Atlas pilot)\" (not created yet)", enableVar: PROVIDER_BUDGETS.openai.enableVar,
    billing: { note: "Pay as you go, project \"Atlas agents\"; minimal use: fallback and second opinion only", atlasStopUsd: PROVIDER_BUDGETS.openai.atlasStopUsd }, maxSensitivity: "internal", costRank: 3,
    // Khaneil, 2026-12-15: restriction lifted, minimal usage (Claude stays first; see providers.ts).
    restriction: null, autonomous: true,
    limitations: ["ChatGPT Plus doesn't include API usage", "Needs a restricted project key in n8n and INTELLIGENCE_OPENAI on before any call"],
  },
  {
    // INTEL-001 (Khaneil, 2026-12-18): free tier only, $0. The site holds the key and calls Gemini itself.
    id: "gemini-api", name: "Gemini API, free tier (site gateway)", provider: "Google", integration: "gateway-api",
    skills: ["reasoning", "analysis", "summary", "classification", "planning", "documents"], models: models("gemini"), capabilities: ["intelligence.gemini_free"],
    credential: "Pages secret GEMINI_API_KEY (AI Studio project with no billing account)", enableVar: PROVIDER_BUDGETS.gemini.enableVar,
    billing: { note: "Free tier only: $0, paid models and search grounding never used, refused when the free quota is used up", atlasStopUsd: 0 }, maxSensitivity: "public", costRank: 0,
    restriction: null, autonomous: true,
    limitations: ["Google may use free-tier prompts to improve its products and reviewers may read them, so only public data is sent", "Limits are per project and change; Atlas keeps to the ones in GEMINI_LIMITS", "No web search on the free tier"],
  },
  {
    id: "claude-code-runner", name: "Claude Code (GitHub Actions runner)", provider: "Anthropic", integration: "github-actions",
    skills: ["code", "verification", "documents"], models: [PROVIDER_MODELS.anthropic.code.model], capabilities: ["engineering.implement_fix"],
    credential: "GitHub Actions secret in the repository's runner", enableVar: "ATLAS_ENGINEERING_ENABLED",
    billing: { note: "Pay as you go API key in the runner's edit step", atlasStopUsd: null }, maxSensitivity: "internal", costRank: 3,
    restriction: null, autonomous: true, limitations: ["Edits files only on atlas-eng/ branches; no shell, no merge", "QA (no model) must pass it before a pull request"],
  },
  {
    id: "n8n-workflows", name: "n8n workflows", provider: "n8n Cloud", integration: "n8n",
    skills: ["automation", "deterministic"], models: [], capabilities: ["handoff.report", "research.opportunity_report"],
    credential: "Site secret N8N_BRIDGE_TOKEN", enableVar: null, billing: { note: "n8n Cloud plan, execution quota (~155 a day in use)", atlasStopUsd: null }, maxSensitivity: "confidential", costRank: 1,
    restriction: null, autonomous: true, limitations: ["Counts against the n8n execution quota", "Model calls inside Code nodes must reserve at the gateway"],
  },
  {
    id: "ollama", name: "Local models (Ollama)", provider: "Ollama", integration: "local-runtime",
    skills: ["summary", "classification"], models: [], capabilities: [],
    credential: profileFor("ollama")?.credential?.name ?? null, enableVar: null, billing: { note: "Free software, runs on the Mac", atlasStopUsd: null }, maxSensitivity: "confidential", costRank: 0,
    restriction: null, autonomous: false, limitations: profileFor("ollama")?.notes ?? [],
  },
  {
    id: "claude-chat", name: "Claude Chat (Khaneil's account)", provider: "Anthropic", integration: "manual-handoff",
    skills: ["reasoning", "analysis", "long-context", "planning", "documents"], models: [], capabilities: [],
    credential: null, enableVar: null, billing: { note: "Khaneil's subscription; never used by agents", atlasStopUsd: null }, maxSensitivity: "confidential", costRank: 0,
    restriction: null, autonomous: false, limitations: ["Agents never reach Khaneil's account, cookies or session", "Results come back through the inbox and are checked like any outside work"],
  },
  {
    id: "claude-duet", name: "Claude Duet (founder handoff)", provider: "Anthropic", integration: "manual-handoff",
    skills: ["research", "planning", "documents", "automation"], models: [], capabilities: [],
    credential: null, enableVar: null, billing: { note: "Khaneil's subscription; never used by agents", atlasStopUsd: null }, maxSensitivity: "confidential", costRank: 0,
    restriction: null, autonomous: false, limitations: ["No developer API: Atlas writes a handoff packet, Khaneil gives it to Duet", "Returned packets are validated with npm run intel:validate before anything is recorded"],
  },
  {
    id: "chatgpt", name: "ChatGPT (Khaneil's Plus account)", provider: "OpenAI", integration: "manual-handoff",
    skills: ["reasoning", "research", "analysis", "documents"], models: [], capabilities: [],
    credential: null, enableVar: null, billing: { note: "Khaneil's Plus subscription; API usage not included", atlasStopUsd: null }, maxSensitivity: "internal", costRank: 0,
    restriction: null, autonomous: false, limitations: ["Agents never reach Khaneil's account", "Read-only context pack is the supported path"],
  },
];

export const resource = (id: string) => AI_RESOURCES.find((r) => r.id === id);

/** Facts the status is computed from. Pass only what was actually observed. */
export interface ResourceFacts {
  /** Pages variables that are "on" (names only, never values). */
  enabled: readonly string[];
  /** Newest proven success per resource id (gateway report, runner job, n8n run), ISO time. */
  lastSuccessAt?: Readonly<Record<string, string | undefined>>;
  /** Whether the Ollama runtime answered on this device. Undefined = not checked. */
  localRuntimeUp?: boolean;
}

export interface ResourceStatus {
  state: ResourceState;
  reason: string;
}

/** A success older than this no longer counts as verified. */
export const VERIFIED_FOR_MS = 14 * 24 * 60 * 60_000;

export function resourceStatus(r: AiResource, facts: ResourceFacts, now: number): ResourceStatus {
  if (r.integration === "atlas-rules") return { state: "verified", reason: "Atlas's own code, covered by its tests" };
  if (r.restriction) return { state: "restricted", reason: `${r.restriction.note} (${r.restriction.decided})` };
  if (r.integration === "manual-handoff") return { state: "manual_handoff", reason: "Khaneil carries the work; no agent access to the account" };
  if (r.integration === "local-runtime" && !facts.localRuntimeUp) return { state: "unavailable", reason: facts.localRuntimeUp === false ? "The local runtime didn't answer" : "Not installed or not checked on this device" };
  if (r.enableVar && !facts.enabled.includes(r.enableVar)) return { state: "configured", reason: `${r.enableVar} isn't on` };
  const last = facts.lastSuccessAt?.[r.id];
  if (!last) return { state: "connected", reason: "Switched on, no proven success recorded yet" };
  if (now - Date.parse(last) > VERIFIED_FOR_MS) return { state: "connected", reason: `Last proven success ${last.slice(0, 10)}, older than 14 days` };
  return { state: "verified", reason: `Proven success ${last.slice(0, 10)}` };
}

/**
 * Agents that may use a resource, derived from grants: an agent needs one of the resource's
 * capabilities granted and, for a model API, a monthly budget with that provider. Manual handoffs and
 * local runtimes have no agent users: only Khaneil starts them.
 */
export function authorizedAgents(r: AiResource): string[] {
  if (!r.autonomous) return [];
  const granted = Object.entries(AGENT_GRANTS).filter(([, caps]) => caps.some((c) => r.capabilities.includes(c))).map(([id]) => id);
  if (r.integration !== "gateway-api") return granted.sort();
  if (r.id === "gemini-api") return granted.filter((id) => !!GEMINI_PILOT[id]).sort();
  const provider: ProviderId = r.id === "openai-api" ? "openai" : "anthropic";
  return granted.filter((id) => (AGENT_INTELLIGENCE[id]?.monthlyUsd[provider] ?? 0) > 0).sort();
}

export const sensitivityRank = (s: Sensitivity) => SENSITIVITIES.indexOf(s);

/** States in which an agent may send work without Khaneil carrying it. */
export const USABLE_STATES: ReadonlySet<ResourceState> = new Set(["connected", "verified"]);
