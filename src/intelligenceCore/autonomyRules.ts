import { MISSION_LIMITS, type MissionAutonomy, type MissionMode } from "../missions/types";

// Mission Control autonomy rules (no React, so the site's missions engine reads them too): how far Atlas may take a request typed in plain words. This is a
// ceiling on top of the missions engine, never a replacement for it: the engine still files its own
// hash-bound approval for every mission, checks grants, budgets and the emergency stop, and holds
// every sensitive action for Khaneil. Only Khaneil's own click on the level control changes the
// level; no plan, agent, model or n8n answer can (nothing here reads a level from their data).

export const AUTONOMY_LEVELS = [1, 2, 3, 4] as const;
export type AutonomyLevel = (typeof AUTONOMY_LEVELS)[number];

export const AUTONOMY: Record<AutonomyLevel, { label: string; note: string; canPlan: boolean; canSend: boolean; canLive: boolean; engine: MissionAutonomy }> = {
  1: { label: "Advisory", note: "Atlas answers and recommends. It drafts no missions.", canPlan: false, canSend: false, canLive: false, engine: 1 },
  2: { label: "Planning", note: "Atlas drafts mission plans and can send dry runs (simulated, no cost).", canPlan: true, canSend: true, canLive: false, engine: 1 },
  3: { label: "Supervised execution", note: "Atlas can send live missions inside the limits below. Every mission waits for your approval before an agent starts.", canPlan: true, canSend: true, canLive: true, engine: 2 },
  4: { label: "Delegated autonomy", note: "After you approve a mission, its agents coordinate on their own inside its budget and permissions. Sensitive actions still wait for you.", canPlan: true, canSend: true, canLive: true, engine: 3 },
};

export const DEFAULT_LEVEL: AutonomyLevel = 3;

export interface AutonomySettings {
  level: AutonomyLevel;
  /** Most one live mission may spend. Never above the engine's own cap. */
  budgetCeilingUsd: number;
  /** Most steps one plan may have. Never above the engine's own cap. */
  maxTasks: number;
  /** Furthest deadline a mission may set, in days. */
  maxDeadlineDays: number;
}

export const DEFAULT_SETTINGS: AutonomySettings = { level: DEFAULT_LEVEL, budgetCeilingUsd: 3, maxTasks: 10, maxDeadlineDays: 14 };

/** Clamps settings read from storage to the engine's hard limits. Unknown input gives the defaults. */
export function normaliseSettings(v: unknown): AutonomySettings {
  const o = (v && typeof v === "object" ? v : {}) as Partial<AutonomySettings>;
  const level = AUTONOMY_LEVELS.includes(o.level as AutonomyLevel) ? (o.level as AutonomyLevel) : DEFAULT_SETTINGS.level;
  const num = (x: unknown, d: number, lo: number, hi: number) => (typeof x === "number" && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d);
  return {
    level,
    budgetCeilingUsd: Math.round(num(o.budgetCeilingUsd, DEFAULT_SETTINGS.budgetCeilingUsd, 0.5, MISSION_LIMITS.maxMissionBudgetUsd) * 100) / 100,
    maxTasks: Math.round(num(o.maxTasks, DEFAULT_SETTINGS.maxTasks, 2, MISSION_LIMITS.maxTasks)),
    maxDeadlineDays: Math.round(num(o.maxDeadlineDays, DEFAULT_SETTINGS.maxDeadlineDays, 1, 60)),
  };
}

export interface SendCheckInput {
  settings: AutonomySettings;
  mode: MissionMode;
  budgetUsd: number;
  estimatedCostUsd: number;
  tasks: number;
  deadline: string | null;
  now: number;
  /** The site's switches, read from the missions overview. */
  site: { reachable: boolean; live: boolean; orchestrator: boolean; emergencyStop: string | null };
  /** Plan steps that would go to a department with no published n8n step. */
  notLive: string[];
}

export interface SendCheck {
  ok: boolean;
  /** Why it can't be sent, in plain words. Empty when ok. */
  reasons: string[];
  /** Things that are allowed but worth saying before Khaneil presses Send. */
  notes: string[];
  engineAutonomy: MissionAutonomy;
}

/** Deterministic: whether a drafted mission may be sent at this level, and why not. */
export function checkSend(i: SendCheckInput): SendCheck {
  const a = AUTONOMY[i.settings.level];
  const reasons: string[] = [];
  const notes: string[] = [];
  if (!a.canSend) reasons.push(`Autonomy is ${a.label}: Atlas only advises at this level.`);
  if (i.mode === "live" && !a.canLive) reasons.push(`Autonomy is ${a.label}: live missions need Supervised execution or higher.`);
  if (!i.site.reachable) reasons.push("This copy of Atlas can draft plans but not send them: the missions engine only runs on the hosted Atlas web page.");
  if (i.site.emergencyStop) reasons.push(`Emergency stop is on: ${i.site.emergencyStop}`);
  if (i.mode === "live") {
    if (!i.site.live) reasons.push("Live missions are switched off on the site (ATLAS_MISSIONS_LIVE).");
    if (!i.site.orchestrator) reasons.push("The n8n orchestrator keys aren't set on the site.");
    if (i.budgetUsd > i.settings.budgetCeilingUsd) reasons.push(`Budget $${i.budgetUsd.toFixed(2)} is over your live ceiling of $${i.settings.budgetCeilingUsd.toFixed(2)}.`);
    if (i.estimatedCostUsd > i.budgetUsd) reasons.push(`The plan may cost $${i.estimatedCostUsd.toFixed(2)}, more than its $${i.budgetUsd.toFixed(2)} budget.`);
    if (i.notLive.length) notes.push(`Not live in n8n yet, so these steps will report "not run" and fail: ${i.notLive.join(", ")}.`);
  }
  if (i.tasks > i.settings.maxTasks) reasons.push(`The plan has ${i.tasks} steps; your limit is ${i.settings.maxTasks}.`);
  if (i.deadline) {
    const t = Date.parse(i.deadline);
    if (t <= i.now) reasons.push("The deadline has already passed.");
    else if (t - i.now > i.settings.maxDeadlineDays * 86_400_000) reasons.push(`The deadline is more than ${i.settings.maxDeadlineDays} days away, past your limit.`);
  }
  notes.push(i.mode === "live" ? `The mission waits for your approval, then runs at engine level ${a.engine}.` : "Dry run: simulated work, nothing is spent or sent.");
  return { ok: reasons.length === 0, reasons, notes, engineAutonomy: a.engine };
}

// ---- Server ceiling --------------------------------------------------------------------------

export interface CeilingInput {
  mode: MissionMode;
  /** The engine autonomy the mission asks for (1-3). */
  autonomy: MissionAutonomy;
  budgetUsd: number;
  /** Plan steps, when known (after planning). */
  tasks?: number;
  deadline: string | null;
  now: number;
}

/**
 * The same ceiling, checked by the missions engine on the site (server/opsControl.ts stores it), so it
 * holds whichever screen or client sends a mission. It only ever lowers what the engine allows.
 * Returns the reasons a mission may not be created or keep running; empty when it may.
 */
export function ceilingRefusals(settings: AutonomySettings, i: CeilingInput): string[] {
  const s = normaliseSettings(settings);
  const a = AUTONOMY[s.level];
  const out: string[] = [];
  if (!a.canSend) out.push(`Your autonomy ceiling is ${a.label}: Atlas only advises, so no mission runs.`);
  else if (i.mode === "live" && !a.canLive) out.push(`Your autonomy ceiling is ${a.label}: live missions need Supervised execution or higher.`);
  if (i.mode === "live") {
    if (i.autonomy > a.engine) out.push(`This mission asks for engine level ${i.autonomy}; your ceiling (${a.label}) allows up to ${a.engine}.`);
    if (i.budgetUsd > s.budgetCeilingUsd) out.push(`Budget $${i.budgetUsd.toFixed(2)} is over your live ceiling of $${s.budgetCeilingUsd.toFixed(2)}.`);
  }
  if (i.tasks !== undefined && i.tasks > s.maxTasks) out.push(`The plan has ${i.tasks} steps; your limit is ${s.maxTasks}.`);
  if (i.deadline) {
    const t = Date.parse(i.deadline);
    if (Number.isFinite(t) && t - i.now > s.maxDeadlineDays * 86_400_000) out.push(`The deadline is more than ${s.maxDeadlineDays} days away, past your limit.`);
  }
  return out;
}

/** Live missions still running that a lower live budget would pause (their budget is over it). */
export function pausedByBudget(missions: { code: string; mode: MissionMode; state: string; budgetUsd: number }[], budgetCeilingUsd: number): { code: string; budgetUsd: number }[] {
  const running = new Set(["APPROVED", "RUNNING", "BLOCKED"]);
  return missions.filter((m) => m.mode === "live" && running.has(m.state) && m.budgetUsd > budgetCeilingUsd).map((m) => ({ code: m.code, budgetUsd: m.budgetUsd }));
}
