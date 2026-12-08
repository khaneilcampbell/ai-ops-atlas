import { LIFE_DOMAINS } from "./domains";
import { dueForReview, type PendingApprovalRow, type StoredDecisionRow } from "./decisions";
import { goalProgress, isVerified } from "./goals";
import type { StrategySeed } from "./seeds";
import type { GoalMeasurement } from "./types";

// Phase 5: the scheduled Life Strategy reports, worked out from records with no model. The same
// function runs on the page (Reports) and on the site when an n8n schedule asks for one
// (server/data/strategyReports.ts), so what arrives on a schedule is what the page shows.
// No money figure is ever written into a report: objectives are named by code, progress is a share
// of the distance to target, and personal and health goals show only whether they are current.

export const REPORT_KINDS = ["daily", "weekly", "monthly"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];
export const REPORT_LABEL: Record<ReportKind, string> = { daily: "Daily brief", weekly: "Weekly review", monthly: "Monthly report" };

export interface ReportInput {
  seeds: readonly StrategySeed[];
  measurements: readonly GoalMeasurement[];
  approvals: readonly PendingApprovalRow[];
  /** Null before migration 0010. */
  decisions: readonly StoredDecisionRow[] | null;
  /** Agent work in the period, from the Task Center (page) or atlas.tasks (site). */
  work: { open: number; completed: number; failed: number; unaligned: number };
  now: Date;
  /** Atlas Intelligence 2.0 Phase 2: objectives saved from Mission Control (OBJ-###). Absent off the page and site. */
  objectives?: readonly { code: string; status: string; target_date: string | null }[];
  /** Organizational missions by state (atlas.missions). Absent when they can't be read. */
  missions?: readonly { state: string; mode: string }[];
}

export interface ReportFact {
  section: string;
  text: string;
  source: string;
}

export interface StrategyReport {
  kind: ReportKind;
  title: string;
  /** YYYY-MM-DD (daily), the week's Monday (weekly) or the month's first day (monthly), in UTC. */
  period: string;
  generatedAt: string;
  facts: ReportFact[];
}

const DAY = 86_400_000;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const iso = (d: Date) => d.toISOString().slice(0, 10);

export function periodOf(kind: ReportKind, now: Date): { start: Date; label: string } {
  if (kind === "daily") return { start: new Date(Date.parse(`${iso(now)}T00:00:00Z`) - DAY), label: iso(now) };
  if (kind === "weekly") {
    const monday = new Date(Date.parse(`${iso(now)}T00:00:00Z`) - ((now.getUTCDay() + 6) % 7) * DAY);
    return { start: new Date(monday.getTime() - 7 * DAY), label: iso(monday) };
  }
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  return { start: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)), label: iso(first) };
}

export function buildReport(kind: ReportKind, input: ReportInput): StrategyReport {
  const { now } = input;
  const today = iso(now);
  const { start, label } = periodOf(kind, now);
  const since = start.getTime();
  const objectives = input.seeds.filter((s) => s.level === "annual");
  const confirmed = objectives.filter((s) => s.ownerConfirmedAt && s.status !== "dropped");
  const active = confirmed.filter((s) => s.status === "active");
  const facts: ReportFact[] = [];
  const add = (section: string, text: string, source: string) => facts.push({ section, text, source });

  const drafts = objectives.filter((s) => s.status === "proposed");
  add("Objectives", `${plural(confirmed.length, "objective")} confirmed (${confirmed.filter((s) => s.status === "achieved").length} achieved), ${plural(drafts.length, "draft")} waiting for you.`, "Atlas Compass goals");

  const in30 = iso(new Date(now.getTime() + 30 * DAY));
  const due = active.filter((s) => s.targetDate && s.targetDate >= today && s.targetDate <= in30);
  if (due.length) add("Milestones", `Due within 30 days: ${due.map((s) => `${s.code} (${s.targetDate})`).join(", ")}.`, "Confirmed objectives (target dates)");
  const late = active.filter((s) => s.targetDate && s.targetDate < today);
  if (late.length) add("Risks", `Past the target date and not marked achieved: ${late.map((s) => s.code).join(", ")}.`, "Confirmed objectives (target dates)");
  const stale = active.filter((s) => s.progressMethod === "verified_measurement" && !input.measurements.some((m) => m.goalCode === s.code && isVerified(m) && Date.parse(m.measuredAt) >= now.getTime() - 31 * DAY));
  if (stale.length) add("Risks", `No verified number in a month for ${stale.map((s) => s.code).join(", ")}.`, "Atlas Compass measurements");

  const fresh = input.measurements.filter((m) => isVerified(m) && Date.parse(m.measuredAt) >= since);
  if (kind !== "daily" || fresh.length) add("Measurements", fresh.length ? `${plural(fresh.length, "verified number")} recorded for ${[...new Set(fresh.map((m) => m.goalCode))].join(", ")}.` : "No verified numbers recorded in this period.", "Atlas Compass measurements");

  if (kind !== "daily") {
    for (const s of active) {
      const p = goalProgress(s, input.seeds, input.measurements);
      add("Progress", `${s.code}: ${p.kind === "measured" ? `${Math.round(p.fraction * 100)}% of the way to target` : p.reason}`, p.kind === "measured" ? (s.sensitivity === "standard" ? p.basis : "Your verified entry (private)") : "Atlas Compass goals");
    }
    const newly = confirmed.filter((s) => Date.parse(s.ownerConfirmedAt!) >= since);
    if (newly.length) add("Objectives", `Confirmed in this period: ${newly.map((s) => s.code).join(", ")}.`, "Atlas Compass goals");
  }

  if (kind === "monthly") {
    for (const d of LIFE_DOMAINS) {
      const mine = confirmed.filter((s) => s.domain === d.id);
      add("Domains", `${d.label}: ${mine.length ? `${plural(mine.length, "confirmed objective")}, ${mine.filter((s) => s.status === "achieved").length} achieved` : "nothing confirmed yet"}.`, "Atlas Compass goals");
    }
  }

  if (input.objectives || input.missions) {
    const objs = input.objectives ?? [];
    const proposed = objs.filter((o) => o.status === "proposed").length;
    const activeObjs = objs.filter((o) => o.status === "active");
    const soon = activeObjs.filter((o) => o.target_date && o.target_date >= today && o.target_date <= in30).map((o) => o.code);
    const ms = input.missions ?? [];
    const by = (states: string[]) => ms.filter((m) => states.includes(m.state)).length;
    const parts = [
      `${plural(objs.length, "saved objective")} (${proposed} waiting for you to confirm, ${activeObjs.length} active)`,
      ...(input.missions ? [`${plural(by(["AWAITING_APPROVAL"]), "mission")} waiting for approval, ${by(["APPROVED", "RUNNING", "REVIEW"])} under way, ${by(["BLOCKED", "FAILED"])} blocked or failed, ${by(["COMPLETED"])} completed (${ms.filter((m) => m.mode === "live").length} live, the rest dry runs)`] : []),
    ];
    add("Mission Control", `${parts.join("; ")}.${soon.length ? ` Due within 30 days: ${soon.join(", ")}.` : ""}`, input.missions ? "Saved objectives; organizational missions" : "Saved objectives");
  }

  add("Agents", `${plural(input.work.completed, "task")} finished${input.work.failed ? `, ${input.work.failed} failed` : ""} in this period; ${input.work.open} open, ${input.work.unaligned} naming no objective.`, "Task Center");

  const reviews = input.decisions ? dueForReview(input.decisions, today) : [];
  const decided = input.decisions?.filter((d) => Date.parse(`${d.decided_on}T23:59:59Z`) >= since) ?? [];
  add(
    "Decisions",
    `${plural(input.approvals.length, "approval")} waiting${reviews.length ? `, ${plural(reviews.length, "past decision")} due for review` : ""}${kind !== "daily" && input.decisions ? `, ${plural(decided.length, "decision")} recorded in this period` : ""}.`,
    input.decisions ? "Database approvals; decision journal" : "Database approvals",
  );

  return { kind, title: `Atlas Compass ${REPORT_LABEL[kind].toLowerCase()} · ${label}`, period: label, generatedAt: now.toISOString(), facts };
}

/** The report as plain text, for the stored document's summary (at most 4,000 characters). */
export const reportText = (r: StrategyReport) => r.facts.map((f) => `${f.section}: ${f.text} (Source: ${f.source})`).join("\n").slice(0, 4000);
