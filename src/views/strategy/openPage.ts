import { useSyncExternalStore } from "react";
import type { StrategyPage } from "../../strategy/commands";

// Which Life Strategy page to open next, when another screen (the Command Center workstation) sends
// Khaneil there. Read as the page opens, or at once when it is already open (header search).

let requested: StrategyPage | null = null;
let requests = 0;
const watchers = new Set<() => void>();
const notify = () => {
  requests++;
  watchers.forEach((w) => w());
};

export function requestStrategyPage(page: StrategyPage) {
  requested = page;
  notify();
}

/** Changes on every request, so an open Compass page and its goal rows act on a new one. */
export function useStrategyRequests(): number {
  return useSyncExternalStore(
    (w) => (watchers.add(w), () => watchers.delete(w)),
    () => requests,
    () => 0,
  );
}

/** The page asked for, left in place: React may run a state initializer twice in development. */
export const peekRequestedPage = (): StrategyPage | null => requested;

export function takeRequestedPage(): StrategyPage | null {
  const p = requested;
  requested = null;
  return p;
}

// One goal a link asked for (header search, ATLAS-UX-004B): Objectives opens and scrolls to it.
let goal: string | null = null;

export function requestStrategyGoal(code: string) {
  requested = "Objectives";
  goal = code;
  notify();
}

/** The goal row with this code takes the request once, when it appears. */
export function takeRequestedGoal(code: string): boolean {
  if (goal !== code) return false;
  goal = null;
  return true;
}
