import { workKind } from "../missions/departments";
import type { MissionPlan } from "../missions/types";
import type { ObjectiveRecord } from "./goalEngine";

// The objective as Khaneil reads it (design "A · Journey", picked 2026-12-05): three plain answers
// (where it stands, what it costs, what he needs to do), the plan as numbered steps with who does
// each and what it costs, what "done" means, and the open questions. Pure: it only rewords the
// objective record and the plan, so every line traces back to them.

export interface JourneyStep {
  n: number;
  title: string;
  /** The tasks inside a step, when it holds several that run at once. */
  parts: string[];
  people: string[];
  note: string;
  tone: "good" | "muted" | "warn";
}

export interface Journey {
  standing: { title: string; sub: string };
  cost: { title: string; sub: string };
  todo: { title: string; sub: string; urgent: boolean };
  steps: JourneyStep[];
  doneMeans: string[];
  moreChecks: number;
  questions: string[];
  blockers: string[];
}

const money = (n: number) => `$${n.toFixed(2)}`;

export function journeyOf(o: ObjectiveRecord, plan: MissionPlan): Journey {
  const ms = o.executionPlan.milestones;
  const tasks = new Map(plan.tasks.map((t) => [t.key, t]));
  const personOf = new Map<string, string>();
  for (const m of o.team) personOf.set(m.agentId, m.person);
  const missingOf = new Map(o.team.map((m) => [m.agentId, m.missingTools.length]));

  const steps: JourneyStep[] = ms.map((m, i) => {
    const ts = m.taskKeys.map((k) => tasks.get(k)!).filter(Boolean);
    const local = ts.every((t) => t.kind === "approval_gate" || workKind(t.work)?.local);
    const title =
      ts.some((t) => t.kind === "approval_gate") ? "Your decision"
      : ts.every((t) => t.kind === "report") ? "Report to you"
      : ts.every((t) => t.work === "mission.plan") ? "Plan the work"
      : ts.every((t) => t.kind === "review") ? "Independent review"
      : ts.length > 1 ? `${ts.length} steps at once`
      : ts[0]?.title ?? m.title;
    const people = [...new Set(ts.map((t) => personOf.get(t.agentId) ?? t.agentId))];
    const cost = Math.round(ts.reduce((s, t) => s + t.maxCostUsd, 0) * 100) / 100;
    const missing = Math.max(0, ...ts.map((t) => missingOf.get(t.agentId) ?? 0));
    const note = local ? "Free · runs in Atlas" : missing ? `Needs ${missing} permission${missing === 1 ? "" : "s"} to run live` : cost ? `Up to ${money(cost)} live` : "No model cost";
    return { n: i + 1, title, parts: ts.length > 1 ? ts.map((t) => t.title) : [], people, note, tone: local ? "good" : missing ? "warn" : "muted" };
  });

  const questions = o.missingInfo.filter((q) => !q.blocking).map((q) => q.question);
  const blockers = o.approval.blockers;
  const standing =
    o.state === "awaiting_approval" ? "Planned, not started"
    : o.state === "blocked" ? "Blocked"
    : o.state === "awaiting_clarification" ? "Needs an answer"
    : o.state === "completed" ? "Completed"
    : "In progress";
  const todo = blockers.length
    ? { title: blockers.length === 1 ? "Clear 1 blocker" : `Clear ${blockers.length} blockers`, sub: "Atlas can't send this plan until then", urgent: true }
    : o.approval.ready
      ? { title: "Send and approve the plan", sub: questions.length ? `and answer ${questions.length} quick question${questions.length === 1 ? "" : "s"}` : "nothing else", urgent: true }
      : { title: "Nothing right now", sub: "Atlas tells you when it needs you", urgent: false };

  return {
    standing: { title: standing, sub: `0 of ${ms.length} steps done` },
    cost: { title: "$0 now", sub: `Up to ${money(o.budget.estimatedUsd)} if run live, ${money(o.budget.limitUsd)} cap` },
    todo,
    steps,
    // Concrete checks first; the restated objective adds nothing at a glance.
    doneMeans: [...o.successCriteria.filter((c) => !c.startsWith("The objective is met")), ...o.successCriteria.filter((c) => c.startsWith("The objective is met"))].slice(0, 3),
    moreChecks: Math.max(0, o.successCriteria.length - 3),
    questions,
    blockers,
  };
}
