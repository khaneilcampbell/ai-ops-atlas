// The Related strip (cohesion P0 step 4, mockup D, Khaneil 2026-12-14): one row of chips on a mission
// or a decision naming the records it connects to. Each chip opens that record. Counts come only from
// what Atlas read; a source it couldn't read says so instead of showing 0.
import type { DecisionView } from "../decisions/types";
import type { DeliverableView, MissionView } from "../missions/types";
import type { StoredGoalRow } from "../strategy/stored";
import { goalLabel, noGoalFrom } from "../strategy/goalLink";

export type RelatedTarget = "compass" | "missions" | "decisions" | "agents" | null;

export interface RelatedChip {
  key: string;
  label: string;
  /** Where the chip opens; null for a chip that only states a fact. */
  target: RelatedTarget;
  /** A chip that needs Khaneil (no goal yet). */
  warn?: boolean;
  /** The reason behind a "No goal" chip, for its tooltip. */
  title?: string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function goalChip(goals: readonly StoredGoalRow[] | null, goalId: string | null | undefined, goalCode: string | null | undefined, lines: readonly string[]): RelatedChip {
  if (goalId) {
    const label = goals ? goalLabel(goals, goalId) : null;
    return { key: "goal", label: `Goal: ${label ?? goalCode ?? "linked"}`, target: "compass" };
  }
  const why = noGoalFrom(lines);
  return { key: "goal", label: why ? "Goal: none, with a reason" : "Goal: link a goal", target: "compass", warn: true, title: why ?? undefined };
}

export function missionRelated(
  m: MissionView,
  ctx: { goals: readonly StoredGoalRow[] | null; decisions: readonly DecisionView[] | null; deliverables: readonly DeliverableView[] | null },
): RelatedChip[] {
  const agents = new Set(m.tasks.map((t) => t.agentId).filter(Boolean));
  const chips: RelatedChip[] = [
    goalChip(ctx.goals, m.goalId, m.goalCode, m.constraints),
    { key: "agents", label: `Agents · ${agents.size}`, target: "agents" },
    { key: "tasks", label: `Tasks · ${m.progress.done} of ${m.progress.total} done`, target: null },
  ];
  if (ctx.deliverables) {
    const verified = ctx.deliverables.filter((d) => d.verified).length;
    const evidence = ctx.deliverables.reduce((n, d) => n + d.evidence.length, 0);
    chips.push({ key: "deliverables", label: `Deliverables · ${ctx.deliverables.length}${ctx.deliverables.length ? `, ${verified} verified` : ""}`, target: null });
    chips.push({ key: "evidence", label: `Evidence · ${plural(evidence, "link")}`, target: null });
  } else chips.push({ key: "deliverables", label: "Deliverables · not read yet", target: null });
  chips.push(
    ctx.decisions
      ? { key: "decisions", label: `Decisions · ${ctx.decisions.filter((d) => d.missionId === m.id).length}`, target: "decisions" }
      : { key: "decisions", label: "Decisions · can't be read here", target: null },
  );
  return chips;
}

export function decisionRelated(
  d: DecisionView,
  ctx: { goals: readonly StoredGoalRow[] | null; missions: readonly MissionView[] | null; actions: readonly { state: string }[] | null },
): RelatedChip[] {
  const mission = d.missionId ? ctx.missions?.find((m) => m.id === d.missionId) : undefined;
  const chips: RelatedChip[] = [
    goalChip(ctx.goals, d.goalId, null, d.assumptions),
    d.missionId
      ? { key: "mission", label: `Mission: ${mission?.code ?? "linked"}`, target: "missions" }
      : { key: "mission", label: "Mission: none", target: null },
    { key: "agents", label: `Agents · ${1 + d.reviewers.length}`, target: "agents" },
  ];
  if (ctx.actions) {
    const verified = ctx.actions.filter((a) => a.state === "verified").length;
    chips.push({ key: "actions", label: `Actions · ${ctx.actions.length}${ctx.actions.length ? `, ${verified} verified` : ""}`, target: null });
  } else chips.push({ key: "actions", label: "Actions · not read yet", target: null });
  chips.push({ key: "evidence", label: `Evidence · ${plural(d.evidence.length, "link")}`, target: null });
  return chips;
}
