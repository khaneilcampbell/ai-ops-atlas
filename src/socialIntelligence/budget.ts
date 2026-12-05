import type { IntelligencePolicy } from "./policy";
import type { IntelligenceLevel } from "./types";

/**
 * The budget gate: every session asks it first, and it answers from counts alone (no model, no network).
 * It is a pure function over a ledger so the same rule runs in the app and in the server route that will own the
 * real ledger (Phase 3, table social_budget_usage in migration 0011). The UI can show the settings; only this gate,
 * run where the session runs, decides.
 */

export interface BudgetLedger {
  /** Local day key (yyyy-mm-dd in New York) the counts below belong to. */
  day: string;
  usdSpent: number;
  modelSessions: number;
  /** Sessions in progress, by id, with their participants. */
  running: Record<string, string[]>;
  /** Fingerprint -> when it last ran (ms), for cooldowns and duplicate discussions. */
  lastRun: Record<string, number>;
  breaker: CircuitBreaker;
}

export interface CircuitBreaker {
  /** Consecutive provider failures. */
  failures: number;
  /** While set and in the future, model levels are off and sessions fall back to level 1. */
  openUntil: number | null;
}

/** Provider failures in a row that open the breaker, and how long it stays open (doubling each time, at most 6 hours). */
export const BREAKER_AFTER = 3;
export const BREAKER_BASE_MIN = 15;
const BREAKER_MAX_MIN = 360;

export const emptyLedger = (day: string): BudgetLedger => ({ day, usdSpent: 0, modelSessions: 0, running: {}, lastRun: {}, breaker: { failures: 0, openUntil: null } });

/** A new day resets spend and session counts; cooldowns, running sessions and the breaker carry over. */
export function forDay(l: BudgetLedger, day: string): BudgetLedger {
  return l.day === day ? l : { ...l, day, usdSpent: 0, modelSessions: 0 };
}

export interface AdmitRequest {
  level: IntelligenceLevel;
  participants: readonly string[];
  fingerprint: string;
  /** Most this session could cost (its own cap). */
  maxUsd: number;
  now: number;
}

export type AdmitAnswer =
  | { ok: true; level: IntelligenceLevel; notes: string[] }
  | { ok: false; reason: string; code: "paused" | "concurrency" | "agent_busy" | "cooldown" };

/**
 * May this session start, and at what level? Concurrency and cooldowns refuse it; money limits and an open breaker
 * lower it to level 1 (still useful, costs nothing) rather than refuse.
 */
export function admit(l: BudgetLedger, p: IntelligencePolicy, r: AdmitRequest): AdmitAnswer {
  if (p.paused || !p.enabled) return { ok: false, reason: "Social intelligence is paused", code: "paused" };
  const running = Object.values(l.running);
  if (r.level >= 1 && running.length >= p.maxConcurrent) return { ok: false, reason: `Already ${running.length} sessions running (limit ${p.maxConcurrent})`, code: "concurrency" };
  const inOne = r.participants.find((id) => running.filter((ps) => ps.includes(id)).length >= p.maxPerAgent);
  if (r.level >= 1 && inOne) return { ok: false, reason: `${inOne} is already in a session`, code: "agent_busy" };
  const last = l.lastRun[r.fingerprint];
  if (r.level >= 1 && last !== undefined && r.now - last < p.cooldownMin * 60_000) {
    return { ok: false, reason: `The same group discussed the same knowledge ${Math.round((r.now - last) / 60_000)} min ago (cooldown ${p.cooldownMin} min)`, code: "cooldown" };
  }
  if (r.level < 2) return { ok: true, level: r.level, notes: [] };
  const notes: string[] = [];
  let level: IntelligenceLevel = r.level;
  if (l.breaker.openUntil !== null && r.now < l.breaker.openUntil) {
    notes.push("Model provider unavailable (circuit open): knowledge exchange only");
    level = 1;
  } else if (l.modelSessions >= p.dailySessions) {
    notes.push(`Daily model sessions used (${l.modelSessions} of ${p.dailySessions}): knowledge exchange only`);
    level = 1;
  } else if (r.maxUsd > p.sessionUsd || l.usdSpent + r.maxUsd > p.dailyUsd) {
    notes.push(`Daily intelligence budget left $${Math.max(0, p.dailyUsd - l.usdSpent).toFixed(2)}: knowledge exchange only`);
    level = 1;
  }
  return { ok: true, level, notes };
}

export function start(l: BudgetLedger, sessionId: string, participants: readonly string[], fingerprint: string, now: number, level: IntelligenceLevel): BudgetLedger {
  return {
    ...l,
    running: { ...l.running, [sessionId]: [...participants] },
    lastRun: { ...l.lastRun, [fingerprint]: now },
    modelSessions: l.modelSessions + (level >= 2 ? 1 : 0),
  };
}

export function finish(l: BudgetLedger, sessionId: string, usd: number): BudgetLedger {
  const running = { ...l.running };
  delete running[sessionId];
  return { ...l, running, usdSpent: Math.round((l.usdSpent + Math.max(0, usd)) * 1e6) / 1e6 };
}

/** Record a provider call's result: success closes the breaker, repeated failure opens it with growing back-off. */
export function providerResult(l: BudgetLedger, ok: boolean, now: number): BudgetLedger {
  if (ok) return { ...l, breaker: { failures: 0, openUntil: null } };
  const failures = l.breaker.failures + 1;
  if (failures < BREAKER_AFTER) return { ...l, breaker: { failures, openUntil: l.breaker.openUntil } };
  const minutes = Math.min(BREAKER_MAX_MIN, BREAKER_BASE_MIN * 2 ** (failures - BREAKER_AFTER));
  return { ...l, breaker: { failures, openUntil: now + minutes * 60_000 } };
}

/** Retries for one provider call: at most 2, waiting 2 s then 8 s. */
export const RETRY_DELAYS_MS = [2000, 8000] as const;
