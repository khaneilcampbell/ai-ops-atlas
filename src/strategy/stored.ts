import { isDate, isUuid, type Checked } from "../data/records";
import { CODE } from "./goals";
import { LIFE_DOMAINS } from "./domains";
import { domainCode, LIFE_STRATEGY_SEEDS, RETIRED_OBJECTIVE_CODES, seedByCode, toGoalRow, type StrategySeed } from "./seeds";
import { LIFE_DOMAIN_IDS, METRIC_UNITS, PROGRESS_METHODS, SENSITIVITIES, STRATEGY_GOAL_STATUSES, type GoalMeasurement, type LifeDomainId, type MetricUnit, type ProgressMethod, type Sensitivity, type StrategyGoalStatus, type StrategyPriority } from "./types";

// Phase 3: what Khaneil stores about his objectives, and how it lays over the drafts. The drafts in
// seeds.ts stay the wording; the database (atlas.goals + goal_measurements, migration 0007) holds his
// decisions: confirmed or not, target, baseline, date, budget, status and verified measurements.
// Personal figures (income, debt, savings) live only in the database, never in this public source.
// Every write is Khaneil's own, made on the signed-in web page (server/data/strategy.ts).

/** The largest budget the page approves in one go, the same ceiling as Benjaire's objectives. */
export const MAX_GOAL_BUDGET_USD = 10_000;
const MAX_VALUE = 999_999_999_999; // numeric(14, 2)

/** An atlas.goals row as GET strategy returns it. Numbers come back from Postgres as text. */
export interface StoredGoalRow {
  id: string;
  code: string;
  title: string;
  description: string | null;
  /** Khaneil's success criteria (and notes); null on rows stored before the wording moved here. */
  success_criteria?: string | null;
  status: string;
  target_date: string | null;
  target_value: string | number | null;
  baseline_value: string | number | null;
  budget_limit_usd: string | number | null;
  owner_confirmed_at: string | null;
  archived_at: string | null;
  version: number;
  updated_at: string;
  /** The goal's shape, returned since objectives can be created in Compass (2026-12-26). Older sites leave them out. */
  level?: string | null;
  domain?: string | null;
  priority?: string | null;
  metric_unit?: string | null;
  progress_method?: string | null;
  sensitivity?: string | null;
}

/** An atlas.goal_measurements row as GET strategy returns it, joined to its goal's code. */
export interface StoredMeasurementRow {
  goal_code: string;
  value: string | number;
  unit: string;
  measured_at: string;
  source: string;
  evidence_url: string | null;
  origin: string;
  owner_verified_at: string | null;
}

export interface ConfirmInput {
  /** Khaneil's own wording, when he edits the draft's. */
  title: string | null;
  description: string | null;
  targetDate: string | null;
  targetValue: number | null;
  baselineValue: number | null;
  budgetUsd: number | null;
}

export interface MeasurementInput {
  value: number;
  measuredAt: string;
  source: string;
  evidenceUrl: string | null;
}

/** Status changes Khaneil can make after confirming. "archived" hides a goal without deleting it. */
export const STATUS_ACTIONS = ["active", "paused", "achieved", "dropped", "archived"] as const;
export type StatusAction = (typeof STATUS_ACTIONS)[number];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const extraKey = (b: Record<string, unknown>, allowed: readonly string[]) => Object.keys(b).find((k) => !allowed.includes(k));

function amount(name: string, v: unknown, { min = -MAX_VALUE, cents = true } = {}): Checked<number | null> {
  if (v === null || v === undefined || v === "") return { ok: true, value: null };
  if (typeof v !== "number" || !Number.isFinite(v)) return { ok: false, error: `${name} must be a number.` };
  if (v < min || v > MAX_VALUE) return { ok: false, error: `${name} is out of range.` };
  if (cents && Math.abs(Math.round(v * 100) - v * 100) > 1e-6) return { ok: false, error: `${name} can't have fractions of a cent.` };
  return { ok: true, value: Math.round(v * 100) / 100 };
}

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
function text(name: string, v: unknown, max: number): Checked<string | null> {
  if (v === null || v === undefined) return { ok: true, value: null };
  if (typeof v !== "string") return { ok: false, error: `${name} must be text.` };
  const t = v.trim();
  if (CONTROL.test(t)) return { ok: false, error: `${name} has control characters.` };
  if (t.length > max) return { ok: false, error: `${name} is longer than ${max} characters.` };
  return { ok: true, value: t.length ? t : null };
}

/**
 * Checks a confirmation. A measured goal needs a target (from the request, or the draft's own) and a
 * goal with a unit can take a baseline. `today` is YYYY-MM-DD in Khaneil's time zone.
 */
export function parseConfirm(body: unknown, seed: StrategySeed, today: string): Checked<ConfirmInput> {
  if (!isObject(body)) return { ok: false, error: "The body must be a JSON object." };
  const extra = extraKey(body, ["title", "description", "targetDate", "targetValue", "baselineValue", "budgetUsd"]);
  if (extra) return { ok: false, error: `Unknown property "${extra.slice(0, 60)}".` };
  const title = text("The title", body.title, 200);
  if (!title.ok) return title;
  const description = text("The description", body.description, 4000);
  if (!description.ok) return description;
  const targetDate = body.targetDate ?? null;
  if (targetDate !== null && !isDate(targetDate)) return { ok: false, error: "The target date must look like 2027-06-30." };
  if (typeof targetDate === "string" && targetDate <= today) return { ok: false, error: "The target date has to be after today." };
  const target = amount("The target", body.targetValue);
  if (!target.ok) return target;
  const baseline = amount("The baseline", body.baselineValue);
  if (!baseline.ok) return baseline;
  const budget = amount("The budget", body.budgetUsd, { min: 0 });
  if (!budget.ok) return budget;
  if (budget.value !== null && budget.value > MAX_GOAL_BUDGET_USD) return { ok: false, error: `Budgets over $${MAX_GOAL_BUDGET_USD.toLocaleString("en-US")} aren't approved from this page.` };
  if (seed.metricUnit === null && (target.value !== null || baseline.value !== null)) return { ok: false, error: `${seed.code} isn't measured in numbers, so it takes no target or baseline.` };
  const targetValue = target.value ?? seed.targetValue;
  if (seed.progressMethod === "verified_measurement" && targetValue === null) return { ok: false, error: `${seed.code} is measured, so it needs a target.` };
  return { ok: true, value: { title: title.value, description: description.value, targetDate: targetDate as string | null, targetValue, baselineValue: baseline.value, budgetUsd: budget.value } };
}

/** The wording already stored for a goal, which the public placeholders in seeds.ts must never overwrite. */
export type StoredWording = Pick<StoredGoalRow, "title" | "description" | "success_criteria">;

const keep = (seed: StrategySeed, stored?: StoredWording | null) => ({
  title: stored?.title || seed.title,
  description: stored ? (stored.description ?? null) : seed.description || null,
  success_criteria: stored?.success_criteria ?? (seed.successCriteria || null),
});

/** The atlas.goals values a confirmed goal is stored as: Khaneil's typed wording, else what's stored, else the placeholder. */
export function confirmedGoalRow(seed: StrategySeed, input: ConfirmInput, stored?: StoredWording | null): Record<string, string | number | boolean | null> {
  const k = keep(seed, stored);
  return {
    ...toGoalRow(seed),
    ...k,
    title: input.title ?? k.title,
    description: input.description ?? k.description,
    status: "active",
    target_date: input.targetDate,
    target_value: input.targetValue,
    baseline_value: input.baselineValue,
    budget_limit_usd: input.budgetUsd,
  };
}

/** The structure rows (vision, domain) are stored confirmed as soon as anything under them is. */
export const structureRow = (seed: StrategySeed, input?: Pick<ConfirmInput, "title" | "description">, stored?: StoredWording | null) => {
  const k = keep(seed, stored);
  return { ...toGoalRow(seed), ...k, title: input?.title ?? k.title, description: input?.description ?? k.description, status: "active" };
};

export interface WordingInput {
  title: string;
  description: string | null;
}

/** Checks a rewording of a goal Khaneil already confirmed: a title is required, the description may be cleared. */
export function parseWording(body: unknown): Checked<WordingInput> {
  if (!isObject(body)) return { ok: false, error: "The body must be a JSON object." };
  const extra = extraKey(body, ["title", "description"]);
  if (extra) return { ok: false, error: `Unknown property "${extra.slice(0, 60)}".` };
  const title = text("The title", body.title, 200);
  if (!title.ok) return title;
  if (title.value === null) return { ok: false, error: "Enter a title." };
  const description = text("The description", body.description, 4000);
  if (!description.ok) return description;
  return { ok: true, value: { title: title.value, description: description.value } };
}

export function parseStatus(body: unknown): Checked<StatusAction> {
  if (!isObject(body)) return { ok: false, error: "The body must be a JSON object." };
  const extra = extraKey(body, ["status"]);
  if (extra) return { ok: false, error: `Unknown property "${extra.slice(0, 60)}".` };
  return (STATUS_ACTIONS as readonly unknown[]).includes(body.status) ? { ok: true, value: body.status as StatusAction } : { ok: false, error: `status must be one of: ${STATUS_ACTIONS.join(", ")}.` };
}

/** Why a status change isn't allowed, or null. Drafts are confirmed first; dropped and achieved are final except archiving. */
export function statusProblem(from: string, to: StatusAction, archived: boolean): string | null {
  if (archived) return "This goal is archived.";
  if (from === "proposed") return "Confirm the draft first.";
  if (to === "archived") return null;
  if (from === to) return `It's already ${from}.`;
  if (from === "achieved" || from === "dropped") return `It's ${from}; archive it instead.`;
  return null;
}

/** Checks a measurement Khaneil records. `now` bounds the time: no measurements from the future. */
export function parseMeasurement(body: unknown, now: Date): Checked<MeasurementInput> {
  if (!isObject(body)) return { ok: false, error: "The body must be a JSON object." };
  const extra = extraKey(body, ["value", "measuredAt", "source", "evidenceUrl"]);
  if (extra) return { ok: false, error: `Unknown property "${extra.slice(0, 60)}".` };
  const value = amount("The value", body.value);
  if (!value.ok) return value;
  if (value.value === null) return { ok: false, error: "Enter the value." };
  const at = typeof body.measuredAt === "string" ? Date.parse(body.measuredAt) : NaN;
  if (Number.isNaN(at)) return { ok: false, error: "measuredAt must be a date and time." };
  if (at > now.getTime() + 5 * 60_000) return { ok: false, error: "A measurement can't be in the future." };
  const source = typeof body.source === "string" ? body.source.trim() : "";
  if (source.length < 3 || source.length > 300) return { ok: false, error: "Say where the number comes from (3 to 300 characters)." };
  const url = body.evidenceUrl ?? null;
  if (url !== null) {
    if (typeof url !== "string" || url.length > 2000) return { ok: false, error: "The evidence link must be an https link." };
    try {
      const u = new URL(url);
      if (u.protocol !== "https:" || u.username || u.password) return { ok: false, error: "The evidence link must be an https link without a user name or password." };
    } catch {
      return { ok: false, error: "The evidence link isn't a valid link." };
    }
  }
  return { ok: true, value: { value: value.value, measuredAt: new Date(at).toISOString(), source, evidenceUrl: url as string | null } };
}

/** A new objective Khaneil creates in Compass (2026-12-26). Its code, owner and sensitivity are Atlas's, never the request's. */
export interface CreateInput {
  domain: LifeDomainId;
  title: string;
  description: string | null;
  priority: StrategyPriority;
  progressMethod: ProgressMethod;
  metricUnit: MetricUnit | null;
  targetValue: number | null;
  baselineValue: number | null;
  targetDate: string | null;
  budgetUsd: number | null;
}

export const PRIORITIES: readonly StrategyPriority[] = ["low", "medium", "high", "critical"];
const CREATE_KEYS = ["domain", "title", "description", "priority", "progressMethod", "metricUnit", "targetValue", "baselineValue", "targetDate", "budgetUsd"];

/** Checks a new objective. A measured one needs a unit and a target; the others take neither. */
export function parseCreate(body: unknown, today: string): Checked<CreateInput> {
  if (!isObject(body)) return { ok: false, error: "The body must be a JSON object." };
  const extra = extraKey(body, CREATE_KEYS);
  if (extra) return { ok: false, error: `Unknown property "${extra.slice(0, 60)}".` };
  if (!(LIFE_DOMAIN_IDS as readonly unknown[]).includes(body.domain)) return { ok: false, error: `Pick an area: ${LIFE_DOMAIN_IDS.join(", ")}.` };
  const title = text("The objective", body.title, 200);
  if (!title.ok) return title;
  if (title.value === null || title.value.length < 3) return { ok: false, error: "Write the objective (at least 3 characters)." };
  const description = text("Why it matters", body.description, 4000);
  if (!description.ok) return description;
  const priority = body.priority ?? "medium";
  if (!(PRIORITIES as readonly unknown[]).includes(priority)) return { ok: false, error: `priority must be one of: ${PRIORITIES.join(", ")}.` };
  if (!(PROGRESS_METHODS as readonly unknown[]).includes(body.progressMethod)) return { ok: false, error: "Say how you'll know it's done." };
  const method = body.progressMethod as ProgressMethod;
  const unit = body.metricUnit ?? null;
  if (unit !== null && !(METRIC_UNITS as readonly unknown[]).includes(unit)) return { ok: false, error: `The unit must be one of: ${METRIC_UNITS.join(", ")}.` };
  const target = amount("The target", body.targetValue);
  if (!target.ok) return target;
  const baseline = amount("The baseline", body.baselineValue);
  if (!baseline.ok) return baseline;
  if (method === "verified_measurement") {
    if (unit === null) return { ok: false, error: "A measured objective needs a unit." };
    if (target.value === null) return { ok: false, error: "A measured objective needs a target." };
  } else if (unit !== null || target.value !== null || baseline.value !== null) return { ok: false, error: "Only a measured objective takes a unit, target or baseline." };
  const targetDate = body.targetDate ?? null;
  if (targetDate !== null && !isDate(targetDate)) return { ok: false, error: "The target date must look like 2027-06-30." };
  if (typeof targetDate === "string" && targetDate <= today) return { ok: false, error: "The target date has to be after today." };
  const budget = amount("The budget", body.budgetUsd, { min: 0 });
  if (!budget.ok) return budget;
  if (budget.value !== null && budget.value > MAX_GOAL_BUDGET_USD) return { ok: false, error: `Budgets over $${MAX_GOAL_BUDGET_USD.toLocaleString("en-US")} aren't approved from this page.` };
  return {
    ok: true,
    value: { domain: body.domain as LifeDomainId, title: title.value, description: description.value, priority: priority as StrategyPriority, progressMethod: method, metricUnit: unit as MetricUnit | null, targetValue: target.value, baselineValue: baseline.value, targetDate: targetDate as string | null, budgetUsd: budget.value },
  };
}

const OBJECTIVE = /^LS-(\d{3})$/;

/** The next free annual objective code after every draft, stored row and retired code. Null once LS-999 is used. */
export function nextObjectiveCode(taken: Iterable<string>): string | null {
  let top = 0;
  for (const c of [...LIFE_STRATEGY_SEEDS.map((s) => s.code), ...RETIRED_OBJECTIVE_CODES, ...taken]) {
    const m = OBJECTIVE.exec(c);
    if (m) top = Math.max(top, Number(m[1]));
  }
  return top >= 999 ? null : `LS-${String(top + 1).padStart(3, "0")}`;
}

/** The sensitivity an objective in this area starts at (the domain's default), so a health goal stays private. */
export const domainSensitivity = (domain: LifeDomainId): Sensitivity => LIFE_DOMAINS.find((d) => d.id === domain)?.defaultSensitivity ?? "personal";

/** How a new objective counts as done, in plain words, from how Khaneil said he'd know. */
export const DONE_WHEN: Record<ProgressMethod, string> = {
  verified_measurement: "It reaches its target, from numbers you verified.",
  milestones: "Every milestone is done.",
  owner_confirmation: "You confirm it's achieved.",
};

/** The goal a new objective is stored as: active, Khaneil's own, with no agent named as owner (he picks one later, on purpose). */
export function createdSeed(code: string, input: CreateInput): StrategySeed {
  return {
    id: null,
    code,
    level: "annual",
    parent: domainCode(input.domain),
    domain: input.domain,
    title: input.title,
    description: input.description ?? "",
    successCriteria: DONE_WHEN[input.progressMethod],
    priority: input.priority,
    status: "active",
    targetDate: input.targetDate,
    metricUnit: input.metricUnit,
    baselineValue: input.baselineValue,
    targetValue: input.targetValue,
    progressMethod: input.progressMethod,
    ownerAgentId: null,
    dependsOn: [],
    sensitivity: domainSensitivity(input.domain),
    approvalRequired: true,
    budgetLimitUsd: input.budgetUsd,
    ownerConfirmedAt: null,
    archivedAt: null,
    updatedAt: null,
    linkedObjectiveIds: [],
    note: null,
  };
}

const oneOf = <T extends string>(list: readonly T[], v: unknown): T | null => ((list as readonly unknown[]).includes(v) ? (v as T) : null);

/**
 * An objective Khaneil created in Compass, rebuilt from its stored row: an LS code with no draft, an
 * annual level and a known area. Anything else is null, so a stray row never turns into a goal.
 */
export function seedFromRow(r: StoredGoalRow): StrategySeed | null {
  if (!OBJECTIVE.test(r.code) || seedByCode(r.code) || r.level !== "annual") return null;
  const domain = oneOf(LIFE_DOMAIN_IDS, r.domain);
  const method = oneOf(PROGRESS_METHODS, r.progress_method);
  if (!domain || !method) return null;
  const unit = oneOf(METRIC_UNITS, r.metric_unit);
  return {
    ...createdSeed(r.code, { domain, title: r.title, description: r.description, priority: oneOf(PRIORITIES, r.priority) ?? "medium", progressMethod: method, metricUnit: unit, targetValue: null, baselineValue: null, targetDate: null, budgetUsd: null }),
    sensitivity: oneOf(SENSITIVITIES, r.sensitivity) ?? domainSensitivity(domain),
  };
}

const num = (v: string | number | null): number | null => {
  if (v === null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * The drafts with what the database says laid over them, then the objectives Khaneil created in
 * Compass. A row that doesn't look right is ignored, so a bad row can't make a draft look confirmed.
 * Archived goals drop out of the list.
 */
export function withStoredGoals(seeds: readonly StrategySeed[], rows: readonly StoredGoalRow[]): StrategySeed[] {
  const byCode = new Map(rows.filter((r) => CODE.test(r.code) && isUuid(r.id) && (STRATEGY_GOAL_STATUSES as readonly string[]).includes(r.status)).map((r) => [r.code, r]));
  const out: StrategySeed[] = [];
  const known = new Set(seeds.map((s) => s.code));
  const created = [...byCode.values()].filter((r) => !known.has(r.code)).map(seedFromRow).filter((s): s is StrategySeed => s !== null).sort((a, b) => a.code.localeCompare(b.code));
  for (const s of [...seeds, ...created]) {
    const r = byCode.get(s.code);
    if (!r) {
      out.push(s);
      continue;
    }
    if (r.archived_at) continue;
    const confirmed = r.owner_confirmed_at;
    out.push({
      ...s,
      id: r.id,
      title: r.title || s.title,
      description: r.description ?? s.description,
      successCriteria: r.success_criteria || s.successCriteria,
      status: confirmed || r.status === "proposed" ? (r.status as StrategyGoalStatus) : "proposed",
      targetDate: r.target_date && isDate(r.target_date) ? r.target_date : null,
      targetValue: num(r.target_value) ?? s.targetValue,
      baselineValue: num(r.baseline_value),
      budgetLimitUsd: num(r.budget_limit_usd),
      ownerConfirmedAt: confirmed,
      updatedAt: r.updated_at,
    });
  }
  return out;
}

/** Stored measurements as the page's model. Rows with a unit Atlas doesn't know are dropped. */
export function measurementsOf(rows: readonly StoredMeasurementRow[]): GoalMeasurement[] {
  const out: GoalMeasurement[] = [];
  for (const r of rows) {
    const value = num(r.value);
    if (value === null || !(METRIC_UNITS as readonly string[]).includes(r.unit) || !["owner", "agent", "system"].includes(r.origin)) continue;
    out.push({ goalCode: r.goal_code, value, unit: r.unit as MetricUnit, measuredAt: r.measured_at, source: r.source, evidenceUrl: r.evidence_url, origin: r.origin as GoalMeasurement["origin"], ownerVerifiedAt: r.owner_verified_at });
  }
  return out;
}

/** The drafts Khaneil can confirm through these routes. Created objectives are looked up in the database instead (server/data/strategy.ts). */
export const strategySeed = (code: string): StrategySeed | undefined => (/^LS[VD]?-\d{3}$/.test(code) ? seedByCode(code) : undefined);

/** Suggestions for a task's objective field: each annual objective as "LS-004 · title". */
export const objectiveChoices = (seeds: readonly StrategySeed[]) => seeds.filter((s) => s.level === "annual" && s.status !== "dropped" && s.status !== "achieved").map((s) => `${s.code} · ${s.title}`);

/** The Life Strategy goal code a task's objective names, if it starts with one ("LS-004 · ..."). */
export const objectiveCodeOf = (objective: string | undefined): string | null => /^(LS-\d{3})\b/.exec(objective?.trim() ?? "")?.[1] ?? null;
