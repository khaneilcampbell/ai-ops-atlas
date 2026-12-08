import type { DashboardInput } from "./dashboard";
import { isVerified } from "./goals";
import type { StrategyPage } from "./commands";

// The standard Overview layout (Khaneil, 2026-12-05: "standard design … easy to understand and
// explain"), the same pattern as the Mission Control objective card he picked ("A · Journey"):
// three plain answers on top, then numbered next steps, details below. Worked out from records only.

export interface Answer {
  question: string;
  answer: string;
  detail: string;
}
export interface Step {
  n: number;
  title: string;
  status: string;
  done: boolean;
  page: StrategyPage;
}
export interface OverviewSummary {
  stands: Answer;
  moving: Answer;
  next: Answer & { page: StrategyPage | null };
  steps: Step[];
}

const OPEN = ["queued", "running", "blocked", "awaiting_approval"];
const DAY = 86_400_000;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The three answers and the next steps. `waiting` is the length of the decision queue. */
export function overviewSummary(input: DashboardInput, waiting: number): OverviewSummary {
  const annual = input.seeds.filter((s) => s.level === "annual" && s.status !== "dropped");
  const confirmed = annual.filter((s) => s.ownerConfirmedAt);
  const achieved = confirmed.filter((s) => s.status === "achieved").length;
  const recent = (code: string) => input.measurements.some((m) => m.goalCode === code && isVerified(m) && Date.parse(m.measuredAt) >= input.now.getTime() - 31 * DAY);
  const measurable = confirmed.filter((s) => s.metricUnit && s.status === "active");
  const unmeasured = measurable.filter((s) => !recent(s.code)).length;
  const withNumbers = measurable.length - unmeasured;
  const open = input.tasks.filter((t) => OPEN.includes(t.status));
  const done30 = input.tasks.filter((t) => t.status === "completed" && Date.parse(t.updatedAt) >= input.now.getTime() - 30 * DAY).length;
  const unaligned = open.filter((t) => !t.objective?.trim()).length;

  const steps: Step[] = [
    { n: 1, title: "Confirm your objectives", status: confirmed.length === annual.length ? `All ${annual.length} confirmed` : `${confirmed.length} of ${annual.length} confirmed`, done: annual.length > 0 && confirmed.length === annual.length, page: "Objectives" },
    { n: 2, title: "Decide what's waiting for you", status: waiting ? `${plural(waiting, "item")} waiting` : "Nothing waiting", done: waiting === 0, page: "Decisions" },
    {
      n: 3,
      title: "Record this month's verified numbers",
      status: !confirmed.length ? "After step 1" : !measurable.length ? "No measured objectives yet" : unmeasured ? `${unmeasured} of ${measurable.length} need a number this month` : "All up to date",
      done: measurable.length > 0 && unmeasured === 0,
      page: "Objectives",
    },
    { n: 4, title: "Read the weekly review", status: "Ready every Monday", done: false, page: "Reports" },
  ];
  // Atlas Intelligence 2.0 Phase 9: objectives saved from Mission Control wait here for confirmation.
  const saved = (input.objectives ?? []).filter((o) => o.status === "proposed").length;
  if (saved) {
    steps.splice(1, 0, { n: 2, title: "Confirm objectives saved from Mission Control", status: `${plural(saved, "objective")} waiting`, done: false, page: "Objectives" });
    steps.forEach((s, i) => (s.n = i + 1));
  }
  const first = steps.find((s) => !s.done && s.page !== "Reports") ?? null;
  return {
    stands: {
      question: "Where you stand",
      answer: `${confirmed.length} of ${annual.length} objectives confirmed`,
      detail: confirmed.length ? `${achieved} achieved · ${withNumbers} with a verified number this month` : "All are still drafts, so nothing is measured yet",
    },
    moving: {
      question: "What's moving",
      answer: `${plural(done30, "agent task")} done in 30 days`,
      detail: `${open.length} open${open.length ? ` · ${unaligned} not linked to an objective` : ""}`,
    },
    next: first
      ? { question: "What you need to do", answer: first.title, detail: first.status, page: first.page }
      : { question: "What you need to do", answer: "Nothing right now", detail: "Everything is confirmed, decided and measured", page: null },
    steps,
  };
}
