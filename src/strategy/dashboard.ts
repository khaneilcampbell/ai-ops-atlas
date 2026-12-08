import { BENJAIRE_OBJECTIVES } from "../business/objectives";
import { statement, type Period } from "../business/finance";
import type { BusinessData } from "../business/types";
import type { Agent } from "../catalog/types";
import type { StoredTask } from "../tasks/types";
import { CHIEF_OF_STAFF_AGENT_ID, LIFE_DOMAINS, type LifeDomain } from "./domains";
import { goalProgress, isVerified, verifiedCurrent } from "./goals";
import { dueForReview, type PendingApprovalRow, type StoredDecisionRow } from "./decisions";
import type { StrategySeed } from "./seeds";
import type { GoalMeasurement, LifeDomainId, Progress } from "./types";

// What the Life Strategy Center shows, worked out from records Atlas already holds: the strategy
// drafts, the Business records, the Task Center and the agent catalog. Nothing is estimated or made
// up. A figure Atlas has no record for says so and names where it would come from; a fact always
// names its source. No model is called here.

// ── KPI cards ────────────────────────────────────────────────────────────────

export const KPI_IDS = [
  "employment_income",
  "monthly_income",
  "business_revenue",
  "business_profit",
  "debt",
  "emergency_savings",
  "career_progress",
  "brand_growth",
  "time_reclaimed",
  "objectives_completed",
] as const;
export type KpiId = (typeof KPI_IDS)[number];

export type KpiValue =
  | { kind: "value"; text: string; at: string | null }
  | { kind: "missing"; reason: string };

export interface KpiCard {
  id: KpiId;
  label: string;
  domain: LifeDomainId | null;
  value: KpiValue;
  /** The goal's target in words, "Not set" for a draft without one, or null when no goal owns this KPI. */
  target: string | null;
  /** Where the number comes from (or would come from). */
  source: string;
  /** The draft or confirmed goal behind this KPI. */
  goalCode: string | null;
  /** Oldest first; empty when there is no history. Each point is a real recorded value. */
  trend: { label: string; value: number }[];
  /** Personal money figures: hidden behind the privacy switch. */
  personal: boolean;
}

export interface DashboardInput {
  seeds: readonly StrategySeed[];
  measurements: readonly GoalMeasurement[];
  business: BusinessData;
  tasks: readonly StoredTask[];
  agents: readonly Agent[];
  now: Date;
  /** Pending database approvals (GET strategy); absent off the web page and Mac app. */
  approvals?: readonly PendingApprovalRow[];
  /** The decision journal; null before migration 0010. */
  decisions?: readonly StoredDecisionRow[] | null;
  /** Objectives saved from Mission Control (GET strategy). */
  objectives?: readonly { code: string; title?: string; status: string; target_date: string | null }[];
  /** Organizational missions, when the page can read them. */
  missions?: readonly { state: string; mode: string }[];
}

const usd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;

/** Calendar months ending with the one `now` is in, oldest first, as YYYY-MM-DD periods. */
export function lastMonths(now: Date, count: number): (Period & { label: string })[] {
  const out: (Period & { label: string })[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
    out.push({ from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10), label: start.toLocaleString("en-US", { month: "short", timeZone: "UTC" }) });
  }
  return out;
}

/** Benjaire's USD figures for a month: only real sales reconciled with the provider, and real expenses. */
function businessMonth(data: BusinessData, tasks: readonly StoredTask[], p: Period) {
  const verified = data.sales.filter((s) => s.provenance === "real" && s.verification === "verified");
  const real = data.expenses.filter((e) => e.provenance === "real");
  const st = statement(verified, real, tasks, p).currencies.find((c) => c.currency === "USD");
  return st ? { orders: st.orders, netCents: st.netRevenueCents, profitCents: st.profitCents, estimated: st.estimatedExpenseCents > 0 } : null;
}

function targetText(seed: StrategySeed | undefined): string | null {
  if (!seed) return null;
  if (seed.targetValue === null) return seed.status === "proposed" ? "Not set (draft)" : "Not set";
  const v = seed.metricUnit === "usd" ? `$${seed.targetValue.toLocaleString("en-US")}` : `${seed.targetValue}${seed.metricUnit === "hours" ? " h" : seed.metricUnit === "percent" ? "%" : ""}`;
  return seed.status === "proposed" ? `${v} (draft, unconfirmed)` : v;
}

function progressValue(p: Progress): KpiValue {
  return p.kind === "measured" ? { kind: "value", text: `${Math.round(p.fraction * 100)}%`, at: p.at } : { kind: "missing", reason: p.reason };
}

/** A KPI that reads a goal's verified measurement, or says it has none. */
function measuredKpi(id: KpiId, label: string, code: string, input: DashboardInput, source: string, personal: boolean): KpiCard {
  const seed = input.seeds.find((s) => s.code === code);
  // The latest verified number, whether or not a baseline exists: a figure Khaneil verified is a fact
  // even before progress toward the target can be worked out.
  const latest = seed ? verifiedCurrent(seed, input.measurements) : null;
  const fmt = (n: number) => (seed?.metricUnit === "usd" ? `$${n.toLocaleString("en-US")}` : seed?.metricUnit === "hours" ? `${n} h` : seed?.metricUnit === "percent" ? `${n}%` : String(n));
  const value: KpiValue = latest
    ? { kind: "value", text: fmt(latest.value), at: latest.measuredAt }
    : { kind: "missing", reason: !seed ? "No goal." : seed.status === "proposed" ? "Not recorded yet. You enter this when you confirm the goal." : "No verified number recorded yet." };
  const trend = seed
    ? input.measurements
        .filter((m) => m.goalCode === code && m.unit === seed.metricUnit && isVerified(m))
        .sort((a, b) => a.measuredAt.localeCompare(b.measuredAt))
        .slice(-6)
        .map((m) => ({ label: m.measuredAt.slice(5, 10), value: m.value }))
    : [];
  return { id, label, domain: seed?.domain ?? null, value, target: targetText(seed), source, goalCode: code, trend, personal };
}

export function kpiCards(input: DashboardInput): KpiCard[] {
  const months = lastMonths(input.now, 6);
  const history = months.map((m) => ({ m, b: businessMonth(input.business, input.tasks, m) }));
  const current = history[history.length - 1];
  const revenueTrend = history.some((h) => h.b) ? history.map((h) => ({ label: h.m.label, value: (h.b?.netCents ?? 0) / 100 })) : [];
  const revenueSeed = input.seeds.find((s) => s.code === "LS-004");
  const objectives = input.seeds.filter((s) => s.level === "annual");
  const confirmed = objectives.filter((s) => s.ownerConfirmedAt !== null && s.status !== "dropped");
  const achieved = confirmed.filter((s) => s.status === "achieved");
  const career = input.seeds.find((s) => s.code === "LS-001");

  return [
    measuredKpi("employment_income", "Annual employment income", "LS-002", input, "Your own entry, verified by you (pay slips or offer letter)", true),
    {
      id: "monthly_income",
      label: "Total monthly income",
      domain: "finance",
      value: { kind: "missing", reason: "Not recorded. No personal income source is connected to Atlas." },
      target: null,
      source: "Employment income you enter plus verified Benjaire revenue",
      goalCode: null,
      trend: [],
      personal: true,
    },
    {
      id: "business_revenue",
      label: "Monthly business revenue",
      domain: "business",
      value: current.b ? { kind: "value", text: usd(current.b.netCents), at: null } : { kind: "missing", reason: "No verified Benjaire sales recorded this month." },
      target: targetText(revenueSeed),
      source: "Business records: real sales reconciled with Stripe, net of refunds and fees (USD)",
      goalCode: "LS-004",
      trend: revenueTrend,
      personal: false,
    },
    {
      id: "business_profit",
      label: "Business profitability",
      domain: "business",
      value: current.b
        ? { kind: "value", text: `${usd(current.b.profitCents)}${current.b.estimated ? " (some costs estimated)" : ""}`, at: null }
        : { kind: "missing", reason: "No verified sales this month, so profit can't be worked out." },
      target: null,
      source: "Business records: verified net revenue minus real expenses this month (USD)",
      goalCode: null,
      trend: history.some((h) => h.b) ? history.map((h) => ({ label: h.m.label, value: (h.b?.profitCents ?? 0) / 100 })) : [],
      personal: false,
    },
    measuredKpi("debt", "Outstanding debt", "LS-005", input, "Your own entry, verified by you (statements)", true),
    measuredKpi("emergency_savings", "Emergency savings", "LS-006", input, "Your own entry, verified by you (statements)", true),
    {
      id: "career_progress",
      label: "Career advancement",
      domain: "career",
      value: career ? progressValue(goalProgress(career, input.seeds, input.measurements)) : { kind: "missing", reason: "No career objective." },
      target: career ? "AI-focused role accepted" : null,
      source: "Confirmed milestones under LS-001",
      goalCode: "LS-001",
      trend: [],
      personal: false,
    },
    {
      id: "brand_growth",
      label: "Professional brand growth",
      domain: "career",
      value: { kind: "missing", reason: "Not recorded. khaneilcampbell.com analytics aren't connected to Atlas." },
      target: null,
      source: "Site and GitHub profile analytics, once connected",
      goalCode: "LS-007",
      trend: [],
      personal: false,
    },
    measuredKpi("time_reclaimed", "Time reclaimed through automation", "LS-009", input, "Hours you verify; agent estimates are shown apart and never counted", false),
    {
      id: "objectives_completed",
      label: "Strategic objectives completed",
      domain: null,
      value: confirmed.length
        ? { kind: "value", text: `${achieved.length} of ${confirmed.length}`, at: null }
        : { kind: "missing", reason: `None confirmed yet. ${objectives.length} drafts wait for you.` },
      target: null,
      source: "Objectives you confirmed, and the ones you marked achieved",
      goalCode: null,
      trend: [],
      personal: false,
    },
  ];
}

// ── Domains ──────────────────────────────────────────────────────────────────

export interface DomainSummary {
  domain: LifeDomain;
  objectives: StrategySeed[];
  drafts: number;
  confirmed: number;
  achieved: number;
  /** Supporting agents as the catalog lists them (retired ones left out). */
  agents: { id: string; name: string; status: string }[];
  /** Open Task Center tasks assigned to those agents. */
  openTasks: number;
  /** Benjaire objectives this domain links to, with their status. */
  linked: { id: string; title: string; status: string }[];
}

const OPEN = new Set(["queued", "running", "blocked", "awaiting_approval"]);

export function domainSummaries(input: Pick<DashboardInput, "seeds" | "agents" | "tasks">): DomainSummary[] {
  const byId = new Map(input.agents.map((a) => [a.id, a]));
  return LIFE_DOMAINS.map((d) => {
    const objectives = input.seeds.filter((s) => s.level === "annual" && s.domain === d.id);
    const agents = d.supportingAgentIds.flatMap((id) => {
      const a = byId.get(id);
      return a && a.status !== "retired" ? [{ id, name: a.name, status: a.status }] : [];
    });
    const ids = new Set(agents.map((a) => a.id));
    return {
      domain: d,
      objectives,
      drafts: objectives.filter((o) => o.status === "proposed").length,
      confirmed: objectives.filter((o) => o.ownerConfirmedAt !== null).length,
      achieved: objectives.filter((o) => o.status === "achieved" && o.ownerConfirmedAt !== null).length,
      agents,
      openTasks: input.tasks.filter((t) => t.agentId && ids.has(t.agentId) && OPEN.has(t.status)).length,
      linked: d.linkedObjectiveIds.flatMap((id) => {
        const o = BENJAIRE_OBJECTIVES.find((x) => x.id === id);
        return o ? [{ id, title: o.title, status: o.status }] : [];
      }),
    };
  });
}

// ── Agent alignment ──────────────────────────────────────────────────────────

export interface AgentAlignment {
  /** Agents supporting at least one domain, with their open and recently finished tasks. */
  agents: { id: string; name: string; status: string; domains: LifeDomainId[]; open: number; completed30d: number; failed30d: number; costUsd30d: number }[];
  /** Open tasks that name no strategic objective. */
  unaligned: number;
  openTotal: number;
  awaitingApproval: StoredTask[];
}

export function agentAlignment(input: Pick<DashboardInput, "agents" | "tasks" | "now">): AgentAlignment {
  const since = new Date(input.now.getTime() - 30 * 86_400_000).toISOString();
  const domainsOf = new Map<string, LifeDomainId[]>();
  for (const d of LIFE_DOMAINS) for (const id of [CHIEF_OF_STAFF_AGENT_ID, ...d.supportingAgentIds]) domainsOf.set(id, [...(domainsOf.get(id) ?? []), d.id]);
  const byId = new Map(input.agents.map((a) => [a.id, a]));
  const agents = [...domainsOf.entries()].flatMap(([id, domains]) => {
    const a = byId.get(id);
    if (!a || a.status === "retired") return [];
    const mine = input.tasks.filter((t) => t.agentId === id);
    const recent = mine.filter((t) => t.updatedAt >= since);
    const costUsd30d = recent.reduce((n, t) => n + t.usage.reduce((m, u) => m + (u.cost?.usd ?? 0), 0), 0);
    return [{
      id,
      name: a.name,
      status: a.status,
      domains: [...new Set(domains)],
      open: mine.filter((t) => OPEN.has(t.status)).length,
      completed30d: recent.filter((t) => t.status === "completed").length,
      failed30d: recent.filter((t) => t.status === "failed").length,
      costUsd30d: Math.round(costUsd30d * 100) / 100,
    }];
  });
  const open = input.tasks.filter((t) => OPEN.has(t.status));
  return {
    agents,
    unaligned: open.filter((t) => !t.objective?.trim()).length,
    openTotal: open.length,
    awaitingApproval: open.filter((t) => t.status === "awaiting_approval"),
  };
}

// ── Briefing ─────────────────────────────────────────────────────────────────

export interface BriefingFact {
  section: "Priorities" | "Career" | "Benjaire" | "Finance" | "Agents" | "Decisions" | "Risks";
  text: string;
  /** Where the fact comes from, in plain words. */
  source: string;
}

export interface Briefing {
  generatedAt: string;
  /** Who prepares it: the Chief of Staff's display name, from the catalog. */
  preparedBy: string;
  facts: BriefingFact[];
  /** AI-written recommendations, kept apart from facts. Off while AI spend is paused. */
  recommendations: { state: "off"; reason: string };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Today's executive briefing: facts from Atlas records only, each with its source. */
export function briefing(input: DashboardInput): Briefing {
  const facts: BriefingFact[] = [];
  const objectives = input.seeds.filter((s) => s.level === "annual");
  const drafts = objectives.filter((s) => s.status === "proposed");
  const top = drafts.filter((s) => s.priority === "critical" || s.priority === "high");
  if (drafts.length) facts.push({ section: "Priorities", text: `${plural(drafts.length, "objective")} wait for your confirmation; ${top.length} are high priority or critical, starting with "${top[0]?.title ?? drafts[0].title}".`, source: "Atlas Compass drafts" });
  const today = input.now.toISOString().slice(0, 10);
  const in30 = new Date(input.now.getTime() + 30 * 86_400_000).toISOString().slice(0, 10);
  const due = objectives.filter((s) => s.ownerConfirmedAt && s.status === "active" && s.targetDate && s.targetDate <= in30);
  if (due.length) facts.push({ section: "Priorities", text: `${plural(due.length, "confirmed objective")} due within 30 days: ${due.map((d) => d.code).join(", ")}.`, source: "Confirmed objectives (target dates)" });
  const career = domainSummaries(input).find((d) => d.domain.id === "career")!;
  facts.push({ section: "Career", text: career.openTasks ? `${plural(career.openTasks, "open career task")} assigned to career agents.` : "No open career tasks in the Task Center.", source: "Task Center" });
  const bjr = BENJAIRE_OBJECTIVES.filter((o) => o.status === "active").length;
  const month = businessMonth(input.business, input.tasks, lastMonths(input.now, 1)[0]);
  facts.push({ section: "Benjaire", text: `${bjr} of ${BENJAIRE_OBJECTIVES.length} Benjaire objectives active. ${month ? `${usd(month.netCents)} verified net revenue from ${plural(month.orders, "order")} this month.` : "No verified sales recorded this month."}`, source: "Benjaire objectives; Business records" });
  // Personal money figures are never written into the brief, only whether they're current.
  const personalCodes = new Set(objectives.filter((s) => s.domain === "finance").map((s) => s.code));
  const recent = input.measurements.filter((m) => personalCodes.has(m.goalCode) && isVerified(m) && Date.parse(m.measuredAt) >= input.now.getTime() - 31 * 86_400_000);
  facts.push({
    section: "Finance",
    text: recent.length ? `${plural(new Set(recent.map((m) => m.goalCode)).size, "finance goal")} updated with verified figures in the last month (figures stay on the Overview, hidden until you tap).` : "No personal income, debt or savings figures verified in the last month, so nothing can be compared.",
    source: "Atlas Compass measurements",
  });
  const align = agentAlignment(input);
  const done = align.agents.reduce((n, a) => n + a.completed30d, 0);
  const failed = align.agents.reduce((n, a) => n + a.failed30d, 0);
  facts.push({ section: "Agents", text: `Supporting agents finished ${plural(done, "task")} in the last 30 days${failed ? ` and ${failed} failed` : ""}.`, source: "Task Center" });
  const approvals = input.approvals?.length ?? 0;
  const waiting = align.awaitingApproval.length + approvals;
  const reviews = input.decisions ? dueForReview(input.decisions, today).length : 0;
  facts.push({
    section: "Decisions",
    text: `${waiting ? `${plural(waiting, "item")} waiting for your approval` : "Nothing waiting for your approval"}${approvals ? ` (${approvals} from agents in the database)` : ""}.${reviews ? ` ${plural(reviews, "past decision")} due for review.` : ""}`,
    source: input.approvals ? "Task Center approvals; database approvals; decision journal" : "Task Center approvals",
  });
  const stale = objectives.filter((s) => s.ownerConfirmedAt && s.status === "active" && s.progressMethod === "verified_measurement" && !input.measurements.some((m) => m.goalCode === s.code && isVerified(m) && Date.parse(m.measuredAt) >= input.now.getTime() - 31 * 86_400_000));
  if (stale.length) facts.push({ section: "Risks", text: `No verified number in a month for ${stale.map((s) => s.code).join(", ")}.`, source: "Atlas Compass measurements" });
  const late = objectives.filter((s) => s.ownerConfirmedAt && s.status === "active" && s.targetDate && s.targetDate < today);
  if (late.length) facts.push({ section: "Risks", text: `Past the target date and not marked achieved: ${late.map((s) => s.code).join(", ")}.`, source: "Confirmed objectives (target dates)" });
  if (align.unaligned) facts.push({ section: "Risks", text: `${align.unaligned} of ${plural(align.openTotal, "open task")} name no strategic objective.`, source: "Task Center" });
  return {
    generatedAt: input.now.toISOString(),
    preparedBy: input.agents.find((a) => a.id === CHIEF_OF_STAFF_AGENT_ID)?.registry?.identity?.displayName ?? "Chief of Staff",
    facts,
    recommendations: { state: "off", reason: "AI recommendations are off: the Anthropic spend limit for Atlas agents is reached until you raise it. Facts above are worked out from records, with no model." },
  };
}
