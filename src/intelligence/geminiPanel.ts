import type { GeminiLimits } from "./providers";

// The Gemini Journey card in Intel → API (layout A, Khaneil picked 2026-12-18). Three plain answers, five
// numbered setup steps, folded details. Every figure comes from the site's status (GET /api/intelligence,
// server/intelligence/gemini.ts geminiStatus); nothing is filled in, and a key alone never reads as working.

export interface GeminiStatus {
  configured: { key: boolean; freeTierConfirmed: boolean; switchOn: boolean; enabledInAtlas: boolean; switchReason: string };
  freeTierEvidence: { confirmedByOwner: boolean; seenFromGoogle: string | null; seenAt: string | null };
  models: { slot: string; model: string; free: boolean; limits: GeminiLimits & { verified: boolean }; usedToday: number; usedMinute: number }[];
  pilot: { agent: string; requestsPerDay: number; usedToday: number; missionTypes: readonly string[] }[];
  today: { done: number; failed: number; denied: number; deferred: number; reserved: number; inputTokens: number; outputTokens: number; avgLatencyMs: number | null };
  lastSuccess: { at: string; note: string } | null;
  lastHealth: { at: string; note: string } | null;
  costUsd: { estimated: 0; confirmed: null; note: string };
}

export interface PanelAnswer { label: string; big: string; why: string; tone: "good" | "warn" | "none" }
export interface PanelStep { label: string; done: boolean }

export const healthOk = (s: GeminiStatus) => !!s.lastHealth && !/failed/.test(s.lastHealth.note);

export function geminiAnswers(s: GeminiStatus | null): PanelAnswer[] {
  if (!s) return [
    { label: "Connected?", big: "Unknown", why: "The site's status couldn't be read", tone: "none" },
    { label: "Free tier?", big: "Unknown", why: "Atlas only trusts the site's record", tone: "none" },
    { label: "Cost this month", big: "$0.00", why: "Free tier only; Atlas never calls a paid model", tone: "none" },
  ];
  const c = s.configured;
  const connected = s.lastSuccess ? { big: "Working", why: `Last real answer ${s.lastSuccess.note}`, tone: "good" as const }
    : !c.key ? { big: "Not yet", why: "No key on the site", tone: "none" as const }
    : !c.switchOn || !c.enabledInAtlas ? { big: "Switched off", why: c.enabledInAtlas ? "INTELLIGENCE_GEMINI isn't on" : `Off in Atlas${c.switchReason ? `: ${c.switchReason}` : ""}`, tone: "warn" as const }
    : healthOk(s) ? { big: "Connected, not proven", why: "Health check passed; no real answer yet", tone: "warn" as const }
    : { big: "Key added, not checked", why: "Run the health check", tone: "warn" as const };
  const tier = s.freeTierEvidence.seenFromGoogle ? { big: "Confirmed by Google", why: "Google named a free-tier quota", tone: "good" as const }
    : c.freeTierConfirmed ? { big: "Confirmed by you", why: "From AI Studio; Google hasn't named a quota yet", tone: "good" as const }
    : { big: "Not confirmed", why: "Waiting on your AI Studio check", tone: "warn" as const };
  return [
    { label: "Connected?", ...connected },
    { label: "Free tier?", ...tier },
    { label: "Cost this month", big: "$0.00", why: "Estimated $0 · no confirmed cost (no billing account)", tone: "none" },
  ];
}

export function geminiSteps(s: GeminiStatus | null): PanelStep[] {
  const c = s?.configured;
  return [
    { label: "Key from AI Studio, project with no billing", done: !!c?.key },
    { label: "Key added to the site (GEMINI_API_KEY)", done: !!c?.key },
    { label: "Free tier confirmed and switched on", done: !!c && c.freeTierConfirmed && c.switchOn && c.enabledInAtlas },
    { label: "Health check passes", done: !!s && healthOk(s) },
    { label: "First real answer (Andre's pilot)", done: !!s?.lastSuccess },
  ];
}

/** Index of the first step not done, or null when all are. */
export const currentStep = (steps: PanelStep[]) => {
  const i = steps.findIndex((x) => !x.done);
  return i < 0 ? null : i;
};
