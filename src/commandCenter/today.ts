// The "Today" Journey block at the top of Mission Control Overview (Khaneil picked design A,
// 2026-12-14). It answers three questions (what matters, what needs you, what happened), then lists
// numbered steps: needs you, goals and their missions, blocked or overdue, results, next action.
//
// Everything here is read from the records that already own it: atlas.goals and
// goal_measurements (Compass), missions, decisions, atlas.approvals, GitHub re-run proposals and
// the attention items. Nothing is copied or stored, and nothing is invented: when a source can't
// be read on this device the block says so instead of showing zero. Approving still happens on the
// record's own screen; a line here only says where to go.

import type { MissionView } from "../missions/types";
import { MISSION_STATE_LABEL } from "../missions/types";
import type { DecisionView } from "../decisions/types";
import type { StoredGoalRow, StoredMeasurementRow } from "../strategy/stored";
import { missionLink } from "../strategy/goalLink";
import type { PendingApprovalRow } from "../strategy/decisions";
import type { Proposal } from "../approvals/proposals";
import type { AttentionItem } from "../lib/derive";
import type { Watch } from "../alerts/alerts";
import { formatDay } from "../lib/timezone";

/** One source as the screen read it: the rows, or why there are none. */
export type Source<T> = { ok: true; rows: readonly T[] } | { ok: false; why: string };

export interface TodayInputs {
  now: Date;
  goals: Source<StoredGoalRow>;
  measurements: Source<StoredMeasurementRow>;
  approvals: Source<PendingApprovalRow>;
  missions: Source<MissionView>;
  decisions: Source<DecisionView>;
  reruns: readonly Proposal[];
  attention: readonly AttentionItem[];
  /** Open agent alerts (failing or silent), the same ones the header alert pill shows. */
  alerts?: readonly Watch[];
}

/** Where a line opens. The screen turns this into a view, a fold or a selection. */
export type TodayTarget =
  | { to: "decisions" }
  | { to: "missions" }
  | { to: "approvals" }
  | { to: "compass" }
  | { to: "agent"; id: string }
  | { to: "repo"; id: string }
  | { to: "settings" };

export type TodayVerb = "Decide" | "Approve" | "Review" | "Fix" | "Unblock" | "Plan" | "Link";

export interface TodayLine {
  id: string;
  verb: TodayVerb;
  urgent: boolean;
  title: string;
  detail: string;
  source: string;
  open: TodayTarget;
  /** When the thing started waiting, for ordering. */
  since: string | null;
}

export interface TodayGoal {
  id: string;
  code: string;
  title: string;
  work: { code: string; title: string; state: string; kind: "mission" | "decision" }[];
  latest: { value: string; at: string; verified: boolean; source: string } | null;
}

export interface Today {
  answers: { matters: string; mattersNote: string; needs: string; needsNote: string; happened: string; happenedNote: string };
  needs: TodayLine[];
  goals: TodayGoal[] | null;
  noGoal: TodayLine[];
  blocked: TodayLine[];
  results: { measured: number; verified: number; missionsDone: number; exceptions: number } | null;
  next: TodayLine | null;
  /** Sources that couldn't be read, in plain words. */
  missing: string[];
}

const DAY = 86_400_000;
const OPEN_DECISION = new Set(["draft", "under_review", "awaiting_approval", "approved", "approved_with_conditions", "revision_requested", "executing", "executed", "outcome_evaluation"]);
const OPEN_MISSION = new Set(["DRAFT", "PLANNING", "AWAITING_APPROVAL", "APPROVED", "RUNNING", "REVIEW", "BLOCKED", "PAUSED"]);
const VERB_ORDER: Record<TodayVerb, number> = { Fix: 0, Decide: 1, Approve: 2, Review: 3, Unblock: 4, Plan: 5, Link: 6 };

const rows = <T>(s: Source<T>): readonly T[] => (s.ok ? s.rows : []);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const days = (from: string | null, now: Date) => (from ? Math.max(0, Math.floor((now.getTime() - Date.parse(from)) / DAY)) : null);
const waited = (from: string | null, now: Date) => {
  const d = days(from, now);
  return d === null ? "" : d === 0 ? "since today" : `for ${plural(d, "day")}`;
};

function byUrgency(a: TodayLine, b: TodayLine): number {
  if (a.urgent !== b.urgent) return a.urgent ? -1 : 1;
  if (VERB_ORDER[a.verb] !== VERB_ORDER[b.verb]) return VERB_ORDER[a.verb] - VERB_ORDER[b.verb];
  return (a.since ?? "").localeCompare(b.since ?? "");
}

/**
 * Everything that waits for Khaneil, from every source that owns an approval, plus the problems
 * only Khaneil can fix. One thing is one line: an atlas.approvals row that belongs to a decision or
 * a mission plan is shown once, on its owner (which approves it the owner's way), and a mission's
 * "steps to approve" line gives way to the step approvals themselves when every one of them is
 * listed. An agent with a failed run and an open alert is one Fix line.
 */
export function needsYou(i: TodayInputs): TodayLine[] {
  const out: TodayLine[] = [];
  const listed = new Set(rows(i.approvals).map((a) => a.id));
  const owned = new Set<string>();
  for (const d of rows(i.decisions)) {
    if (d.state !== "awaiting_approval") continue;
    if (d.approvalId) owned.add(d.approvalId);
    out.push({ id: `decision:${d.id}`, verb: "Decide", urgent: false, title: `${d.code} · ${d.title}`, detail: `Decision · waiting ${waited(d.updatedAt ?? d.createdAt, i.now)}${d.goalId ? "" : " · no goal linked"}`, source: "Decisions", open: { to: "decisions" }, since: d.updatedAt ?? d.createdAt });
  }
  for (const m of rows(i.missions)) {
    const since = m.updatedAt;
    if (m.state === "AWAITING_APPROVAL") {
      if (m.approvalId) owned.add(m.approvalId);
      out.push({ id: `mission:${m.id}`, verb: "Approve", urgent: false, title: `${m.code} · ${m.title}`, detail: `Mission plan · waiting ${waited(since, i.now)}`, source: "Missions", open: { to: "missions" }, since });
    } else if (m.state === "REVIEW") out.push({ id: `mission:${m.id}`, verb: "Review", urgent: false, title: `${m.code} · ${m.title}`, detail: `Mission · in review ${waited(since, i.now)}${m.goalId ? "" : " · no goal linked"}`, source: "Missions", open: { to: "missions" }, since });
    else if (m.state === "RUNNING" && m.progress.awaitingApproval > 0) {
      const steps = (m.tasks ?? []).filter((t) => t.state === "awaiting_approval" && t.approvalId).map((t) => t.approvalId as string);
      const allListed = steps.length >= m.progress.awaitingApproval && steps.every((id) => listed.has(id));
      if (!allListed) out.push({ id: `mission:${m.id}`, verb: "Approve", urgent: false, title: `${m.code} · ${plural(m.progress.awaitingApproval, "step")} to approve`, detail: `Mission · ${m.title}`, source: "Missions", open: { to: "missions" }, since });
    }
  }
  for (const a of rows(i.approvals)) {
    if (owned.has(a.id)) continue;
    const soon = a.expires_at != null && Date.parse(a.expires_at) - i.now.getTime() < DAY;
    out.push({ id: `approval:${a.id}`, verb: "Approve", urgent: soon, title: a.proposed_action, detail: `Approval · asked by ${a.requested_by}${a.goal_code ? ` · ${a.goal_code}` : ""}${soon ? " · expires within a day" : ""}`, source: "Compass approvals", open: { to: "compass" }, since: a.created_at });
  }
  for (const p of i.reruns) out.push({ id: `rerun:${p.id}`, verb: "Approve", urgent: false, title: p.title, detail: `Re-run proposal · ${p.repo}`, source: "Awaiting your approval", open: { to: "approvals" }, since: p.at });
  const fixed = new Set<string>();
  // A failed CI run shows once: on the agent that runs it, not again as its repository's CI line.
  const failedRuns = new Set(i.attention.flatMap((a) => (a.severity === "high" && a.repository ? [a.repository] : [])));
  for (const a of i.attention) {
    if (a.severity !== "high") continue;
    if (a.id.endsWith(":ci") && a.target?.kind === "repo" && failedRuns.has(a.target.id)) continue;
    if (a.target?.kind === "agent") fixed.add(a.target.id);
    out.push({ id: `attention:${a.id}`, verb: "Fix", urgent: true, title: a.title, detail: a.detail, source: "Mission focus", open: a.target ? { to: a.target.kind, id: a.target.id } : { to: "settings" }, since: null });
  }
  for (const w of i.alerts ?? []) {
    if (fixed.has(w.agent.id)) continue;
    fixed.add(w.agent.id);
    out.push({ id: `alert:${w.agent.id}`, verb: "Fix", urgent: true, title: w.agent.name, detail: `${w.state === "failing" ? "Failed" : "Silent"} · ${w.detail}`, source: "Agent alerts", open: { to: "agent", id: w.agent.id }, since: w.since });
  }
  return out.sort(byUrgency);
}

/** Missions that are stuck, failed or past their deadline. */
export function blockedWork(i: TodayInputs): TodayLine[] {
  const out: TodayLine[] = [];
  for (const m of rows(i.missions)) {
    const late = m.deadline != null && OPEN_MISSION.has(m.state) && Date.parse(m.deadline) < i.now.getTime();
    if (m.state === "BLOCKED" || m.state === "FAILED" || m.state === "PAUSED" || m.progress.blocked > 0 || late) {
      const why = m.state === "BLOCKED" || m.state === "FAILED" || m.state === "PAUSED" ? MISSION_STATE_LABEL[m.state] : m.progress.blocked > 0 ? `${plural(m.progress.blocked, "task")} blocked` : `Past its deadline, ${formatDay(m.deadline ?? i.now, { month: "short", day: "numeric" })}`;
      out.push({ id: `blocked:${m.id}`, verb: "Unblock", urgent: m.state === "FAILED", title: `${m.code} · ${m.title}`, detail: `${why}${m.stateReason ? ` · ${m.stateReason}` : ""}`, source: "Missions", open: { to: "missions" }, since: m.updatedAt });
    }
  }
  return out.sort(byUrgency);
}

/** Active Compass goals with the missions and decisions that work toward them. */
export function goalsWithWork(i: TodayInputs): TodayGoal[] | null {
  if (!i.goals.ok) return null;
  const latest = new Map<string, StoredMeasurementRow>();
  for (const m of rows(i.measurements)) {
    const had = latest.get(m.goal_code);
    if (!had || m.measured_at > had.measured_at) latest.set(m.goal_code, m);
  }
  return i.goals.rows
    .filter((g) => g.status === "active" && !g.archived_at)
    .map((g) => {
      const work: TodayGoal["work"] = [
        ...rows(i.missions).filter((m) => m.goalId === g.id && OPEN_MISSION.has(m.state)).map((m) => ({ code: m.code, title: m.title, state: MISSION_STATE_LABEL[m.state], kind: "mission" as const })),
        ...rows(i.decisions).filter((d) => d.goalId === g.id && OPEN_DECISION.has(d.state)).map((d) => ({ code: d.code, title: d.title, state: d.stateLabel, kind: "decision" as const })),
      ];
      const m = latest.get(g.code);
      return { id: g.id, code: g.code, title: g.title, work, latest: m ? { value: `${m.value} ${m.unit}`.trim(), at: m.measured_at, verified: m.owner_verified_at != null, source: m.source } : null };
    })
    .sort((a, b) => b.work.length - a.work.length || a.code.localeCompare(b.code));
}

/**
 * Open missions and decisions that point at no goal, so their results can't count anywhere. A mission
 * filed with a "No goal, because ..." reason (a standing program, a one-off Run) is standalone on
 * purpose and isn't asked to be linked (UX-003A); only the unlinked ones are.
 */
export function withoutGoal(i: TodayInputs): TodayLine[] {
  return [
    ...rows(i.missions).filter((m) => OPEN_MISSION.has(m.state) && missionLink(m) === "unlinked").map((m): TodayLine => ({ id: `nogoal:${m.id}`, verb: "Link", urgent: false, title: `${m.code} · ${m.title}`, detail: `Mission · ${MISSION_STATE_LABEL[m.state]} · no goal`, source: "Missions", open: { to: "missions" }, since: m.updatedAt })),
    ...rows(i.decisions).filter((d) => OPEN_DECISION.has(d.state) && !d.goalId).map((d): TodayLine => ({ id: `nogoal:${d.id}`, verb: "Link", urgent: false, title: `${d.code} · ${d.title}`, detail: `Decision · ${d.stateLabel} · no goal`, source: "Decisions", open: { to: "decisions" }, since: d.updatedAt ?? d.createdAt })),
  ];
}

export function buildToday(i: TodayInputs): Today {
  const missing = [i.goals, i.missions, i.decisions, i.approvals].flatMap((s, n) => (s.ok ? [] : [`${["Goals", "Missions", "Decisions", "Approvals"][n]}: ${s.why}`]));
  const needs = needsYou(i);
  const blocked = blockedWork(i);
  const goals = goalsWithWork(i);
  const noGoal = withoutGoal(i);
  const week = i.now.getTime() - 7 * DAY;
  const results = i.measurements.ok || i.missions.ok
    ? {
        measured: rows(i.measurements).filter((m) => Date.parse(m.measured_at) >= week).length,
        verified: rows(i.measurements).filter((m) => Date.parse(m.measured_at) >= week && m.owner_verified_at != null).length,
        missionsDone: rows(i.missions).filter((m) => m.state === "COMPLETED" && m.completedAt != null && Date.parse(m.completedAt) >= week).length,
        exceptions: i.attention.filter((a) => a.severity !== "low").length,
      }
    : null;

  const urgent = needs.filter((n) => n.urgent).length;
  const withWork = goals?.filter((g) => g.work.length) ?? [];
  const firstIdle = goals?.find((g) => !g.work.length);
  const next: TodayLine | null =
    needs[0] ??
    blocked[0] ??
    (firstIdle ? { id: `plan:${firstIdle.id}`, verb: "Plan", urgent: false, title: `Plan the first mission for ${firstIdle.code} · ${firstIdle.title}`, detail: "This active goal has no mission or decision yet", source: "Compass", open: { to: "compass" }, since: null } : null) ??
    noGoal[0] ??
    null;

  return {
    answers: {
      // A source that couldn't be read shows a dash here; the page's banner says once which and why (Dec 21).
      matters: goals === null ? "—" : goals.length === 0 ? "No active goal yet" : withWork.length ? withWork.slice(0, 2).map((g) => g.title).join(" and ") : `${plural(goals.length, "active goal")}, none with work yet`,
      mattersNote: goals === null ? "Goals not reached" : `${plural(goals.length, "active goal")} · ${plural(withWork.length, "with work", "with work")} · from Compass`,
      needs: needs.length ? `${plural(needs.length, "thing")}${urgent ? `, ${urgent} urgent` : ""}` : missing.length ? "—" : "Nothing waits for you",
      needsNote: needs.length ? `${countBy(needs)}${missing.length ? " · other sources not reached" : ""}` : missing.length ? "Not every source was reached" : "Every source checked",
      happened: results === null ? "—" : results.measured ? `${plural(results.measured, "result")} measured this week` : "No result measured this week",
      happenedNote: results === null ? "Results not reached" : `${results.verified} verified · ${plural(results.missionsDone, "mission")} completed · last 7 days`,
    },
    needs,
    goals,
    noGoal,
    blocked,
    results,
    next,
    missing,
  };
}

function countBy(lines: readonly TodayLine[]): string {
  const n = new Map<string, number>();
  for (const l of lines) n.set(l.source, (n.get(l.source) ?? 0) + 1);
  return [...n].map(([s, c]) => `${c} from ${s}`).join(" · ");
}
