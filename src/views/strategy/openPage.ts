import type { StrategyPage } from "../../strategy/commands";

// Which Life Strategy page to open next, when another screen (the Command Center workstation) sends
// Khaneil there. Read once by the page as it opens.

let requested: StrategyPage | null = null;

export function requestStrategyPage(page: StrategyPage) {
  requested = page;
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
}

/** The goal row with this code takes the request once, when it appears. */
export function takeRequestedGoal(code: string): boolean {
  if (goal !== code) return false;
  goal = null;
  return true;
}
