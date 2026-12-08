import { department } from "../missions/departments";
import { MODULE_TYPES } from "../modules/catalog";
import {
  BENJAIRE_OBJECTIVES,
  FOUNDER_ACTIONS,
  kpiProgress,
  observeKpi,
  type Observation,
  type StrategicObjective,
} from "./objectives";
import type { BusinessData } from "./types";

// What the Strategic Objectives screen shows, worked out here so the screen only draws it. Every
// figure says where it came from or why it's unknown; nothing is estimated and nothing missing is
// shown as zero.

export const STATUS_LABEL: Record<StrategicObjective["status"], string> = {
  proposed: "Proposed · not active",
  active: "Active",
  paused: "Paused",
  achieved: "Achieved",
  dropped: "Dropped",
};

export const PRIORITY_LABEL: Record<StrategicObjective["priority"], string> = { critical: "Critical", high: "High", medium: "Medium", low: "Low" };

/** A figure for an overview tile: a value with its source, or unknown with the reason. */
export type Figure = { kind: "known"; text: string; source: string } | { kind: "unknown"; reason: string };

/** Whole dollars without cents ($1,000), otherwise two decimals ($12.50). */
const usd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", cents % 100 === 0 ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** A calendar date as "Mar 31, 2027". A date has no time of day, so no time zone applies. */
const calendarDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });

export function formatKpiValue(o: Pick<StrategicObjective, "kpi">, value: number): string {
  return o.kpi.unit === "usd_cents" ? usd(value) : `${value}`;
}

export interface ObjectiveCard {
  objective: StrategicObjective;
  department: string;
  buildings: string[];
  coordinator: string;
  agents: string[];
  automations: string[];
  target: string;
  observed: Observation;
  observedText: string | null;
  progress: number | null;
  deadline: string;
  budget: string;
  cost: string;
  approvals: string[];
  /** Objectives this one waits on that aren't active or achieved yet. */
  waitingOn: string[];
  nextAction: string;
}

/** The next thing Khaneil (not an agent) can do about an objective. */
export function nextAction(o: StrategicObjective, all: readonly StrategicObjective[] = BENJAIRE_OBJECTIVES): string {
  const waiting = o.dependsOn.filter((id) => {
    const d = all.find((x) => x.id === id);
    return !d || (d.status !== "active" && d.status !== "achieved");
  });
  switch (o.status) {
    case "proposed":
      return waiting.length ? `Review the plan. Best started after ${waiting.join(", ")}.` : "Review the plan, then activate it with a target date and budget.";
    case "active":
      return o.kpi.observed.kind === "unknown" ? "Record the first measurement with evidence." : "Review progress and evidence.";
    case "paused":
      return "Resume or drop it.";
    case "achieved":
    case "dropped":
      return "Nothing to do.";
  }
}

export function objectiveCard(o: StrategicObjective, data: Pick<BusinessData, "sales"> & Partial<Pick<BusinessData, "products" | "expenses">>, agentName: (id: string) => string, at: string, all: readonly StrategicObjective[] = BENJAIRE_OBJECTIVES): ObjectiveCard {
  const since = o.activatedOn ?? (o.kpi.baseline.kind === "observed" ? o.kpi.baseline.at.slice(0, 10) : null);
  const observed = o.status === "active" ? observeKpi(o, data, since, at) : o.kpi.observed;
  const kpi = { ...o.kpi, observed };
  return {
    objective: o,
    department: department(o.department)?.name ?? o.department,
    buildings: o.homeModules.map((m) => MODULE_TYPES[m]?.name ?? m),
    coordinator: agentName(o.coordinatorAgentId),
    agents: o.supportingAgentIds.map(agentName),
    automations: o.automationIds.map(agentName),
    target: formatKpiValue(o, o.kpi.target),
    observed,
    observedText: observed.kind === "observed" ? formatKpiValue(o, observed.value) : null,
    progress: kpiProgress(kpi),
    deadline: o.targetDate ? calendarDate(o.targetDate) : "Set when activated",
    budget: o.approvedBudgetUsd === null ? "Not approved" : usd(Math.round(o.approvedBudgetUsd * 100)),
    cost: o.actualCostUsd === null ? "Not recorded" : usd(Math.round(o.actualCostUsd * 100)),
    approvals: o.approvalsRequired.map((a) => FOUNDER_ACTIONS[a].label),
    waitingOn: o.dependsOn.filter((id) => {
      const d = all.find((x) => x.id === id);
      return !d || (d.status !== "active" && d.status !== "achieved");
    }),
    nextAction: nextAction(o, all),
  };
}

export interface ObjectivesOverview {
  grossRevenue: Figure;
  netSales: Figure;
  revenueTarget: Figure;
  active: number;
  proposed: number;
  /** Decisions only Khaneil can make right now (proposals to review). */
  pendingDecisions: number;
  productPipeline: Figure;
  risks: number;
  spending: Figure;
  missions: Figure;
}

/**
 * The executive overview. Gross and net come only from real sales recorded as verified, in USD;
 * net is gross minus refunds and fees. With no verified sale they are unknown, not $0.
 */
export function objectivesOverview(objectives: readonly StrategicObjective[], data: Pick<BusinessData, "sales" | "products">): ObjectivesOverview {
  const verified = data.sales.filter((s) => s.provenance === "real" && s.verification === "verified" && s.currency === "USD");
  const source = `${verified.length} verified Stripe sale${verified.length === 1 ? "" : "s"} in Atlas`;
  const none = "No verified USD sales recorded in Atlas yet.";
  const gross = verified.reduce((n, s) => n + s.grossCents, 0);
  const net = verified.reduce((n, s) => n + s.grossCents - s.refundCents - s.feeCents, 0);
  const revenue = objectives.find((o) => o.kpi.metric === "verified_gross_revenue");
  const realProducts = data.products.filter((p) => p.provenance === "real");
  const spent = objectives.filter((o) => o.actualCostUsd !== null);
  const objectiveMissions = objectives.flatMap((o) => o.missionIds);
  return {
    grossRevenue: verified.length ? { kind: "known", text: usd(gross), source } : { kind: "unknown", reason: none },
    netSales: verified.length ? { kind: "known", text: usd(net), source: `${source}, after refunds and fees` } : { kind: "unknown", reason: none },
    revenueTarget: revenue ? { kind: "known", text: usd(revenue.kpi.target), source: `${revenue.id} ${revenue.title} (${revenue.status === "proposed" ? "proposed" : revenue.status})` } : { kind: "unknown", reason: "No revenue objective." },
    active: objectives.filter((o) => o.status === "active").length,
    proposed: objectives.filter((o) => o.status === "proposed").length,
    pendingDecisions: objectives.filter((o) => o.status === "proposed").length,
    productPipeline: realProducts.length ? { kind: "known", text: `${realProducts.length}`, source: "Real products on the Products tab" } : { kind: "unknown", reason: "No real products recorded on the Products tab yet." },
    risks: objectives.reduce((n, o) => n + o.risks.length, 0),
    spending: spent.length ? { kind: "known", text: `$${spent.reduce((n, o) => n + (o.actualCostUsd ?? 0), 0).toFixed(2)}`, source: `${spent.length} objective${spent.length === 1 ? "" : "s"} with recorded spend` } : { kind: "unknown", reason: "No objective has recorded spend; none are active." },
    missions: objectiveMissions.length ? { kind: "known", text: `${objectiveMissions.length}`, source: "Missions linked to objectives" } : { kind: "unknown", reason: "No mission is linked to an objective yet." },
  };
}
