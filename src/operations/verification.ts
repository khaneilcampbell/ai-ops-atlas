import type { Agent } from "../catalog/types";
import { isArchived, isInactive } from "../catalog/essentialRoles";
import { n8nWorkflowIds } from "../n8n/links";
import type { N8nSnapshot } from "../n8n/types";
import type { ExecutionRecord, Telemetry } from "../registry/types";
import { staleAfterMs, type Cadence } from "./cadence";

// The execution verification engine (Phase 3). An agent is shown as running, completed or available
// only when a real execution record from GitHub, n8n, the agent feed or production supports it, and a
// scheduled agent is judged against its own cadence. Everything else is said plainly: stale, failed,
// inactive, or unknown. No state here is ever inferred from map animation or invented.

export const EXEC_STATES = ["running", "queued", "awaiting_approval", "completed", "available", "idle", "failed", "stale", "inactive", "archived", "unknown"] as const;
export type ExecState = (typeof EXEC_STATES)[number];

export const EXEC_STATE_LABEL: Record<ExecState, string> = {
  running: "Running",
  queued: "Queued",
  awaiting_approval: "Awaiting approval",
  completed: "Completed on time",
  available: "Available",
  idle: "Idle",
  failed: "Failed",
  stale: "Stale",
  inactive: "Inactive",
  archived: "Archived",
  unknown: "Unverified",
};

/** States backed by a current execution record: the only ones counted as verified. */
export const VERIFIED_STATES: ReadonlySet<ExecState> = new Set(["running", "completed", "available"]);

/** A run counts as running for at most this long; older "running" rows are stuck, not busy. */
export const MAX_RUN_MS = 6 * 3_600_000;
/** An unscheduled agent's success this recent reads as "completed"; older, "available" (proven, waiting). */
export const RECENT_MS = 24 * 3_600_000;

export interface Evidence {
  source: ExecutionRecord["source"];
  at: string;
  result: ExecutionRecord["result"];
  label: string;
  url: string | null;
  /** n8n or GitHub run id, read from the run link. */
  executionId: string | null;
  workflowId: string | null;
  /** Started by hand (an n8n manual run): proves the workflow works, not that its schedule does. */
  manual: boolean;
  /** For an owning agent: the automation whose run this is. */
  via: string | null;
}

export interface Verification {
  state: ExecState;
  /** One plain sentence on why, always naming the evidence or its absence. */
  reason: string;
  evidence: Evidence | null;
  /** True only for VERIFIED_STATES with evidence. */
  verified: boolean;
}

export function evidenceOf(e: ExecutionRecord): Evidence {
  const url = e.url ?? null;
  const n8n = url ? /\/workflow\/([A-Za-z0-9]+)\/executions\/([A-Za-z0-9]+)/.exec(url) : null;
  const gh = url && !n8n ? /\/actions\/runs\/(\d+)/.exec(url) : null;
  return {
    source: e.source,
    at: e.at,
    result: e.result,
    label: e.label,
    url,
    executionId: n8n?.[2] ?? gh?.[1] ?? null,
    workflowId: n8n?.[1] ?? null,
    manual: /·\s*manual\b/i.test(e.label),
    via: e.via ?? null,
  };
}

/** One execution's identity across sources, so the same run reported twice is counted once. */
export function executionKey(e: Pick<ExecutionRecord, "source" | "url" | "at" | "label" | "via">): string {
  const ev = evidenceOf(e as ExecutionRecord);
  if (ev.executionId) return `${e.source}:${ev.workflowId ?? "-"}:${ev.executionId}`;
  if (e.url) return `${e.source}:${e.url}`;
  // Feed rows carry no id: same source, same second, same step (without the owner prefix) is the same run.
  const label = e.via && e.label.startsWith(`${e.via} · `) ? e.label.slice(e.via.length + 3) : e.label;
  return `${e.source}:${e.at.slice(0, 19)}:${label}`;
}

const mainline = (xs: readonly ExecutionRecord[]) => xs.filter((e) => !e.offMainline);

export interface VerifyInput {
  agent: Pick<Agent, "id" | "status" | "trigger" | "registry" | "alerts" | "links" | "ownedBy">;
  telemetry: Telemetry;
  cadence: Cadence;
  now: number;
  n8n?: N8nSnapshot | null;
  /** Something of this agent's is waiting for Khaneil's approval (Task Center, proposals). */
  awaitingApproval?: boolean;
  /** A Task Center task for it is queued and not started. */
  queued?: boolean;
}

const ago = (ms: number) => {
  const h = ms / 3_600_000;
  return h < 1 ? `${Math.max(1, Math.round(ms / 60_000))} min ago` : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`;
};

export function verify(i: VerifyInput): Verification {
  const { agent: a, telemetry: t, cadence, now } = i;
  const out = (state: ExecState, reason: string, ev: ExecutionRecord | null = null): Verification => {
    const evidence = ev ? evidenceOf(ev) : null;
    return { state, reason, evidence, verified: VERIFIED_STATES.has(state) && !!evidence };
  };

  if (isArchived(a)) return out("archived", "Retired in the catalog; kept for history and never counted.");
  if (a.alerts?.notRunning) return out("inactive", `Off on purpose: ${a.alerts.notRunning}`);
  if (isInactive(a)) return out("inactive", a.registry?.classification?.type === "F" ? "Planned, not built yet." : /draft/i.test(a.trigger ?? "") ? "Draft, waiting for Khaneil to publish it." : "Paused in the catalog.");
  if (i.awaitingApproval) return out("awaiting_approval", "Waiting for Khaneil's approval before it can continue.");

  if (!t.source) return out("unknown", "No live source is connected, so Atlas cannot see its runs.");
  if (!t.loaded) return out("unknown", "Its live source has not answered yet.");
  if ((t.source === "production" || (a.registry?.governance?.autonomy === 3 && t.source !== "agent-feed")) && !t.productionFresh) {
    return out("unknown", "No recent production heartbeat or run report.");
  }

  const runs = mainline(t.executions);
  const running = runs.find((e) => e.result === "running");
  if (running) {
    const age = now - Date.parse(running.at);
    if (age <= MAX_RUN_MS) return out("running", `Run in progress, started ${ago(age)}.`, running);
  }
  if (i.queued) return out("queued", "A task is queued for it and has not started.");

  const latest = runs.find((e) => e.result === "success" || e.result === "failure");
  if (latest?.result === "failure") return out("failed", `Latest run failed ${ago(now - Date.parse(latest.at))}.`, latest);

  // A scheduled agent needs a scheduled run; hand tests prove the workflow, not the schedule.
  const scheduled = cadence.kind === "schedule";
  const success = runs.find((e) => e.result === "success" && (!scheduled || !evidenceOf(e).manual)) ?? null;
  const handTest = scheduled && !success ? runs.find((e) => e.result === "success") ?? null : null;

  if (!success) {
    if (running) return out("stale", `A run has shown as running for ${ago(now - Date.parse(running.at)).replace(" ago", "")}; it is probably stuck.`, running);
    if (handTest) return out("unknown", `Only hand-started test runs so far (last ${ago(now - Date.parse(handTest.at))}); no scheduled run yet.`, handTest);
    if (savesOnlyFailures(a, i.n8n)) return out("unknown", "Its n8n workflow does not save successful runs, so only failures would show. No failure seen.");
    if (scheduled) return out("unknown", "No run seen in the recent runs Atlas reads.");
    return out("idle", "Connected; no run seen in the recent runs Atlas reads.");
  }

  const age = now - Date.parse(success.at);
  const limit = staleAfterMs(cadence);
  if (limit != null) {
    return age <= limit
      ? out("completed", `Last ran ${ago(age)}, on schedule (${cadence.label}).`, success)
      : out("stale", `Last ran ${ago(age)}; expected ${cadence.label}.`, success);
  }
  return age <= RECENT_MS
    ? out("completed", `Last ran ${ago(age)}.`, success)
    : out("available", `Last ran ${ago(age)}; ${cadence.kind === "schedule" ? "interval not documented" : cadence.label}.`, success);
}

function savesOnlyFailures(a: Pick<Agent, "links">, n8n: N8nSnapshot | null | undefined): boolean {
  if (n8n?.state !== "ok") return false;
  const ids = new Set(n8nWorkflowIds(a));
  const linked = n8n.workflows.filter((w) => ids.has(w.id));
  return linked.length > 0 && linked.every((w) => w.savesSuccess === false);
}
