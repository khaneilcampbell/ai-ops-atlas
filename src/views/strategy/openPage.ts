import type { StrategyPage } from "../../strategy/commands";

// Which Life Strategy page to open next, when another screen (the Command Center workstation) sends
// Khaneil there. Read once by the page as it opens.

let requested: StrategyPage | null = null;

export function requestStrategyPage(page: StrategyPage) {
  requested = page;
}

export function takeRequestedPage(): StrategyPage | null {
  const p = requested;
  requested = null;
  return p;
}
