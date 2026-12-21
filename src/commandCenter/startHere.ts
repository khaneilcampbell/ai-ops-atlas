import type { MissionState } from "../missions/types";

// Start here (design v2, 2026-12-21): four steps to a first result, shown under Mission Control until
// they are done or hidden. Steps 2 to 4 are read from the missions themselves, never ticked by hand,
// so the strip can't claim something that didn't happen. Only "took the tour" and "hidden" are
// remembered on this device (atlas:startHere).

export type StartStepId = "tour" | "create" | "approve" | "review";

export interface StartStep {
  id: StartStepId;
  label: string;
  done: boolean;
}

export interface StartHere {
  steps: StartStep[];
  /** The first step not done yet, or null when all four are. */
  next: StartStepId | null;
  /** Show the strip: not hidden, not all done, and the missions could be read (else steps 2-4 are unknown). */
  show: boolean;
}

const PAST_APPROVAL: ReadonlySet<MissionState> = new Set(["APPROVED", "RUNNING", "REVIEW", "COMPLETED", "BLOCKED", "FAILED", "PAUSED"]);

export function startHere(i: { tourTaken: boolean; hidden: boolean; missions: readonly { state: MissionState }[] | null }): StartHere {
  const ms = i.missions ?? [];
  const created = ms.length > 0;
  const approved = ms.some((m) => PAST_APPROVAL.has(m.state));
  const reviewed = ms.some((m) => m.state === "COMPLETED");
  const steps: StartStep[] = [
    { id: "tour", label: "Take the 60-second tour", done: i.tourTaken },
    { id: "create", label: "Create a mission", done: created },
    { id: "approve", label: "Approve it", done: approved },
    { id: "review", label: "Review the result", done: reviewed },
  ];
  const next = steps.find((s) => !s.done)?.id ?? null;
  return { steps, next, show: !i.hidden && next !== null && i.missions !== null };
}

/** Plain words for the terms Atlas uses, shown from the Start here strip. */
export const GLOSSARY: readonly { term: string; means: string }[] = [
  { term: "Mission", means: "A goal you give Atlas. Agents plan it in steps and do the work after you approve the plan." },
  { term: "Mission Control", means: "The page that shows what needs you, what's running and what came back. ⌘⇧K opens its Ask box from anywhere." },
  { term: "Needs you", means: "Everything waiting on you: approvals, decisions and results to check. The gold button at the top." },
  { term: "Approval", means: "Your yes or no before something happens. Anything that would leave Atlas (an email, a payment, a delete) always asks first." },
  { term: "Decision", means: "A choice an agent can't make for you, with its recommendation and the options." },
  { term: "Review", means: "A finished result for you to check. It counts as done once you mark it checked." },
  { term: "Dry run", means: "A practice run that costs nothing and changes nothing outside Atlas." },
  { term: "Live", means: "A real run, inside the budget you set. It still waits for your approval." },
  { term: "Agent", means: "A named AI worker with one job, a desk in a building and only the tools it's allowed." },
  { term: "Department", means: "A team of agents that handles one kind of work, like Product & Growth or Engineering." },
  { term: "Auto", means: "Automations: workflows (mostly in n8n) that run on a schedule or when something happens." },
  { term: "Compass", means: "Your goals and how they're measured. Missions say which goal they serve." },
  { term: "Ready-made", means: "A mission already planned step by step. Tap one, check it, then plan it." },
  { term: "Emergency stop", means: "Pauses every mission and agent at once. It's at the bottom of Needs you and on Mission Control." },
  { term: "View", means: "Classic, Executive, Operator or Engineer: which sections the left pane shows first. It never changes what anyone may do." },
];
