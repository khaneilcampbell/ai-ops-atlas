// The "Waiting tasks" Journey in the Task Center (layout A, Khaneil 2026-12-15): three answers, then
// three numbered steps, built from the triage the site already did (src/tasks/triage.ts). Pure: this
// only words and groups the rows. It decides nothing.

import type { WaitingTaskRow } from "../data/records";

export type WaitingTone = "warn" | "good" | "";
/** What the row's one button does. Both only change that task's status, and only Khaneil can press them. */
export type WaitingAction = "done" | "close" | null;

export interface WaitingLine {
  id: string;
  tag: string;
  tone: WaitingTone;
  title: string;
  detail: string;
  owner: string;
  action: WaitingAction;
}

export interface WaitingAnswer {
  question: string;
  answer: string;
  detail: string;
  attention: boolean;
}

export interface WaitingJourney {
  total: number;
  answers: [WaitingAnswer, WaitingAnswer, WaitingAnswer];
  needsYou: WaitingLine[];
  withAgent: WaitingLine[];
  outOfDate: WaitingLine[];
}

export interface WaitingNames {
  /** Catalog agent or automation id to display name. Unknown ids are shown as they are. */
  nameOf: (id: string) => string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const days = (iso: string, nowMs: number) => Math.max(0, Math.floor((nowMs - Date.parse(iso)) / 86_400_000));
const waited = (iso: string, nowMs: number) => {
  const d = days(iso, nowMs);
  return d === 0 ? "filed today" : `waiting ${plural(d, "day")}`;
};
const isDecision = (t: WaitingTaskRow) => /^decide on\b/i.test(t.title);
/** "Prepare a pack (handed over by career-research)" reads better without the tail; the detail says who. */
const shortTitle = (t: string) => t.replace(/\s*\(handed over by [^)]+\)\s*$/i, "").replace(/^needs khaneil:\s*/i, "");

export function waitingJourney(rows: readonly WaitingTaskRow[], names: WaitingNames, nowMs: number): WaitingJourney {
  const needsYou = rows
    .filter((t) => t.lane === "needs_owner")
    .map((t): WaitingLine => ({ id: t.taskId, tag: isDecision(t) ? "Decide" : "Check", tone: isDecision(t) ? "warn" : "", title: shortTitle(t.title), detail: `Filed by ${names.nameOf(t.createdBy)} · ${waited(t.createdAt, nowMs)}`, owner: "Khaneil", action: "done" }));

  const withAgent = rows
    .filter((t) => t.lane === "agent")
    .map((t): WaitingLine => {
      const has = t.automations.length > 0;
      return {
        id: t.taskId,
        tag: has ? "Has workflow" : "No workflow",
        tone: has ? "good" : "",
        title: shortTitle(t.title),
        detail: has ? `Handoff from ${names.nameOf(t.createdBy)} · runs through ${t.automations.map(names.nameOf).join(", ")}` : `Handoff from ${names.nameOf(t.createdBy)} · nothing can run this yet`,
        owner: t.owner ? names.nameOf(t.owner) : "No owner",
        action: null,
      };
    });

  const outOfDate = rows
    .filter((t) => t.lane === "superseded" || t.lane === "aging" || t.lane === "unowned")
    .map((t): WaitingLine => {
      if (t.lane === "superseded") return { id: t.taskId, tag: "Replaced", tone: "", title: t.title, detail: t.replacedBy ? `A newer one arrived: ${t.replacedBy.title}` : "A newer one arrived", owner: "No owner", action: "close" };
      if (t.lane === "aging") return { id: t.taskId, tag: "Old", tone: "", title: t.title, detail: `${plural(days(t.createdAt, nowMs), "day")} old, no owner`, owner: "No owner", action: "close" };
      return { id: t.taskId, tag: "New", tone: "", title: t.title, detail: `Filed by ${names.nameOf(t.createdBy)} · ${waited(t.createdAt, nowMs)}`, owner: "No owner", action: "close" };
    });

  const decisions = rows.filter((t) => t.lane === "needs_owner" && isDecision(t)).length;
  const runnable = withAgent.filter((l) => l.tone === "good").length;
  const stale = rows.filter((t) => t.lane === "superseded" || t.lane === "aging").length;
  const fresh = outOfDate.length - stale;
  return {
    total: rows.length,
    answers: [
      {
        question: "What needs you",
        answer: needsYou.length ? plural(needsYou.length, "task") : "Nothing",
        detail: needsYou.length ? `${plural(decisions, "decision")}, ${needsYou.length - decisions} to check` : "No waiting task asks for you",
        attention: needsYou.length > 0,
      },
      {
        question: "What agents hold",
        answer: withAgent.length ? plural(withAgent.length, "handoff") : "Nothing",
        detail: withAgent.length ? `${runnable} with a workflow, ${withAgent.length - runnable} with none yet` : "No handoff is waiting",
        attention: false,
      },
      {
        question: "What is out of date",
        answer: stale ? `${stale} to clear` : "Nothing",
        detail: `${fresh ? `${fresh} new with no owner. ` : ""}Replaced weekly reports close on their own.`,
        attention: false,
      },
    ],
    needsYou,
    withAgent,
    outOfDate,
  };
}
