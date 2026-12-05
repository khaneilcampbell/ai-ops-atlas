// One readiness status per agent, in the words of Khaneil's spec (2026-12-04, 1D): Available, Running,
// Idle, On request, Paused, Degraded, Failed, Unconfigured. It is computed, never typed in: from the
// catalog entry on main (status and trigger), what Atlas observed of its runs, and mission tasks in
// flight. The Agents tab shows it, and the missions engine refuses to plan or send work to an agent
// that is Paused or Unconfigured.
//
// Order matters: a retired or unbuilt agent is Unconfigured whatever its runs say; a paused one stays
// Paused; then live evidence (running, failed, stale) wins over the catalog's resting words.

export const AGENT_READINESS = [
  "Available",
  "Running",
  "Idle",
  "On request",
  "Paused",
  "Degraded",
  "Failed",
  "Unconfigured",
] as const;
export type AgentReadiness = (typeof AGENT_READINESS)[number];

export interface AgentReadinessInput {
  /** Catalog status (active, idle, paused, retired). Absent: not in the Agent Registry on main. */
  catalogStatus?: string;
  /** Catalog trigger text, to spot "not built yet", drafts and on-request agents. */
  trigger?: string;
  /** What Atlas observed of its runs, if it observed any. */
  observed?: "working" | "waiting" | "failed" | "stale" | "ready" | "off" | "unknown";
  /** Mission tasks dispatched or running for this agent right now. */
  missionTasksInFlight?: number;
}

export interface AgentReadinessResult {
  status: AgentReadiness;
  reason: string;
}

const UNBUILT = /\bnot built\b|\bplanned\b|\bdraft\b|until it is published/i;
// On request: it waits to be asked. "…, or manual" after a schedule or a push is not on request.
const ON_REQUEST = /^\s*manual\b|\bon[- ]request\b|\bon[- ]demand\b|\bexplicit request\b|\basks it\b/i;

export function agentReadiness(a: AgentReadinessInput): AgentReadinessResult {
  const status = a.catalogStatus;
  const trigger = a.trigger ?? "";
  if (!status) return { status: "Unconfigured", reason: "Not in the Agent Registry on main." };
  if (status === "retired") return { status: "Unconfigured", reason: "Retired in the Agent Registry." };
  // An active entry is published by the catalog rule, so only a paused or idle one can be unbuilt.
  if (status !== "active" && UNBUILT.test(trigger))
    return { status: "Unconfigured", reason: `Not set up yet: ${trigger}` };
  if (status === "paused") return { status: "Paused", reason: "Paused in the Agent Registry." };
  if (!["active", "idle"].includes(status))
    return { status: "Unconfigured", reason: `Registry status "${status}" isn't one Atlas assigns work to.` };
  if ((a.missionTasksInFlight ?? 0) > 0)
    return { status: "Running", reason: `${a.missionTasksInFlight} mission task(s) in flight.` };
  if (a.observed === "working" || a.observed === "waiting")
    return { status: "Running", reason: "A run is in progress." };
  if (a.observed === "failed") return { status: "Failed", reason: "Its latest observed run failed." };
  if (a.observed === "stale" || a.observed === "off")
    return { status: "Degraded", reason: "Atlas hasn't heard from it when it should have." };
  if (status === "idle") return { status: "Idle", reason: "Idle in the Agent Registry." };
  if (ON_REQUEST.test(trigger)) return { status: "On request", reason: `Runs on request: ${trigger}` };
  return { status: "Available", reason: "Active in the Agent Registry." };
}

/** Paused and Unconfigured agents get no new work; every other status can be assigned. */
export function mayTakeWork(s: AgentReadiness): boolean {
  return s !== "Paused" && s !== "Unconfigured";
}
