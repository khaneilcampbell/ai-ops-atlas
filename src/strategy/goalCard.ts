// The Compass goal card (UX-003A, design A picked by Khaneil 2026-12-24): one objective with the
// missions working towards it, what is proven and where its progress stands. Pure: it reads the
// missions list, the receipts of finished missions and the goal's progress, and stores nothing.
// Words follow docs/ux/goals-missions-tasks.md section 3: a completed mission is only "Verified
// successful" when its receipt says so.
import type { ReceiptOutcome } from "../missions/receipt";
import { missionsForGoal } from "./goalLink";

export type TruthWord =
  | "Proposed"
  | "Ready"
  | "Awaiting approval"
  | "Running"
  | "Blocked"
  | "Failed"
  | "Completed"
  | "Dry run finished"
  | "Verified successful"
  | "Cancelled"
  | "Unknown";

/** What a finished mission's receipt said, or why it couldn't be read. */
export type ReceiptRead = { state: "ready"; outcome: ReceiptOutcome; reason: string | null } | { state: "loading" } | { state: "error" };

export type { CardMission } from "../missions/types";
import type { CardMission } from "../missions/types";

export interface MissionLine {
  id: string;
  code: string;
  title: string;
  word: TruthWord;
  /** One short plain line beside the word. */
  detail: string;
  /** "good", "info", "warn", "muted": the pill tone. */
  tone: "good" | "info" | "warn" | "muted";
}

const money = (n: number) => `$${n.toFixed(2).replace(/\.00$/, "")}`;

/** One mission's truth word and detail. A completed mission needs a successful receipt to read as success. */
export function missionLine(m: CardMission, receipt?: ReceiptRead): MissionLine {
  const base = { id: m.id, code: m.code, title: m.title };
  const p = m.progress;
  const steps = p && p.total ? `step ${Math.min(p.done + 1, p.total)} of ${p.total}` : "";
  const dry = m.mode === "dry_run" ? "dry run" : "";
  switch (m.state) {
    case "DRAFT":
    case "PLANNING":
      return { ...base, word: "Proposed", detail: "Atlas is drafting the plan", tone: "muted" };
    case "AWAITING_APPROVAL":
      return { ...base, word: "Awaiting approval", detail: "Approve the plan in Needs you", tone: "warn" };
    case "APPROVED":
      return { ...base, word: "Ready", detail: "Approved, not started yet", tone: "info" };
    case "RUNNING":
      if (p?.blocked) return { ...base, word: "Blocked", detail: `${p.blocked} step${p.blocked === 1 ? "" : "s"} blocked`, tone: "warn" };
      if (p?.awaitingApproval) return { ...base, word: "Awaiting approval", detail: "A step waits for you in Needs you", tone: "warn" };
      return { ...base, word: "Running", detail: [steps, m.mode === "live" ? `${money(m.spentUsd)} of ${money(m.budgetUsd)}` : dry].filter(Boolean).join(" · "), tone: "info" };
    case "REVIEW":
      return { ...base, word: "Awaiting approval", detail: "Review the result", tone: "warn" };
    case "BLOCKED":
    case "PAUSED":
      return { ...base, word: "Blocked", detail: m.state === "PAUSED" ? "Paused" : "Blocked", tone: "warn" };
    case "FAILED":
      return { ...base, word: "Failed", detail: "Needs a fix or a retry", tone: "warn" };
    case "CANCELLED":
      return { ...base, word: "Cancelled", detail: "Doesn't count toward the goal", tone: "muted" };
    case "COMPLETED": {
      // An accepted dry run proves nothing ran for real, whatever its receipt says.
      if (m.mode === "dry_run") return { ...base, word: "Dry run finished", detail: "nothing real ran", tone: "muted" };
      if (receipt?.state === "ready" && receipt.outcome === "successful") return { ...base, word: "Verified successful", detail: "Receipt checked", tone: "good" };
      const why = receipt?.state === "ready" ? (receipt.reason ?? "receipt not successful") : receipt?.state === "loading" ? "checking its receipt" : "receipt not read";
      return { ...base, word: "Completed", detail: [dry, `not verified: ${why}`].filter(Boolean).join(" · "), tone: "muted" };
    }
    default:
      return { ...base, word: "Unknown", detail: "Atlas doesn't know this state", tone: "muted" };
  }
}

export interface GoalCard {
  /** "Work on it": what is moving and what waits for Khaneil. */
  work: { headline: string; detail: string };
  /** "Proven": missions whose receipt says successful. */
  proven: { headline: string; detail: string };
  lines: MissionLine[];
  /** The completed missions whose receipts the card needs. */
  needReceipts: string[];
}

const OPEN: ReadonlySet<TruthWord> = new Set(["Proposed", "Ready", "Awaiting approval", "Running", "Blocked"]);

/**
 * The card for one goal. `missions` null means the missions list wasn't read: the card says so and
 * never shows zero. Receipts are by mission id; a missing one reads as not yet checked.
 */
export function goalCard(goalId: string | null, missions: readonly CardMission[] | null, receipts: Readonly<Record<string, ReceiptRead>> = {}): GoalCard {
  if (missions === null) return { work: { headline: "–", detail: "Missions weren't read" }, proven: { headline: "–", detail: "Missions weren't read" }, lines: [], needReceipts: [] };
  const mine = missionsForGoal(goalId, missions);
  const lines = mine.map((m) => missionLine(m, receipts[m.id] ?? (m.state === "COMPLETED" ? { state: "loading" } : undefined)));
  const count = (w: TruthWord) => lines.filter((l) => l.word === w).length;
  const running = count("Running");
  const waiting = count("Awaiting approval");
  const blocked = count("Blocked") + count("Failed");
  const open = lines.filter((l) => OPEN.has(l.word)).length;
  const parts = [running ? `${running} running` : "", waiting ? `${waiting} waiting for you` : "", blocked ? `${blocked} blocked` : ""].filter(Boolean);
  const work = !mine.length
    ? { headline: "No missions yet", detail: "Plan one to start work on it" }
    : { headline: parts.join(" · ") || "Nothing open", detail: `${mine.length} mission${mine.length === 1 ? "" : "s"}, ${open} open` };
  const verified = lines.filter((l) => l.word === "Verified successful");
  const done = count("Completed") + verified.length;
  const checking = lines.some((l) => l.word === "Completed" && l.detail.includes("checking"));
  const proven = verified.length
    ? { headline: `${verified.length} verified successful`, detail: `${verified[0].code} receipt checked` }
    : done
      ? { headline: checking ? "Checking receipts" : "None verified yet", detail: `${done} completed, ${checking ? "receipts loading" : "no receipt says successful"}` }
      : { headline: "Nothing proven yet", detail: "A mission counts once its receipt says successful" };
  return { work, proven, lines, needReceipts: mine.filter((m) => m.state === "COMPLETED").map((m) => m.id) };
}
