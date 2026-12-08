import { DOMAIN_AREA } from "../strategy/types";
import type { LifeDomainId } from "../strategy/types";
import type { ObjectiveRecord } from "./goalEngine";

// Atlas Intelligence 2.0, Phase 1b: an objective from Mission Control saved in atlas.goals, the one
// objective store (docs/intelligence/assessment.md, decision 1). It is saved as a *proposed* goal with
// code OBJ-###, level "initiative" and Khaneil as owner; nothing runs because of it. Confirming,
// pausing or dropping it later goes through the same goal rows Atlas Compass already reads.
//
// The browser sends only what Khaneil saw; the server re-checks every field here and decides the
// area from the domain, so a request can't file a goal under an area agents are scoped to.

export const OBJECTIVE_CODE = /^OBJ-[0-9]{3}$/;
export const MAX_OBJECTIVES = 999;

export interface ObjectiveSave {
  fingerprint: string;
  title: string;
  request: string;
  targetOutcome: string;
  successCriteria: string[];
  domain: LifeDomainId | null;
  priority: "low" | "medium" | "high";
  deadline: string | null;
  budgetUsd: number | null;
}

/** What Mission Control sends when Khaneil presses Save objective. */
export function objectiveSaveOf(o: ObjectiveRecord): ObjectiveSave {
  return {
    fingerprint: o.approval.fingerprint,
    title: o.title,
    request: o.originalRequest,
    targetOutcome: o.targetOutcome,
    successCriteria: o.successCriteria.slice(0, 8),
    domain: o.domain,
    priority: o.priority === "high" ? "high" : o.priority === "low" ? "low" : "medium",
    deadline: o.deadline,
    budgetUsd: o.budget.stated ? o.budget.limitUsd : null,
  };
}

const DOMAINS: readonly LifeDomainId[] = ["career", "business", "finance", "wellbeing", "lifestyle", "impact"];
const text = (v: unknown, max: number): string | null =>
  typeof v === "string" && v.trim().length > 0 && v.trim().length <= max ? v.trim() : null;

/** The checked save, or the first problem in plain words. */
export function parseObjectiveSave(body: unknown, today: string): { ok: true; value: ObjectiveSave } | { ok: false; problem: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const fingerprint = typeof b.fingerprint === "string" && /^[0-9a-f]{8}$/.test(b.fingerprint) ? b.fingerprint : null;
  if (!fingerprint) return { ok: false, problem: "The plan fingerprint is missing." };
  const title = text(b.title, 200);
  if (!title) return { ok: false, problem: "The objective needs a title of up to 200 characters." };
  const request = text(b.request, 1500);
  if (!request) return { ok: false, problem: "The original request is missing or too long." };
  const targetOutcome = text(b.targetOutcome, 600);
  if (!targetOutcome) return { ok: false, problem: "The objective needs a target outcome." };
  const criteria = Array.isArray(b.successCriteria) ? b.successCriteria : [];
  if (criteria.length > 8 || !criteria.every((c) => text(c, 200))) return { ok: false, problem: "Success criteria: up to 8 lines of up to 200 characters." };
  const domain = b.domain === null || b.domain === undefined ? null : DOMAINS.includes(b.domain as LifeDomainId) ? (b.domain as LifeDomainId) : undefined;
  if (domain === undefined) return { ok: false, problem: "Unknown domain." };
  const priority = b.priority === "low" || b.priority === "high" ? b.priority : b.priority === "medium" || b.priority === undefined ? "medium" : null;
  if (!priority) return { ok: false, problem: "Priority is low, medium or high." };
  const deadline = b.deadline === null || b.deadline === undefined ? null : typeof b.deadline === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.deadline) ? b.deadline : undefined;
  if (deadline === undefined) return { ok: false, problem: "The deadline is a date (YYYY-MM-DD)." };
  if (deadline && deadline < today) return { ok: false, problem: "The deadline has already passed." };
  const budgetUsd = b.budgetUsd === null || b.budgetUsd === undefined ? null : typeof b.budgetUsd === "number" && Number.isFinite(b.budgetUsd) && b.budgetUsd >= 0 && b.budgetUsd <= 100_000 ? Math.round(b.budgetUsd * 100) / 100 : undefined;
  if (budgetUsd === undefined) return { ok: false, problem: "The budget is a dollar amount from 0 to 100,000." };
  return { ok: true, value: { fingerprint, title, request, targetOutcome, successCriteria: (criteria as string[]).map((c) => c.trim()), domain, priority, deadline, budgetUsd } };
}

/** The atlas.goals columns for a saved objective (0001 + 0007 checks hold for every input). */
export function objectiveGoalRow(s: ObjectiveSave, code: string): Record<string, string | number | boolean | null> {
  return {
    code,
    title: s.title,
    description: `${s.targetOutcome}\n\nAsked: ${s.request}\n\nGoal Engine plan ${s.fingerprint}`.slice(0, 4000),
    area: s.domain ? DOMAIN_AREA[s.domain] : "projects",
    // An unclassified objective has no level: 0007 requires a domain for every level but vision.
    level: s.domain ? "initiative" : null,
    domain: s.domain,
    priority: s.priority,
    status: "proposed",
    target_date: s.deadline,
    success_criteria: s.successCriteria.length ? s.successCriteria.map((c) => `- ${c}`).join("\n").slice(0, 2000) : null,
    progress_method: "milestones",
    approval_required: true,
    budget_limit_usd: s.budgetUsd,
    sensitivity: "standard",
  };
}

/** The next free OBJ code, or null when all 999 are used. */
export function nextObjectiveCode(used: readonly string[]): string | null {
  const taken = new Set(used.filter((c) => OBJECTIVE_CODE.test(c)).map((c) => Number(c.slice(4))));
  for (let n = 1; n <= MAX_OBJECTIVES; n++) if (!taken.has(n)) return `OBJ-${String(n).padStart(3, "0")}`;
  return null;
}

/** The fingerprint a stored objective was saved from, so the same plan is saved once. */
export const fingerprintInDescription = (description: string | null): string | null => description?.match(/Goal Engine plan ([0-9a-f]{8})$/)?.[1] ?? null;
