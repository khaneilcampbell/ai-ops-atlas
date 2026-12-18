/**
 * Measured results (Khaneil, 2026-12-17 "finish what's missing" #9): a mission's goal, what its costing step
 * forecast and what Stripe actually recorded for it, side by side. Pure functions: the server reads the rows
 * (server/missions/engine.ts missionResults), this turns them into a verdict.
 *
 * Nothing here is a model's opinion. The goal comes from the plan's own words ("$100 from 5 paying customers
 * within 30 days"), the forecast from the line Atlas's code computed in the costing step ("baseline 15 sales,
 * revenue $90.00"), and the actual from atlas.commerce_payments rows tagged with the mission's code.
 */

export interface MissionGoal {
  amountUsd: number;
  customers: number;
  days: number;
}

export interface MissionForecast {
  product: string;
  /** Baseline sales over the costing's 90-day window, and the revenue they bring. */
  baselineSales: number;
  baselineRevenueUsd: number;
  breakEvenSales: number | null;
}

export interface MissionActual {
  customers: number;
  netUsd: number;
  /** First and last paid day (YYYY-MM-DD), or null with no sales. */
  firstPaidOn: string | null;
}

export type ResultStatus = "met" | "on_track" | "behind" | "missed" | "not_started";

export interface MissionResults {
  goal: MissionGoal | null;
  forecast: MissionForecast | null;
  actual: MissionActual;
  /** Days since the mission was accepted (the clock for the goal window). */
  day: number | null;
  status: ResultStatus;
  summary: string;
}

const money = (n: number) => `$${n.toFixed(2)}`;

/** "$100 from 5 paying customers within 30 days", in any of the plan's texts. */
export function parseGoal(texts: readonly string[]): MissionGoal | null {
  for (const t of texts) {
    const m = /\$\s?(\d+(?:\.\d+)?)\s+from\s+(\d+)\s+(?:paying\s+)?customers?\s+(?:within|in)\s+(\d+)\s+days/i.exec(t);
    if (m) return { amountUsd: Number(m[1]), customers: Number(m[2]), days: Number(m[3]) };
  }
  return null;
}

/**
 * The costing step's computed line for the product (Atlas's own arithmetic, n8n "Build the department report").
 * Picks the candidate the recommendation names when it can, otherwise the first one.
 */
export function parseForecast(costingSummary: string, recommendation = ""): MissionForecast | null {
  const lines = costingSummary.split("\n").filter((l) => /baseline \d+ sales?, revenue \$/.test(l));
  if (!lines.length) return null;
  const rec = recommendation.toLowerCase();
  const line = lines.find((l) => rec.includes(l.split(":")[0].trim().toLowerCase())) ?? lines[0];
  const base = /baseline (\d+) sales?, revenue \$([\d.]+)/.exec(line);
  const be = /Break-even (\d+) sales?/.exec(line);
  if (!base) return null;
  return { product: line.split(":")[0].trim().slice(0, 80), baselineSales: Number(base[1]), baselineRevenueUsd: Number(base[2]), breakEvenSales: be ? Number(be[1]) : null };
}

/** Where the mission stands against its goal on a given day after acceptance. */
export function judgeResults(goal: MissionGoal | null, forecast: MissionForecast | null, actual: MissionActual, day: number | null): MissionResults {
  const got = `${actual.customers} paying customer${actual.customers === 1 ? "" : "s"} and ${money(actual.netUsd)} net`;
  const fc = forecast ? ` The costing forecast ${forecast.baselineSales} sales (${money(forecast.baselineRevenueUsd)}) over 90 days for ${forecast.product} at baseline.` : "";
  if (day === null) return { goal, forecast, actual, day, status: "not_started", summary: `Not accepted yet, so the goal clock hasn't started. So far: ${got}.${fc}` };
  if (!goal) return { goal, forecast, actual, day, status: actual.customers ? "on_track" : "not_started", summary: `Day ${day}: ${got}. The plan has no measurable goal to compare against.${fc}` };
  const target = `${money(goal.amountUsd)} from ${goal.customers} customers within ${goal.days} days`;
  const met = actual.customers >= goal.customers && actual.netUsd >= goal.amountUsd;
  if (met) return { goal, forecast, actual, day, status: "met", summary: `Goal met on day ${day}: ${got} against ${target}.${fc}` };
  if (day > goal.days) return { goal, forecast, actual, day, status: "missed", summary: `Goal missed: ${got} by day ${goal.days} against ${target}.${fc}` };
  // On track when sales keep pace with the goal's straight line (with a week's grace at the start).
  const expected = (goal.customers * Math.max(0, day - 7)) / Math.max(1, goal.days - 7);
  const status: ResultStatus = actual.customers >= expected ? "on_track" : "behind";
  return { goal, forecast, actual, day, status, summary: `Day ${day} of ${goal.days}: ${got} against ${target} (${status === "on_track" ? "on track" : "behind pace"}).${fc}` };
}
