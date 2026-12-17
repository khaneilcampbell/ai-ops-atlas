import { GOAL_STATUSES, isDate, isUuid, type Checked, type ObjectiveGoalRow } from "../data/records";
import { BENJAIRE_OBJECTIVES, type StrategicObjective } from "./objectives";

// Activating a Benjaire objective: Khaneil sets a target date and an approved budget, and Atlas
// stores the objective as an atlas.goals row (migration 0007) under its stable code, BJR-001...
// One goal registry, not two: the Life Strategy Center and missions read the same table. The row
// is built here from the objective's own definition, so the page only sends the date and budget
// and can't change the target, unit or owner on the way in.

/** The largest budget the page can approve in one go. Anything bigger is a conversation, not a click. */
export const MAX_ACTIVATION_BUDGET_USD = 10_000;

export interface ActivationInput {
  /** YYYY-MM-DD, after today. */
  targetDate: string;
  /** USD, 0 or more, whole cents. 0 means "no spending approved". */
  budgetUsd: number;
}

/** Checks what the page sends. `today` is YYYY-MM-DD in Khaneil's time zone. */
export function parseActivation(body: unknown, today: string): Checked<ActivationInput> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return { ok: false, error: "The body must be a JSON object." };
  const b = body as Record<string, unknown>;
  const extra = Object.keys(b).find((k) => k !== "targetDate" && k !== "budgetUsd");
  if (extra) return { ok: false, error: `Unknown property "${extra.slice(0, 60)}". Send targetDate and budgetUsd.` };
  if (!isDate(b.targetDate)) return { ok: false, error: "Pick a target date." };
  if (b.targetDate <= today) return { ok: false, error: "The target date has to be after today." };
  const budget = b.budgetUsd;
  if (typeof budget !== "number" || !Number.isFinite(budget) || budget < 0) return { ok: false, error: "Enter a budget of $0 or more." };
  if (budget > MAX_ACTIVATION_BUDGET_USD) return { ok: false, error: `Budgets over $${MAX_ACTIVATION_BUDGET_USD.toLocaleString("en-US")} aren't approved from this page.` };
  if (Math.abs(Math.round(budget * 100) - budget * 100) > 1e-6) return { ok: false, error: "The budget can't have fractions of a cent." };
  return { ok: true, value: { targetDate: b.targetDate, budgetUsd: Math.round(budget * 100) / 100 } };
}

/** The atlas.goals values an activated objective is stored as. Parent and dependencies are linked by the writer. */
export function activationGoalRow(o: StrategicObjective, input: ActivationInput): Record<string, string | number | boolean | null> {
  const usd = o.kpi.unit === "usd_cents";
  return {
    code: o.id,
    title: o.title,
    description: o.purpose,
    area: "business",
    level: "annual",
    domain: "business",
    priority: o.priority,
    status: "active",
    target_date: input.targetDate,
    success_criteria: o.acceptance.join(" ").slice(0, 2000) || null,
    metric_unit: usd ? "usd" : "count",
    baseline_value: null,
    target_value: usd ? o.kpi.target / 100 : o.kpi.target,
    progress_method: "verified_measurement",
    owner_agent_id: o.coordinatorAgentId,
    sensitivity: "standard",
    approval_required: true,
    budget_limit_usd: input.budgetUsd,
  };
}

/**
 * The objectives with what the database says about them laid over the definitions: status, target
 * date, approved budget and goal id. A row that doesn't look right is ignored, so a bad row can't
 * make a proposal look active.
 */
export function withGoalRows(rows: readonly ObjectiveGoalRow[], objectives: readonly StrategicObjective[] = BENJAIRE_OBJECTIVES): StrategicObjective[] {
  return objectives.map((o) => {
    const r = rows.find((x) => x.code === o.id);
    if (!r || !isUuid(r.id) || !(GOAL_STATUSES as readonly string[]).includes(r.status)) return o;
    const budget = r.budget_limit_usd === null ? null : Number(r.budget_limit_usd);
    return {
      ...o,
      status: r.status as StrategicObjective["status"],
      targetDate: r.target_date && isDate(r.target_date) ? r.target_date : null,
      approvedBudgetUsd: budget !== null && Number.isFinite(budget) ? budget : null,
      executiveGoalId: r.id,
      activatedOn: r.activated_on && isDate(r.activated_on) ? r.activated_on : null,
    };
  });
}
