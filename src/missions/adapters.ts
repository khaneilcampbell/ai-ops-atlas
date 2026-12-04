// Department execution adapters: which mission work really runs in production (Executive Intelligence
// Director, Phase 2, 2026-12-04).
//
// One list, read by the browser (plan warnings, the palette) and by the site's engine (which refuses to
// dispatch work that has no verified adapter, so a task is marked unavailable before it is sent instead
// of failing after approval). Update it in the same pull request as each department step Khaneil
// publishes in n8n, with the workflow id and the published version it was checked against.

/** Work the published orchestrator really does in a live mission. */
export interface LiveAdapter {
  /** The work kind (departments.ts WORK_KINDS). */
  work: string;
  /** n8n workflow that runs it. */
  workflowId: string;
  /** The published n8n version this was checked against. */
  publishedVersion: string;
  /** When it was checked, ISO date. */
  verifiedOn: string;
}

const ORCHESTRATOR = "rCZxvlIzXlXCSr1c";
/** Business Operations step, published 2026-11-30 (version 070535a1), checked again 2026-12-04. */
const BUSINESS_OPS_VERSION = "070535a1-76e5-47ae-aa83-e2f505fd4108";

export const LIVE_ADAPTERS: readonly LiveAdapter[] = [
  { work: "research.market", workflowId: ORCHESTRATOR, publishedVersion: BUSINESS_OPS_VERSION, verifiedOn: "2026-12-04" },
  { work: "research.competitors", workflowId: ORCHESTRATOR, publishedVersion: BUSINESS_OPS_VERSION, verifiedOn: "2026-12-04" },
  { work: "requirements.customer", workflowId: ORCHESTRATOR, publishedVersion: BUSINESS_OPS_VERSION, verifiedOn: "2026-12-04" },
];

/** Every other department reports "not run" from n8n, which would fail the task. */
export const LIVE_WORK: ReadonlySet<string> = new Set(LIVE_ADAPTERS.map((a) => a.work));

export const hasLiveAdapter = (work: string): boolean => LIVE_WORK.has(work);

/** Why a live task was not sent. Shown on the task and in the mission history. */
export const unavailableReason = (work: string, department: string): string =>
  `Unavailable: no verified ${department.replace(/_/g, " ")} adapter runs "${work}" in n8n yet, so Atlas did not send it. Nothing was spent.`;
