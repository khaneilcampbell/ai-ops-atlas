import type { MissionView } from "../missions/types";
import { factoryView, type ProductBrief } from "./discoveryFactory";
import { FINANCE_MEASURES, freshnessLine, type FinanceView } from "./objectiveFinance";
import type { ObjectiveCard } from "./objectivePortfolio";
import type { StrategicObjective } from "./objectives";
import type { ProductOpportunity } from "./types";

// Phase 7 of the Benjaire program: the weekly executive business review (BJR-008). Built only from
// what the Strategic objectives tab already reads: objective cards, verified finance, product
// records with their factory stage, and missions linked to objectives. No model writes it and no
// figure is estimated: a missing figure says so. Missions are judged by what they changed in the
// objectives they serve, not by how much activity they produced.

export interface ReviewSection {
  heading: string;
  lines: string[];
}

export interface WeeklyReview {
  title: string;
  weekEnding: string;
  sections: ReviewSection[];
  /** The proposed objective to activate next: highest priority whose dependencies are active. */
  recommendedObjective: StrategicObjective | null;
}

export interface ReviewInput {
  /** YYYY-MM-DD, the last day of the week reviewed (New York). */
  weekEnding: string;
  cards: readonly ObjectiveCard[];
  /** Verified finance over the week reviewed. */
  week: FinanceView;
  /** Verified finance since records began, for the totals. */
  allTime: FinanceView;
  /** Real product records. */
  products: readonly ProductOpportunity[];
  briefFor: (p: ProductOpportunity) => ProductBrief | null;
  /** Missions the engine reported, or null when they couldn't be read. */
  missions: readonly MissionView[] | null;
}

const RANK = { critical: 0, high: 1, medium: 2, low: 3 } as const;
const isLive = (o: StrategicObjective) => o.status === "active" || o.status === "achieved";

/** The next objective worth activating: proposed, its dependencies live, highest priority first. */
export function recommendNext(objectives: readonly StrategicObjective[]): StrategicObjective | null {
  const live = new Set(objectives.filter(isLive).map((o) => o.id));
  const ready = objectives.filter((o) => o.status === "proposed" && o.dependsOn.every((d) => live.has(d)));
  return [...ready].sort((a, b) => RANK[a.priority] - RANK[b.priority] || a.id.localeCompare(b.id))[0] ?? null;
}

/** Active objectives whose target date has passed without meeting the target. */
export function missedObjectives(cards: readonly ObjectiveCard[], weekEnding: string): ObjectiveCard[] {
  return cards.filter((c) => c.objective.status === "active" && !!c.objective.targetDate && c.objective.targetDate < weekEnding && (c.progress ?? 0) < 1);
}

const measure = (f: FinanceView, k: (typeof FINANCE_MEASURES)[number]) => {
  const m = f.measures[k];
  return m.kind === "known" ? m.text : "Unknown";
};

export function weeklyReview(input: ReviewInput): WeeklyReview {
  const { cards, week, allTime, products, missions, weekEnding } = input;
  const objectives = cards.map((c) => c.objective);
  const active = cards.filter((c) => c.objective.status === "active");
  const proposed = cards.filter((c) => c.objective.status === "proposed");
  const missed = missedObjectives(cards, weekEnding);
  const noEvidence = active.filter((c) => c.observed.kind === "unknown");
  const recommended = recommendNext(objectives);
  const linked = (missions ?? []).filter((m) => m.goalId && objectives.some((o) => o.executiveGoalId === m.goalId));
  const goalOf = (m: MissionView) => objectives.find((o) => o.executiveGoalId === m.goalId);

  const revenue: string[] = [
    `This week: gross ${measure(week, "Gross sales")}, net ${measure(week, "Net sales")}, refunds ${measure(week, "Refunds")}, fees ${measure(week, "Transaction fees")}.`,
    `Since records began: gross ${measure(allTime, "Gross sales")}, net ${measure(allTime, "Net sales")}.`,
    freshnessLine(allTime.freshness),
  ];
  if (week.unverifiedSales) revenue.push(`${week.unverifiedSales} sale${week.unverifiedSales === 1 ? "" : "s"} this week not yet verified with Stripe, so not counted.`);

  const progress = active.length
    ? active.map((c) => `${c.objective.id} ${c.objective.title}: ${c.observedText ?? "Unknown"} of ${c.target}${c.progress !== null ? ` (${Math.round(c.progress * 100)}%)` : ""}, due ${c.deadline}.`)
    : ["No objective is active. Every objective is still a proposal."];
  if (proposed.length) progress.push(`${proposed.length} proposed: ${proposed.map((c) => c.objective.id).join(", ")}.`);
  for (const c of missed) progress.push(`Missed: ${c.objective.id} passed its target date (${c.deadline}) short of its target.`);

  const byStage = new Map<string, number>();
  for (const p of products) {
    const stage = factoryView(p, input.briefFor(p)).current?.label ?? "Not started";
    byStage.set(stage, (byStage.get(stage) ?? 0) + 1);
  }
  const opportunities = products.length
    ? [`${products.length} real product record${products.length === 1 ? "" : "s"}: ${[...byStage].map(([s, n]) => `${n} at ${s}`).join(", ")}.`]
    : ["No real product records yet. Add opportunities from Product Lab briefs on the Products tab."];

  const risks: string[] = [];
  if (allTime.freshness.state !== "fresh") risks.push(freshnessLine(allTime.freshness));
  for (const c of noEvidence) risks.push(`${c.objective.id} is active but has no verified measurement yet.`);
  if (missions === null) risks.push("Missions couldn't be read, so mission results are missing from this review.");
  for (const m of linked.filter((x) => x.state === "FAILED" || x.state === "BLOCKED")) risks.push(`Mission ${m.code} (${goalOf(m)?.id}) is ${m.state.toLowerCase()}${m.stateReason ? `: ${m.stateReason}` : ""}.`);
  if (!risks.length) risks.push("None found in the records.");

  const agents: string[] =
    missions === null
      ? ["Mission results couldn't be read."]
      : linked.length
        ? active.map((c) => {
            const mine = linked.filter((m) => m.goalId === c.objective.executiveGoalId);
            const done = mine.filter((m) => m.state === "COMPLETED").length;
            const outcome = c.observedText ? `objective now at ${c.observedText}` : "no verified change in the objective yet";
            return `${c.objective.id}: ${mine.length} mission${mine.length === 1 ? "" : "s"}, ${done} completed; ${outcome}.`;
          })
        : ["No mission worked towards an objective yet."];

  const costs = [`Invoiced AI and hosting costs this week: ${measure(week, "AI infrastructure costs")}. Since records began: ${measure(allTime, "AI infrastructure costs")}.`];

  const blockers: string[] = [];
  for (const c of cards.filter((x) => x.waitingOn.length && x.objective.status !== "dropped")) blockers.push(`${c.objective.id} waits on ${c.waitingOn.join(", ")}.`);
  if (!blockers.length) blockers.push("None found in the records.");

  const decisions: string[] = [];
  if (recommended) decisions.push(`Activate ${recommended.id} ${recommended.title} (${recommended.priority} priority, nothing it depends on is waiting).`);
  for (const p of products.filter((x) => x.stage === "approve")) decisions.push(`Review ${p.title} for development (Products tab).`);
  for (const m of linked.filter((x) => x.state === "AWAITING_APPROVAL")) decisions.push(`Approve or reject mission ${m.code} for ${goalOf(m)?.id} (Task Center).`);
  for (const c of missed) decisions.push(`Decide whether to extend, change or drop ${c.objective.id}.`);
  if (!decisions.length) decisions.push("Nothing waiting on you.");

  const next = active.length ? active.map((c) => `${c.objective.id}: ${c.nextAction}`) : recommended ? [`Activate ${recommended.id} with a target date and budget.`] : ["Review the proposed objectives."];

  return {
    title: `Benjaire weekly business review, week ending ${weekEnding}`,
    weekEnding,
    recommendedObjective: recommended,
    sections: [
      { heading: "Revenue performance", lines: revenue },
      { heading: "Objective progress", lines: progress },
      { heading: "Product opportunities", lines: opportunities },
      { heading: "Operational risks and missing evidence", lines: risks },
      { heading: "Agent and mission performance", lines: agents },
      { heading: "Infrastructure costs", lines: costs },
      { heading: "Commercial blockers", lines: blockers },
      { heading: "Your decisions, in priority order", lines: decisions },
      { heading: "Recommended next actions", lines: next },
    ],
  };
}

/** The review as Markdown, for download or for the Library. */
export function reviewMarkdown(r: WeeklyReview): string {
  const body = r.sections.map((s) => `## ${s.heading}\n\n${s.lines.map((l) => `- ${l}`).join("\n")}`).join("\n\n");
  return `# ${r.title}\n\nBuilt by Atlas from verified records only. Unknown means not measured, never zero.\n\n${body}\n`;
}
