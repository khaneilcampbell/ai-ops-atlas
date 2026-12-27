/**
 * Five plain status words shared by agent, mission and department cards.
 *
 * Each record keeps its own exact state (catalog status, mission state). This
 * only words it for a first-time reader; the exact state stays in the chip's
 * tooltip. Presentation only: nothing here changes a state, a permission or
 * an approval gate.
 */
import type { Status } from "../catalog/types";
import { MISSION_STATE_LABEL, type MissionState } from "../missions/types";

export type StatusWord = "working" | "needs-you" | "blocked" | "idle" | "done";

export const STATUS_WORD_LABEL: Record<StatusWord, string> = {
  working: "Working",
  "needs-you": "Needs you",
  blocked: "Blocked",
  idle: "Idle",
  done: "Done",
};

const MISSION_WORD: Record<MissionState, StatusWord> = {
  DRAFT: "idle",
  PLANNING: "working",
  AWAITING_APPROVAL: "needs-you",
  APPROVED: "working",
  RUNNING: "working",
  REVIEW: "needs-you",
  COMPLETED: "done",
  BLOCKED: "blocked",
  FAILED: "blocked",
  PAUSED: "idle",
  CANCELLED: "done",
};

const CATALOG_WORD: Record<Status, StatusWord> = {
  active: "working",
  idle: "idle",
  paused: "idle",
  attention: "blocked",
  retired: "done",
};

const CATALOG_EXACT: Record<Status, string> = {
  active: "Active (switched on)",
  idle: "Idle",
  paused: "Paused",
  attention: "Needs attention",
  retired: "Retired",
};

export interface Worded {
  word: StatusWord;
  label: string;
  /** The record's own state, for the tooltip. */
  exact: string;
}

/** A mission's word. A running mission with a step waiting on approval needs you. */
export function missionWord(state: MissionState, awaitingApproval = 0): Worded {
  const word = state === "RUNNING" && awaitingApproval > 0 ? "needs-you" : MISSION_WORD[state];
  const exact = awaitingApproval > 0 && state === "RUNNING" ? `${MISSION_STATE_LABEL[state]}, ${awaitingApproval} waiting for approval` : MISSION_STATE_LABEL[state];
  return { word, label: STATUS_WORD_LABEL[word], exact };
}

/** A catalog record's word (agents, automations, projects). */
export function catalogWord(status: Status): Worded {
  const word = CATALOG_WORD[status];
  return { word, label: STATUS_WORD_LABEL[word], exact: CATALOG_EXACT[status] };
}

const ROLLUP: StatusWord[] = ["blocked", "needs-you", "working", "idle", "done"];

/** A department's word from its members: Blocked, then Needs you, Working, Idle, Done. */
export function rollupWord(words: StatusWord[]): StatusWord | null {
  for (const w of ROLLUP) if (words.includes(w)) return w;
  return null;
}
