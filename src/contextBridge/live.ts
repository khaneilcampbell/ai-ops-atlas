// Turns the site's existing live readers (server/n8n.ts n8nSnapshot, server/health.ts healthReport)
// into the bridge's allowlisted facts, and compares them with what the catalog declares. Pure: the
// server reads, this file only picks fields. No run data, node inputs, credential names or
// instance URLs pass through.

import type { HealthReport } from "../observability/health";
import { FAILED, type N8nSnapshot } from "../n8n/types";
import type { WorkflowFact } from "./types";

export interface RunCounts {
  success: number;
  failed: number;
  /** Running, waiting, canceled or unknown. */
  other: number;
}

export interface WorkflowHealthFact {
  id: string;
  name: string;
  /** What n8n says now (published = true). */
  active: boolean;
  /** What the catalog declares for the agent that links this workflow, or null when no agent does. */
  catalog: { agentId: string; agentStatus: string } | null;
  /** Counts among the recent runs kept per workflow, split by how each run started (trigger, webhook, manual, retry...). */
  runsByMode: Record<string, RunCounts>;
  latestSuccessAt: string | null;
  latestFailureAt: string | null;
  failures24h: number;
  /** Average of the finished recent runs, seconds. Null when none finished. */
  avgDurationSec: number | null;
  scheduled: boolean;
  /** False: successful runs are not saved, so a low success count says nothing. */
  savesSuccess: boolean | null;
  alertsOnFailure: boolean | null;
}

export interface WorkflowHealth {
  fetchedAt: string;
  /** Executions the summary covers instance-wide (n8n's latest N, not a time window). */
  window: number;
  workflows: WorkflowHealthFact[];
}

export interface Discrepancy {
  entity: string;
  kind: "catalog_vs_n8n" | "not_in_catalog" | "catalog_link_missing_in_n8n";
  expected: string;
  observed: string;
  severity: "high" | "medium" | "low";
  sources: string[];
  lastObservedAt: string;
  limitation: string;
}

const iso = (v: string | null | undefined) => (v && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);

export function workflowHealthFrom(snap: Extract<N8nSnapshot, { state: "ok" }>, catalog: readonly WorkflowFact[]): WorkflowHealth {
  const byId = new Map(catalog.map((w) => [w.id, w]));
  const workflows = snap.workflows.map((w): WorkflowHealthFact => {
    const runsByMode: Record<string, RunCounts> = {};
    let latestSuccessAt: string | null = null;
    let latestFailureAt: string | null = null;
    const durations: number[] = [];
    for (const r of w.runs) {
      const mode = (r.mode ?? "unknown").slice(0, 20);
      const c = (runsByMode[mode] ??= { success: 0, failed: 0, other: 0 });
      const at = iso(r.stoppedAt ?? r.startedAt);
      if (r.status === "success") {
        c.success++;
        if (at && (!latestSuccessAt || at > latestSuccessAt)) latestSuccessAt = at;
      } else if (FAILED.has(r.status)) {
        c.failed++;
        if (at && (!latestFailureAt || at > latestFailureAt)) latestFailureAt = at;
      } else c.other++;
      const s = iso(r.startedAt);
      const e = iso(r.stoppedAt);
      if (s && e) durations.push((Date.parse(e) - Date.parse(s)) / 1000);
    }
    const link = byId.get(w.id);
    return {
      id: w.id,
      name: w.name,
      active: w.active,
      catalog: link ? { agentId: link.agentId, agentStatus: link.agentStatus } : null,
      runsByMode,
      latestSuccessAt,
      latestFailureAt,
      failures24h: w.failures24h,
      avgDurationSec: durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null,
      scheduled: (w.schedules?.length ?? 0) > 0,
      savesSuccess: w.savesSuccess ?? null,
      alertsOnFailure: w.alertsOnFailure ?? null,
    };
  });
  return { fetchedAt: snap.fetchedAt, window: snap.window, workflows };
}

/** Catalog says one thing, n8n shows another. Reported only; nothing is repaired. */
export function workflowDiscrepancies(h: WorkflowHealth, catalog: readonly WorkflowFact[]): Discrepancy[] {
  const out: Discrepancy[] = [];
  const seen = new Set(h.workflows.map((w) => w.id));
  const src = ["catalog/*.yaml", "n8n API (read-only summary)"];
  for (const w of h.workflows) {
    if (!w.catalog) {
      if (w.active) out.push({ entity: `n8n workflow "${w.name}" (${w.id})`, kind: "not_in_catalog", expected: "listed on an agent in the catalog", observed: "published in n8n, not in the catalog", severity: "medium", sources: src, lastObservedAt: h.fetchedAt, limitation: "Matched by workflow id in catalog links only." });
      continue;
    }
    const declaredOn = w.catalog.agentStatus === "active";
    if (declaredOn !== w.active) {
      out.push({
        entity: `n8n workflow "${w.name}" (${w.id}), agent ${w.catalog.agentId}`,
        kind: "catalog_vs_n8n",
        expected: `catalog status "${w.catalog.agentStatus}"`,
        observed: w.active ? "published (active) in n8n" : "not published in n8n",
        severity: declaredOn ? "high" : "medium",
        sources: src,
        lastObservedAt: h.fetchedAt,
        limitation: "An agent can run through another path (GitHub, Mac app); that path is not checked here.",
      });
    }
  }
  for (const c of catalog) {
    if (/^[A-Za-z0-9]{8,}$/.test(c.id) && !seen.has(c.id)) {
      out.push({ entity: `catalog link "${c.label}" on ${c.agentId}`, kind: "catalog_link_missing_in_n8n", expected: "a workflow with this id in n8n", observed: "no such workflow in the n8n list", severity: "low", sources: src, lastObservedAt: h.fetchedAt, limitation: "The workflow may have been archived or moved to another instance." });
    }
  }
  return out;
}

export interface SystemHealth {
  overall: string;
  checkedAt: string;
  checks: { id: string; label: string; state: string; detail: string; checkedAt: string }[];
  metrics: HealthReport["metrics"];
}

/** The health report without its credential list (names of secrets stay on the site). */
export function systemHealthFrom(r: HealthReport): SystemHealth {
  return {
    overall: r.overall,
    checkedAt: r.checkedAt,
    checks: r.checks.map((c) => ({ id: c.id, label: c.label, state: c.state, detail: c.detail, checkedAt: c.checkedAt })),
    metrics: { ...r.metrics },
  };
}
