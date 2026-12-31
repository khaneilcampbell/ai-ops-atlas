import { AGENT_INTELLIGENCE, GEMINI_FREE_MODELS, GEMINI_PILOT, PROVIDER_LABEL, PROVIDER_MODELS, PROVIDERS, type ProviderId } from "./providers";

// Owner-set AI configuration for one agent (ATLAS-CTRL-001, Phase 1 step C-1). docs/control-plane/README.md.
//
// The code policy in providers.ts (AGENT_INTELLIGENCE for paid providers, GEMINI_PILOT for the free tier) is the
// ceiling. A saved configuration can only choose inside it: a provider the agent already may use, a model that
// provider lists (for Gemini, a free-tier model), a slot the agent already has. It never grants a capability,
// raises a budget or adds a provider. Everything here is pure, so the site, the Mac app and tests share one
// answer, and the site checks a saved row again at run time in case the code policy narrowed since.

export const AI_POLICIES = ["no_ai", "free_only", "balanced", "performance", "manual"] as const;
export type AiPolicy = (typeof AI_POLICIES)[number];

export const AI_POLICY_LABEL: Record<AiPolicy, string> = {
  no_ai: "No AI",
  free_only: "Free only",
  balanced: "Balanced",
  performance: "Performance",
  manual: "Manual",
};

export type FreeSlot = "light" | "advanced";
export const FREE_SLOTS: readonly FreeSlot[] = ["light", "advanced"];

export interface AgentAiConfig {
  policy?: AiPolicy;
  /** Free-tier model per slot (free_only). */
  models?: Partial<Record<FreeSlot, string>>;
  /** The one provider and model every call uses (manual). */
  manual?: { provider: ProviderId; model: string };
  /** The one paid provider allowed after the first fails; null = none. Never under free_only. */
  fallback?: ProviderId | null;
}

/** What the code allows this agent, read from providers.ts. */
export interface AgentCeiling {
  agent: string;
  freeSlots: readonly FreeSlot[];
  paidProviders: readonly ProviderId[];
  frontier: boolean;
}

export function ceilingFor(agent: string): AgentCeiling | null {
  const free = GEMINI_PILOT[agent];
  const paid = AGENT_INTELLIGENCE[agent];
  if (!free && !paid) return null;
  return { agent, freeSlots: free?.slots ?? [], paidProviders: paid?.providers.filter((p) => p !== "gemini") ?? [], frontier: paid?.frontier ?? false };
}

const isFreeModel = (m: unknown): m is string => typeof m === "string" && (GEMINI_FREE_MODELS as readonly string[]).includes(m);
const providerModels = (p: ProviderId): string[] => (p === "gemini" ? [...GEMINI_FREE_MODELS] : [...new Set(Object.values(PROVIDER_MODELS[p]).map((x) => x.model))]);
const isProvider = (v: unknown): v is ProviderId => typeof v === "string" && (PROVIDERS as readonly string[]).includes(v);

export interface PolicyChoice { policy: AiPolicy; available: boolean; reason: string }

/** The policies Khaneil can pick for this agent, with why any is unavailable. */
export function policyChoices(c: AgentCeiling): PolicyChoice[] {
  const paid = c.paidProviders.length > 0;
  const free = c.freeSlots.length > 0;
  return AI_POLICIES.map((policy) => {
    switch (policy) {
      case "no_ai": return { policy, available: true, reason: "Only model-free work runs." };
      case "free_only": return { policy, available: free, reason: free ? "Gemini free tier only; never moves to a paid provider." : "This agent isn't in the free-tier pilot." };
      case "balanced": return { policy, available: paid, reason: paid ? "Cost-effective models within the agent's budget." : "This agent has no paid provider on record; adding one is a code review." };
      case "performance": return { policy, available: paid && c.frontier, reason: !paid ? "This agent has no paid provider on record; adding one is a code review." : c.frontier ? "Higher-capability models within the agent's budget." : "This agent isn't allowed frontier models." };
      case "manual": return { policy, available: free || paid, reason: "One provider and model for every call." };
    }
  });
}

export type Checked<T> = { ok: true; value: T } | { ok: false; errors: string[] };

/** Strict check of a configuration for one agent. Unknown keys, providers or models are refused, never dropped. */
export function validateAgentConfig(agent: string, raw: unknown): Checked<AgentAiConfig> {
  const c = ceilingFor(agent);
  if (!c) return { ok: false, errors: [`${agent} isn't in any AI pilot; adding it is a code review.`] };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, errors: ["The configuration must be an object."] };
  const r = raw as Record<string, unknown>;
  const errors: string[] = [];
  for (const k of Object.keys(r)) if (!["policy", "models", "manual", "fallback"].includes(k)) errors.push(`Unknown setting "${k}".`);

  const out: AgentAiConfig = {};
  if (r.policy !== undefined) {
    if (!(AI_POLICIES as readonly unknown[]).includes(r.policy)) errors.push(`policy must be one of ${AI_POLICIES.join(", ")}.`);
    else {
      const choice = policyChoices(c).find((x) => x.policy === r.policy)!;
      if (!choice.available) errors.push(`${AI_POLICY_LABEL[choice.policy]} isn't available: ${choice.reason}`);
      out.policy = r.policy as AiPolicy;
    }
  }
  const policy = out.policy;

  if (r.models !== undefined) {
    if (!r.models || typeof r.models !== "object" || Array.isArray(r.models)) errors.push("models must be an object of slot to model.");
    else {
      out.models = {};
      for (const [slot, model] of Object.entries(r.models as Record<string, unknown>)) {
        if (slot !== "light" && slot !== "advanced") errors.push(`Unknown slot "${slot}".`);
        else if (!c.freeSlots.includes(slot)) errors.push(`${agent} may not use the ${slot} slot.`);
        else if (!isFreeModel(model)) errors.push(`${String(model)} isn't a free-tier model (${GEMINI_FREE_MODELS.join(", ")}).`);
        else out.models[slot] = model;
      }
      if (policy && policy !== "free_only") errors.push("Free-tier models per slot apply only under Free only.");
    }
  }

  if (r.manual !== undefined) {
    const m = r.manual as { provider?: unknown; model?: unknown } | null;
    if (!m || typeof m !== "object" || Array.isArray(m)) errors.push("manual must be {provider, model}.");
    else if (!isProvider(m.provider)) errors.push(`manual.provider must be one of ${PROVIDERS.join(", ")}.`);
    else {
      const allowed = m.provider === "gemini" ? c.freeSlots.length > 0 : c.paidProviders.includes(m.provider);
      if (!allowed) errors.push(`${agent} may not use ${PROVIDER_LABEL[m.provider]}.`);
      else if (typeof m.model !== "string" || !providerModels(m.provider).includes(m.model)) errors.push(`${String(m.model)} isn't a model Atlas allows for ${PROVIDER_LABEL[m.provider]}.`);
      else out.manual = { provider: m.provider, model: m.model };
    }
    if (policy !== "manual") errors.push("A manual provider and model need policy Manual.");
  } else if (policy === "manual") errors.push("Manual needs a provider and model.");

  if (r.fallback !== undefined) {
    if (r.fallback === null) out.fallback = null;
    else if (!isProvider(r.fallback) || r.fallback === "gemini") errors.push("fallback must be a paid provider or null.");
    else if (!c.paidProviders.includes(r.fallback)) errors.push(`${agent} may not use ${PROVIDER_LABEL[r.fallback]}.`);
    else if (policy === "free_only" || policy === "no_ai") errors.push(`${AI_POLICY_LABEL[policy]} never moves to a paid provider.`);
    else if (out.manual && out.manual.provider === r.fallback) errors.push("The fallback must differ from the manual provider.");
    else out.fallback = r.fallback;
  }

  return errors.length ? { ok: false, errors } : { ok: true, value: out };
}

/** Layers, most general first (organization, agent, mission): each field comes from the last layer that sets it. */
export function mergeLayers(...layers: (AgentAiConfig | null | undefined)[]): AgentAiConfig {
  const out: AgentAiConfig = {};
  for (const l of layers) {
    if (!l) continue;
    if (l.policy !== undefined) out.policy = l.policy;
    if (l.models !== undefined) out.models = { ...out.models, ...l.models };
    if (l.manual !== undefined) out.manual = l.manual;
    if (l.fallback !== undefined) out.fallback = l.fallback;
  }
  return out;
}

export type Resolved = { ok: true; provider: ProviderId; model: string; source: "default" | "saved" } | { ok: false; reason: string };

/**
 * The free-tier model one Gemini call for this agent uses. With no saved setting this is exactly today's model
 * (PROVIDER_MODELS.gemini[slot]). A saved row is checked again here, so one that no longer fits the code policy
 * refuses the call instead of widening it.
 */
export function resolveGeminiModel(agent: string, config: AgentAiConfig | null, slot: FreeSlot): Resolved {
  const c = ceilingFor(agent);
  if (!c || !c.freeSlots.length) return { ok: false, reason: `${agent} isn't in the free-tier pilot.` };
  if (!c.freeSlots.includes(slot)) return { ok: false, reason: `${agent} may not use the ${slot} slot.` };
  const saved = config && Object.keys(config).length ? validateAgentConfig(agent, config) : null;
  if (saved && !saved.ok) return { ok: false, reason: `The saved AI setting no longer fits Atlas's rules: ${saved.errors[0]}` };
  const cfg = saved?.ok ? saved.value : {};
  // Only No AI and a paid Manual pick narrow a free-tier call. Balanced and Performance are "today's behavior"
  // (docs/control-plane/README.md §3.1): they choose among the agent's paid providers for paid work and say
  // nothing about work the code already routes to the free tier (GEMINI_PILOT, e.g. Yusuf's EXEC-ASSESS-001).
  // Such a call keeps the slot's default free model; it never widens to a paid provider (ATLAS-022, Dec 30).
  switch (cfg.policy) {
    case "no_ai": return { ok: false, reason: "No AI is set for this agent: only model-free work runs." };
    case "manual":
      if (cfg.manual?.provider !== "gemini") return { ok: false, reason: "The manual setting names a paid provider, not the free tier." };
      return { ok: true, provider: "gemini", model: cfg.manual.model, source: "saved" };
  }
  const chosen = cfg.models?.[slot];
  if (chosen) return { ok: true, provider: "gemini", model: chosen, source: "saved" };
  return { ok: true, provider: "gemini", model: PROVIDER_MODELS.gemini[slot].model, source: "default" };
}

export interface ConfigChange { field: string; before: string; after: string }

/** Field by field before and after, for the review step. */
export function diffConfig(before: AgentAiConfig, after: AgentAiConfig): ConfigChange[] {
  const flat = (c: AgentAiConfig): Record<string, string> => {
    const o: Record<string, string> = {};
    if (c.policy) o.policy = c.policy;
    for (const s of FREE_SLOTS) if (c.models?.[s]) o[`${s} model`] = c.models[s]!;
    if (c.manual) o.manual = `${c.manual.provider} · ${c.manual.model}`;
    if (c.fallback !== undefined) o.fallback = c.fallback ?? "none";
    return o;
  };
  const a = flat(before);
  const b = flat(after);
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).map((field) => ({ field, before: a[field] ?? "default", after: b[field] ?? "default" }));
}
