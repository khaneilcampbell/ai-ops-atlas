import type { IntelligenceLevel } from "./types";

/**
 * City Intelligence policy: modes, limits and feature flags, with conservative defaults.
 *
 * Two layers, and the lower one always wins:
 *   - SERVER_CEILING is what the code allows at all. Levels 2 and 3 are off here until Khaneil raises the Anthropic
 *     atlas-agents budget and turns them on in a reviewed pull request; no setting on a device can go above it.
 *   - The device settings (City Life panel, key "atlas:city-intelligence") can only choose less: a lower mode, lower
 *     caps, quiet hours, or the emergency pause.
 * `effectivePolicy` combines the two, and the budget gate (budget.ts) enforces it on every session.
 */

export type IntelligenceMode = "off" | "passive" | "balanced" | "advanced" | "research";
export const MODE_CHOICES: { mode: IntelligenceMode; label: string; hint: string; maxLevel: IntelligenceLevel }[] = [
  { mode: "off", label: "Off", hint: "Agents socialize only. No knowledge moves and no model is called.", maxLevel: 0 },
  { mode: "passive", label: "Passive", hint: "Knowledge exchange only: verified findings move between agents who may see them. No model calls.", maxLevel: 1 },
  { mode: "balanced", label: "Balanced", hint: "Adds short model discussions when findings clearly fit together.", maxLevel: 2 },
  { mode: "advanced", label: "Advanced", hint: "Adds proactive opportunity discovery across departments.", maxLevel: 2 },
  { mode: "research", label: "Research", hint: "Allows deeper collective reasoning on high-value problems.", maxLevel: 3 },
];
export const modeMax = (m: IntelligenceMode): IntelligenceLevel => MODE_CHOICES.find((c) => c.mode === m)?.maxLevel ?? 0;

export type ModelPolicy = "economical" | "balanced" | "capable";

export interface IntelligencePolicy {
  enabled: boolean;
  mode: IntelligenceMode;
  /** USD per day across all model-backed sessions. Levels 0 and 1 cost nothing. */
  dailyUsd: number;
  /** USD for one session, whatever its level. */
  sessionUsd: number;
  /** Tokens for one session (input plus output). */
  sessionTokens: number;
  maxConcurrent: number;
  /** One session at a time per agent. */
  maxPerAgent: number;
  /** Minutes before the same group may discuss the same thing again. */
  cooldownMin: number;
  maxTurns: number;
  /** Model-backed sessions per day. */
  dailySessions: number;
  modelPolicy: ModelPolicy;
  crossDepartment: boolean;
  autoConsolidate: boolean;
  opportunityDiscovery: boolean;
  notify: "off" | "opportunities" | "all";
  /** Local hours [from, to) with no sessions, e.g. [22, 7]. Null: none. */
  quietHours: [number, number] | null;
  /** Stops every session at once, including running ones. */
  paused: boolean;
}

/**
 * What the code allows. Levels 2 and 3 stay off until the Anthropic atlas-agents workspace budget is raised and this
 * line changes in a reviewed pull request (docs/social-intelligence/cost.md).
 */
export const SERVER_CEILING: Readonly<IntelligencePolicy> = Object.freeze({
  enabled: true,
  mode: "passive",
  dailyUsd: 0,
  sessionUsd: 0,
  sessionTokens: 0,
  maxConcurrent: 4,
  maxPerAgent: 1,
  cooldownMin: 240,
  maxTurns: 6,
  dailySessions: 0,
  modelPolicy: "economical",
  crossDepartment: true,
  autoConsolidate: true,
  opportunityDiscovery: true,
  notify: "opportunities",
  quietHours: null,
  paused: false,
});

/** Model-backed limits Atlas will use once Khaneil switches levels 2 and 3 on (still capped by SERVER_CEILING until then). */
export const REASONING_LIMITS = { dailyUsd: 0.5, sessionUsd: 0.05, sessionTokens: 6000, dailySessions: 10, maxTurns: 6 } as const;

export const DEFAULT_POLICY: IntelligencePolicy = {
  enabled: true,
  mode: "passive",
  dailyUsd: 0,
  sessionUsd: 0,
  sessionTokens: 0,
  maxConcurrent: 2,
  maxPerAgent: 1,
  cooldownMin: 240,
  maxTurns: 4,
  dailySessions: 0,
  modelPolicy: "economical",
  crossDepartment: true,
  autoConsolidate: true,
  opportunityDiscovery: true,
  notify: "opportunities",
  quietHours: [22, 7],
  paused: false,
};

const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const MODES = MODE_CHOICES.map((c) => c.mode);

/** Reads saved settings defensively: anything missing or out of range falls back to the default. */
export function readPolicy(raw: unknown): IntelligencePolicy {
  const v = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof IntelligencePolicy, unknown>>;
  const d = DEFAULT_POLICY;
  const q = Array.isArray(v.quietHours) && v.quietHours.length === 2 ? ([num(v.quietHours[0], 0, 23, 22), num(v.quietHours[1], 0, 23, 7)] as [number, number]) : v.quietHours === null ? null : d.quietHours;
  return {
    enabled: typeof v.enabled === "boolean" ? v.enabled : d.enabled,
    mode: MODES.includes(v.mode as IntelligenceMode) ? (v.mode as IntelligenceMode) : d.mode,
    dailyUsd: num(v.dailyUsd, 0, 5, d.dailyUsd),
    sessionUsd: num(v.sessionUsd, 0, 1, d.sessionUsd),
    sessionTokens: num(v.sessionTokens, 0, 20000, d.sessionTokens),
    maxConcurrent: Math.round(num(v.maxConcurrent, 0, 8, d.maxConcurrent)),
    maxPerAgent: 1,
    cooldownMin: Math.round(num(v.cooldownMin, 15, 1440, d.cooldownMin)),
    maxTurns: Math.round(num(v.maxTurns, 1, 8, d.maxTurns)),
    dailySessions: Math.round(num(v.dailySessions, 0, 50, d.dailySessions)),
    modelPolicy: v.modelPolicy === "balanced" || v.modelPolicy === "capable" ? v.modelPolicy : "economical",
    crossDepartment: typeof v.crossDepartment === "boolean" ? v.crossDepartment : d.crossDepartment,
    autoConsolidate: typeof v.autoConsolidate === "boolean" ? v.autoConsolidate : d.autoConsolidate,
    opportunityDiscovery: typeof v.opportunityDiscovery === "boolean" ? v.opportunityDiscovery : d.opportunityDiscovery,
    notify: v.notify === "off" || v.notify === "all" ? v.notify : "opportunities",
    quietHours: q,
    paused: v.paused === true,
  };
}

const MODEL_RANK: Record<ModelPolicy, number> = { economical: 0, balanced: 1, capable: 2 };

/** The settings as they apply: every number the lower of the device's and the code's, every switch both on. */
export function effectivePolicy(device: IntelligencePolicy, ceiling: Readonly<IntelligencePolicy> = SERVER_CEILING): IntelligencePolicy {
  const mode = modeMax(device.mode) <= modeMax(ceiling.mode) ? device.mode : ceiling.mode;
  const quiet = device.quietHours ?? ceiling.quietHours;
  return {
    enabled: device.enabled && ceiling.enabled,
    mode,
    dailyUsd: Math.min(device.dailyUsd, ceiling.dailyUsd),
    sessionUsd: Math.min(device.sessionUsd, ceiling.sessionUsd),
    sessionTokens: Math.min(device.sessionTokens, ceiling.sessionTokens),
    maxConcurrent: Math.min(device.maxConcurrent, ceiling.maxConcurrent),
    maxPerAgent: Math.min(device.maxPerAgent, ceiling.maxPerAgent),
    cooldownMin: Math.max(device.cooldownMin, ceiling.cooldownMin),
    maxTurns: Math.min(device.maxTurns, ceiling.maxTurns),
    dailySessions: Math.min(device.dailySessions, ceiling.dailySessions),
    modelPolicy: MODEL_RANK[device.modelPolicy] <= MODEL_RANK[ceiling.modelPolicy] ? device.modelPolicy : ceiling.modelPolicy,
    crossDepartment: device.crossDepartment && ceiling.crossDepartment,
    autoConsolidate: device.autoConsolidate && ceiling.autoConsolidate,
    opportunityDiscovery: device.opportunityDiscovery && ceiling.opportunityDiscovery,
    notify: device.notify,
    quietHours: quiet,
    paused: device.paused || ceiling.paused,
  };
}

/** The highest level the policy allows right now (0 when off, paused or in quiet hours). */
export function levelCeiling(p: IntelligencePolicy, localHour: number): IntelligenceLevel {
  if (!p.enabled || p.paused || p.mode === "off") return 0;
  if (inQuietHours(p.quietHours, localHour)) return 0;
  const max = modeMax(p.mode);
  // A model level needs money to spend.
  if (max >= 2 && (p.dailyUsd <= 0 || p.sessionUsd <= 0 || p.sessionTokens <= 0 || p.dailySessions <= 0)) return 1;
  return max;
}

export function inQuietHours(q: [number, number] | null, hour: number): boolean {
  if (!q) return false;
  const [from, to] = q;
  if (from === to) return false;
  return from < to ? hour >= from && hour < to : hour >= from || hour < to;
}

/** The model each level would use under a model policy. Not called while levels 2 and 3 are off. */
export function modelFor(level: IntelligenceLevel, p: ModelPolicy): string | null {
  if (level < 2) return null;
  if (level === 2) return "claude-haiku-5-5";
  return p === "capable" ? "claude-opus-5-5" : "claude-sonnet-5-5";
}
