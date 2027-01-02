// Executive Mission Control V2 (ATLAS-UX-008, design A picked by Khaneil 2027-01-02): the numbers and
// objective cards that Overview, Missions and Results read, so the three views (and Needs you) can never
// disagree. Pure: it reads the missions list, finished missions' receipts, the Compass objectives and
// their measurements, and stores nothing. Words follow docs/ux/goals-missions-tasks.md section 3.
//
// The rule this file exists for: work done is not a goal reached. An objective's outcome progress comes
// only from goalProgress (verified measurements or confirmed milestones). A mission's steps are shown as
// work progress, apart, and never fill the outcome bar.
import { formatDay } from "../lib/timezone";
import type { MissionView } from "../missions/types";
import { goalProgress } from "../strategy/goals";
import { missionLine, type MissionLine, type ReceiptRead, type TruthWord } from "../strategy/goalCard";
import { missionsForGoal } from "../strategy/goalLink";
import type { GoalMeasurement, Progress, StrategyGoal, StrategyPriority } from "../strategy/types";

/** The five board columns of the Missions view, plus cancelled (kept under More). */
export const BOARD_COLUMNS = ["blocked", "running", "awaiting", "planned", "completed", "cancelled"] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number];

export const BOARD_COLUMN_LABEL: Record<BoardColumn, string> = {
  blocked: "Blocked",
  running: "Running",
  awaiting: "Awaiting approval",
  planned: "Planned",
  completed: "Completed",
  cancelled: "Cancelled",
};

const COLUMN_OF: Record<TruthWord, BoardColumn> = {
  Proposed: "planned",
  Ready: "planned",
  "Awaiting approval": "awaiting",
  Running: "running",
  Blocked: "blocked",
  Failed: "blocked",
  Completed: "completed",
  "Dry run finished": "completed",
  "Verified successful": "completed",
  Cancelled: "cancelled",
  Unknown: "planned",
};

/** The one status a mission shows on every view: its truth word and the board column it sits in. */
export interface MissionStatus {
  line: MissionLine;
  column: BoardColumn;
}

/** Receipts are only asked for completed missions; a missing one reads as still loading. */
const receiptFor = (m: Pick<MissionView, "id" | "state">, receipts: Readonly<Record<string, ReceiptRead>>): ReceiptRead | undefined =>
  receipts[m.id] ?? (m.state === "COMPLETED" ? { state: "loading" } : undefined);

export function missionStatus(m: MissionView, receipts: Readonly<Record<string, ReceiptRead>> = {}): MissionStatus {
  const line = missionLine(m, receiptFor(m, receipts));
  return { line, column: COLUMN_OF[line.word] };
}

/** A number that may not have been read. `null` is shown as "–", never as 0. */
export type Count = number | null;

export interface BoardCounts {
  all: Count;
  byColumn: Record<BoardColumn, Count>;
}

/** Counts for the Missions chips. `missions` null = the list wasn't read. */
export function boardCounts(missions: readonly MissionView[] | null, receipts: Readonly<Record<string, ReceiptRead>> = {}): BoardCounts {
  const byColumn = Object.fromEntries(BOARD_COLUMNS.map((c) => [c, missions ? 0 : null])) as Record<BoardColumn, Count>;
  if (!missions) return { all: null, byColumn };
  for (const m of missions) {
    const col = missionStatus(m, receipts).column;
    byColumn[col] = (byColumn[col] ?? 0) + 1;
  }
  return { all: missions.length, byColumn };
}

/** The missions of one board column, most recently changed first. */
export function boardColumn(missions: readonly MissionView[], column: BoardColumn, receipts: Readonly<Record<string, ReceiptRead>> = {}): MissionView[] {
  return missions.filter((m) => missionStatus(m, receipts).column === column).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export interface OverviewTiles {
  running: Count;
  blocked: Count;
  /** Missions waiting on Khaneil: plan approval, a step's approval, or a result to review. */
  decision: Count;
  /** Live missions whose receipt says successful. */
  verified: Count;
  /** Completed missions (accepted by Khaneil), live or dry run: the "of N" under verified. */
  accepted: Count;
  /** The first blocked mission, for the tile's one line. */
  firstBlocked: MissionView | null;
}

/** The four Overview tiles. Built from the same board counts the Missions chips use. */
export function overviewTiles(missions: readonly MissionView[] | null, receipts: Readonly<Record<string, ReceiptRead>> = {}): OverviewTiles {
  const c = boardCounts(missions, receipts);
  if (!missions) return { running: null, blocked: null, decision: null, verified: null, accepted: null, firstBlocked: null };
  const words = missions.map((m) => missionStatus(m, receipts).line.word);
  return {
    running: c.byColumn.running,
    blocked: c.byColumn.blocked,
    decision: c.byColumn.awaiting,
    verified: words.filter((w) => w === "Verified successful").length,
    accepted: c.byColumn.completed,
    firstBlocked: boardColumn(missions, "blocked", receipts)[0] ?? null,
  };
}

// ---- Objective cards ---------------------------------------------------------------------------

const PRIORITY_RANK: Record<StrategyPriority, number> = { critical: 0, high: 1, medium: 2, low: 3 };

export type NextAction =
  | { kind: "investigate"; missionId: string; label: string }
  | { kind: "decide"; missionId: string; label: string }
  | { kind: "follow"; missionId: string; label: string }
  | { kind: "check"; missionId: string; label: string }
  | { kind: "plan"; goalCode: string; label: string };

export interface ObjectiveCard {
  code: string;
  /** The atlas.goals id the missions link to. */
  goalId: string;
  priority: StrategyPriority;
  /** Personal goals keep their wording off shared screens; the card shows the code and area only. */
  personal: boolean;
  /** Outcome progress from evidence only (goalProgress). Never filled by mission steps. */
  outcome: Progress;
  /** The mission the card follows: the open one if any, else the latest. Null when the goal has none. */
  mission: MissionStatus | null;
  /** That mission's steps, as work progress (separate from the outcome). */
  work: { done: number; total: number } | null;
  /** Why the followed mission is stuck, in the engine's words; null when it isn't. */
  blocker: string | null;
  next: NextAction;
  /** How many missions the goal has, open or not. */
  missionCount: number;
}

const OPEN_COLUMNS: ReadonlySet<BoardColumn> = new Set(["blocked", "awaiting", "running", "planned"]);

/** The engine's reason a mission is stuck: the mission's own reason, else its first stuck step's. */
export function blockerOf(m: MissionView): string | null {
  if (m.stateReason) return m.stateReason;
  for (const t of m.tasks ?? []) if (t.state === "blocked" || t.state === "failed") return t.blockedReason ?? t.error ?? `${t.title} ${t.state}`;
  return null;
}

function nextFor(code: string, followed: MissionStatus | null, m: MissionView | null): NextAction {
  if (!followed || !m) return { kind: "plan", goalCode: code, label: "Nothing is working toward this goal: plan a mission" };
  switch (followed.column) {
    case "blocked":
      return { kind: "investigate", missionId: m.id, label: `Look at why ${m.code} is stuck, then choose a safe fix` };
    case "awaiting":
      return { kind: "decide", missionId: m.id, label: `${m.code} waits for you: ${followed.line.detail}` };
    case "running":
    case "planned":
      return { kind: "follow", missionId: m.id, label: `Follow ${m.code}: ${followed.line.detail}` };
    case "completed":
      if (followed.line.word === "Dry run finished") return { kind: "plan", goalCode: code, label: `${m.code} was a dry run: run it for real or plan a new mission` };
      if (followed.line.word === "Verified successful") return { kind: "check", missionId: m.id, label: `Record what ${m.code} changed toward ${code}` };
      return { kind: "check", missionId: m.id, label: `Check ${m.code}'s result: accepted, not verified` };
    case "cancelled":
      return { kind: "plan", goalCode: code, label: `${m.code} was cancelled: plan a new mission` };
  }
}

/**
 * Active objectives ranked for Overview: priority first, then goals with stuck or waiting work (they need
 * a look), then code. Health goals never show here. Goals without a stored id can't have missions and
 * are left out (they're drafts in Compass).
 */
export function objectiveCards(
  goals: readonly StrategyGoal[],
  missions: readonly MissionView[],
  measurements: readonly GoalMeasurement[],
  receipts: Readonly<Record<string, ReceiptRead>> = {},
): ObjectiveCard[] {
  const cards: ObjectiveCard[] = [];
  for (const g of goals) {
    if (g.status !== "active" || g.id === null || g.archivedAt !== null || g.sensitivity === "health") continue;
    const mine = missionsForGoal(g.id, missions) as MissionView[];
    const statuses = mine.map((m) => ({ m, s: missionStatus(m, receipts) }));
    const open = statuses.filter((x) => OPEN_COLUMNS.has(x.s.column));
    const followed = open[0] ?? statuses[0] ?? null; // missionsForGoal lists newest first
    const p = followed?.m.progress;
    cards.push({
      code: g.code,
      goalId: g.id,
      priority: g.priority,
      personal: g.sensitivity === "personal",
      outcome: goalProgress(g, goals, measurements),
      mission: followed?.s ?? null,
      work: p && p.total ? { done: p.done, total: p.total } : null,
      blocker: followed && followed.s.column === "blocked" ? blockerOf(followed.m) : null,
      next: nextFor(g.code, followed?.s ?? null, followed?.m ?? null),
      missionCount: mine.length,
    });
  }
  const urgency = (c: ObjectiveCard) => (c.mission?.column === "blocked" ? 0 : c.mission?.column === "awaiting" ? 1 : 2);
  return cards.sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || urgency(a) - urgency(b) || a.code.localeCompare(b.code));
}

// ---- Results -----------------------------------------------------------------------------------

export interface ResultCounts {
  /** Missions Khaneil accepted (COMPLETED), live or dry run. */
  accepted: Count;
  /** Mission steps agents finished, across every mission. */
  stepsDone: Count;
  /**
   * Verified deliverables out of live deliverables. One definition for every view (Khaneil's UX-008, checked
   * against production 2027-01-02): the LATEST version of each deliverable, from a live run (not a dry run),
   * with the engine's own check passed (atlas.mission_deliverables.verified, DeliverableView.verified).
   * Review verdicts (atlas.deliverable_reviews) are a second, separate check and are not counted here.
   * Pass latest versions only (the missions API's DeliverableView already is). Null until read.
   */
  verifiedDeliverables: Count;
  liveDeliverables: Count;
  /** Objectives with at least one verified measurement. */
  measuredOutcomes: Count;
}

/**
 * The four Results numbers, kept apart on purpose: accepting a mission, finishing steps, a verified
 * deliverable and a measured outcome are four different claims. Any input not read gives "–".
 */
export function resultCounts(
  missions: readonly MissionView[] | null,
  deliverables: readonly { verified: boolean; dryRun: boolean }[] | null,
  measurements: readonly GoalMeasurement[] | null,
): ResultCounts {
  const measured = measurements ? new Set(measurements.filter((m) => m.ownerVerifiedAt !== null || m.origin === "system").map((m) => m.goalCode)).size : null;
  return {
    accepted: missions ? missions.filter((m) => m.state === "COMPLETED").length : null,
    stepsDone: missions ? missions.reduce((n, m) => n + (m.progress?.done ?? 0), 0) : null,
    verifiedDeliverables: deliverables ? deliverables.filter((d) => d.verified && !d.dryRun).length : null,
    liveDeliverables: deliverables ? deliverables.filter((d) => !d.dryRun).length : null,
    measuredOutcomes: measured,
  };
}

/** The Overview headline: the one sentence under the greeting. */
export function overviewHeadline(t: OverviewTiles): string {
  if (t.blocked === null) return "Missions weren't read, so Atlas can't say what's running.";
  const parts: string[] = [];
  if (t.blocked) parts.push(`${t.blocked} mission${t.blocked === 1 ? " is" : "s are"} blocked.`);
  parts.push(t.decision ? `${t.decision} need${t.decision === 1 ? "s" : ""} your decision.` : "Nothing needs your decision.");
  if (t.running) parts.push(`${t.running} running.`);
  parts.push(t.verified ? `${t.verified} verified result${t.verified === 1 ? "" : "s"}.` : "No verified results yet.");
  return parts.join(" ");
}

/** The missions whose receipts the Overview needs: live completed ones (a dry run never verifies). */
export const receiptsNeeded = (missions: readonly MissionView[] | null): string[] =>
  (missions ?? []).filter((m) => m.state === "COMPLETED" && m.mode !== "dry_run").map((m) => m.id);

/** The target chip on an objective card, from the goal's own fields only. */
export function targetLabel(g: Pick<StrategyGoal, "progressMethod" | "targetValue" | "metricUnit" | "targetDate">): string | null {
  if (g.progressMethod === "milestones") return "Milestones";
  if (g.progressMethod === "owner_confirmation") return "You confirm it";
  if (g.targetValue === null) return null;
  const n = g.targetValue;
  const v = g.metricUnit === "usd" ? `$${n.toLocaleString("en-US")}` : g.metricUnit === "hours" ? `${n} h` : g.metricUnit === "percent" ? `${n}%` : `${n} (count)`;
  // A target date is a calendar day: read it at noon UTC so no time zone moves it.
  return g.targetDate ? `Target ${v} by ${formatDay(`${g.targetDate}T12:00:00Z`, { month: "short", day: "numeric" }, "UTC")}` : `Target ${v}`;
}
