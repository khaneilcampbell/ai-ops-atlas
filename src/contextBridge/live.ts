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

// ---- database intelligence (read through the atlas_advisor views) -----------------------------

export interface MissionRow { id: string; code: string | null; title: string; objective: string | null; state: string; state_reason: string | null; priority: string | null; autonomy: number | null; mode: string | null; budget_usd: string | number | null; spent_usd: string | number | null; deadline: string | Date | null; partial: boolean | null; updated_at: string | Date; completed_at: string | Date | null }
export interface TaskRow { mission_id: string; plan_key: string | null; title: string; department: string | null; agent_id: string | null; state: string; outcome: string | null; attempts: number | null; revisions: number | null; cost_usd: string | number | null; blocked_reason: string | null; error: string | null; gated: boolean | null; finished_at: string | Date | null }
export interface ApprovalRow { id: string; kind: string | null; area: string | null; status: string; proposed_action: string | null; requested_by: string | null; created_at: string | Date; expires_at: string | Date | null }
export interface DeliverableRow { mission_id: string; verified: boolean | null; dry_run: boolean | null }
export interface EventRow { mission_id: string; kind: string; created_at: string | Date }

const num = (v: string | number | null | undefined) => (v === null || v === undefined || v === "" ? null : Number(v));
const when = (v: string | Date | null | undefined) => (v ? new Date(v).toISOString() : null);

export interface MissionFact {
  id: string;
  code: string | null;
  title: string;
  objective: string | null;
  state: string;
  stateReason: string | null;
  priority: string | null;
  autonomy: number | null;
  mode: string | null;
  budgetUsd: number | null;
  spentUsd: number | null;
  deadline: string | null;
  updatedAt: string | null;
  completedAt: string | null;
  steps: { total: number; done: number; failed: number; blocked: number; waitingApproval: number; byState: Record<string, number> };
  agents: string[];
  blockers: { step: string; agent: string | null; reason: string }[];
  deliverables: { total: number; verified: number; dryRun: number };
  lastEventAt: string | null;
  /** Execution evidence = recorded events and verified deliverables, not the plan. */
  evidence: "verified_deliverables" | "recorded_events_only" | "no_execution_recorded";
}

export interface MissionIntel {
  missions: MissionFact[];
  pendingApprovals: { id: string; kind: string | null; area: string | null; action: string | null; requestedBy: string | null; createdAt: string | null; expiresAt: string | null }[];
}

const DONE = new Set(["done", "completed", "succeeded", "accepted"]);
const FAILED_STATES = new Set(["failed", "rejected", "cancelled", "canceled"]);

export function missionsFrom(rows: { missions: MissionRow[]; tasks: TaskRow[]; approvals: ApprovalRow[]; deliverables: DeliverableRow[]; events: EventRow[] }): MissionIntel {
  const missions = rows.missions.map((m): MissionFact => {
    const tasks = rows.tasks.filter((t) => t.mission_id === m.id);
    const byState: Record<string, number> = {};
    for (const t of tasks) byState[t.state] = (byState[t.state] ?? 0) + 1;
    const del = rows.deliverables.filter((d) => d.mission_id === m.id);
    const ev = rows.events.filter((e) => e.mission_id === m.id);
    const lastEventAt = ev.map((e) => when(e.created_at)).filter((x): x is string => !!x).sort().pop() ?? null;
    const verified = del.filter((d) => d.verified && !d.dry_run).length;
    return {
      id: m.id,
      code: m.code,
      title: m.title,
      objective: m.objective,
      state: m.state,
      stateReason: m.state_reason,
      priority: m.priority,
      autonomy: m.autonomy,
      mode: m.mode,
      budgetUsd: num(m.budget_usd),
      spentUsd: num(m.spent_usd),
      deadline: when(m.deadline),
      updatedAt: when(m.updated_at),
      completedAt: when(m.completed_at),
      steps: {
        total: tasks.length,
        done: tasks.filter((t) => DONE.has(t.state)).length,
        failed: tasks.filter((t) => FAILED_STATES.has(t.state)).length,
        blocked: tasks.filter((t) => t.state === "blocked" || !!t.blocked_reason).length,
        waitingApproval: tasks.filter((t) => t.state === "awaiting_approval").length,
        byState,
      },
      agents: [...new Set(tasks.map((t) => t.agent_id).filter((a): a is string => !!a))],
      blockers: tasks.filter((t) => t.blocked_reason || (FAILED_STATES.has(t.state) && t.error)).slice(0, 10).map((t) => ({ step: t.title, agent: t.agent_id, reason: (t.blocked_reason ?? t.error ?? "").slice(0, 300) })),
      deliverables: { total: del.length, verified, dryRun: del.filter((d) => d.dry_run).length },
      lastEventAt,
      evidence: verified > 0 ? "verified_deliverables" : ev.length ? "recorded_events_only" : "no_execution_recorded",
    };
  });
  const pendingApprovals = rows.approvals
    .filter((a) => a.status === "pending")
    .map((a) => ({ id: a.id, kind: a.kind, area: a.area, action: a.proposed_action, requestedBy: a.requested_by, createdAt: when(a.created_at), expiresAt: when(a.expires_at) }));
  return { missions, pendingApprovals };
}

export interface PaymentTotalRow { paid_on: string | Date; currency: string; livemode: boolean; product_ref: string | null; charge_status: string | null; orders: string | number; gross_cents: string | number | null; refund_cents: string | number | null; fee_cents: string | number | null; last_verified_at: string | Date | null }

export interface CommerceIntel {
  /** Live (real money) payments only; test-mode payments are counted separately and never added in. */
  live: { orders: number; grossCents: number; refundCents: number; feeCents: number | null; netCents: number | null; currencies: string[]; firstPaidOn: string | null; lastPaidOn: string | null } | null;
  testMode: { orders: number };
  products: { productRef: string; orders: number; grossCents: number }[];
  lastVerifiedAt: string | null;
  milestone: { target: string; paidOrders: number | null; grossUsdCents: number | null; note: string };
  /** Why `live` is null, when it is. */
  missingReason: string | null;
}

export function commerceFrom(rows: PaymentTotalRow[]): CommerceIntel {
  const live = rows.filter((r) => r.livemode && (r.charge_status ?? "succeeded") !== "failed");
  const test = rows.filter((r) => !r.livemode);
  const sum = (rs: PaymentTotalRow[], k: "orders" | "gross_cents" | "refund_cents") => rs.reduce((a, r) => a + (num(r[k]) ?? 0), 0);
  const feeKnown = live.every((r) => r.fee_cents !== null);
  const days = live.map((r) => when(r.paid_on)!.slice(0, 10)).sort();
  const lastVerifiedAt = rows.map((r) => when(r.last_verified_at)).filter((x): x is string => !!x).sort().pop() ?? null;
  const byProduct = new Map<string, { orders: number; grossCents: number }>();
  for (const r of live) {
    const k = r.product_ref ?? "unknown";
    const p = byProduct.get(k) ?? { orders: 0, grossCents: 0 };
    p.orders += num(r.orders) ?? 0;
    p.grossCents += num(r.gross_cents) ?? 0;
    byProduct.set(k, p);
  }
  const usd = live.filter((r) => r.currency.toLowerCase() === "usd");
  const empty = rows.length === 0;
  const liveTotals = live.length
    ? { orders: sum(live, "orders"), grossCents: sum(live, "gross_cents"), refundCents: sum(live, "refund_cents"), feeCents: feeKnown ? live.reduce((a, r) => a + (num(r.fee_cents) ?? 0), 0) : null, netCents: null as number | null, currencies: [...new Set(live.map((r) => r.currency.toLowerCase()))], firstPaidOn: days[0] ?? null, lastPaidOn: days[days.length - 1] ?? null }
    : null;
  if (liveTotals && liveTotals.feeCents !== null) liveTotals.netCents = liveTotals.grossCents - liveTotals.refundCents - liveTotals.feeCents;
  return {
    live: liveTotals,
    testMode: { orders: sum(test, "orders") },
    products: [...byProduct].map(([productRef, p]) => ({ productRef, ...p })).sort((a, b) => b.grossCents - a.grossCents),
    lastVerifiedAt,
    milestone: {
      target: "First revenue milestone: $100 and 5 paying customers",
      paidOrders: liveTotals ? liveTotals.orders : null,
      grossUsdCents: liveTotals ? sum(usd, "gross_cents") - sum(usd, "refund_cents") : null,
      note: "Paid orders stand in for customers: the ledger keeps no buyer identity, so repeat buyers can't be told apart.",
    },
    missingReason: liveTotals ? null : empty ? "No payment has been synced into the Stripe-verified ledger yet. That is not proof of $0 revenue: the ledger holds only what the Stripe sales sync has copied." : "Only test-mode payments are in the ledger.",
  };
}

export interface RunDayRow { agent_id: string | null; day: string | Date; status: string; runs: string | number; cost_usd: string | number | null; input_tokens: string | number | null; output_tokens: string | number | null; last_at: string | Date | null }

export interface AgentRunTotals {
  agentId: string;
  days: number;
  runs: number;
  byStatus: Record<string, number>;
  costUsd: number | null;
  tokens: number | null;
  lastAt: string | null;
}

/** Run totals per agent over the window the server read (database runs, all paths that record to agent_runs). */
export function runTotalsFrom(rows: RunDayRow[], days: number): AgentRunTotals[] {
  const by = new Map<string, AgentRunTotals>();
  for (const r of rows) {
    const id = r.agent_id ?? "unknown";
    const t = by.get(id) ?? { agentId: id, days, runs: 0, byStatus: {}, costUsd: null, tokens: null, lastAt: null };
    const n = num(r.runs) ?? 0;
    t.runs += n;
    t.byStatus[r.status] = (t.byStatus[r.status] ?? 0) + n;
    const c = num(r.cost_usd);
    if (c !== null) t.costUsd = Math.round(((t.costUsd ?? 0) + c) * 10_000) / 10_000;
    const tk = (num(r.input_tokens) ?? 0) + (num(r.output_tokens) ?? 0);
    if (tk) t.tokens = (t.tokens ?? 0) + tk;
    const at = when(r.last_at);
    if (at && (!t.lastAt || at > t.lastAt)) t.lastAt = at;
    by.set(id, t);
  }
  return [...by.values()].sort((a, b) => b.runs - a.runs);
}

export interface DepartmentRow { department: string | null; completed: string | number | null; failed: string | number | null; blocked: string | number | null; revisions: string | number | null; retries: string | number | null; cost_usd: string | number | null; avg_seconds: string | number | null }
export const departmentsFrom = (rows: DepartmentRow[]) =>
  rows.map((r) => ({ department: r.department ?? "unassigned", completed: num(r.completed), failed: num(r.failed), blocked: num(r.blocked), revisions: num(r.revisions), retries: num(r.retries), costUsd: num(r.cost_usd), avgSeconds: num(r.avg_seconds) }));

export interface CompetencyFact {
  competencyId: string;
  version: string | null;
  target: number | null;
  level: number;
  label: string;
  because: string[];
  next: string | null;
  stale: boolean;
  assessments: { total: number; passed: number; independentlyGraded: number; ownerConfirmed: number };
  lastAssessedAt: string | null;
}

export interface AgentCompetencies {
  agentId: string;
  enrolled: boolean;
  competencies: CompetencyFact[];
}

// ---- intelligence reports (D1 Output Library + agent reports; metadata only) -------------------

export interface ReportRow { title: string; format: string; agent: string; workflow: string | null; approval: string; storage_state: string; verified_at: string | null; produced_at: string }
export interface AgentReportRow { agent: string; n: number; last_at: string }
export interface ReportsIntel {
  outputs: { title: string; format: string; agentId: string; workflow: string | null; approval: string; stored: boolean; verified: boolean; producedAt: string; evidence: string }[];
  agentReports: { agentId: string; count: number; lastAt: string }[];
  note: string;
}

/** Report metadata only: titles, owners, dates and proof state. Never the document body or summary. */
export function reportsFrom(rows: readonly ReportRow[], agentRows: readonly AgentReportRow[]): ReportsIntel {
  return {
    outputs: rows.map((r) => ({
      title: r.title,
      format: r.format,
      agentId: r.agent,
      workflow: r.workflow,
      approval: r.approval,
      stored: r.storage_state === "stored",
      verified: Boolean(r.verified_at),
      producedAt: r.produced_at,
      evidence: r.verified_at ? "independently_verified" : "self_reported",
    })),
    agentReports: agentRows.map((a) => ({ agentId: a.agent, count: Number(a.n), lastAt: a.last_at })),
    note: "Metadata only. Report bodies and summaries stay in Atlas; open them in Library.",
  };
}

/** Live findings for the gaps list: catalog drift, failing checks and sources that did not answer. */
export function liveGaps(wh: WorkflowHealth | undefined, sh: SystemHealth | undefined, catalog: readonly WorkflowFact[], unavailable: readonly { sourceId: string; reason: string }[]): { id: string; severity: "high" | "medium" | "low"; title: string; detail: string; source: string }[] {
  const out: { id: string; severity: "high" | "medium" | "low"; title: string; detail: string; source: string }[] = [];
  if (wh) for (const d of workflowDiscrepancies(wh, catalog)) out.push({ id: `live:n8n:${d.kind}:${d.entity}`, severity: d.severity, title: `${d.entity}: ${d.kind.replace(/_/g, " ")}`, detail: `Expected ${d.expected}; observed ${d.observed}.`, source: "n8n (live) vs catalog" });
  if (sh) for (const c of sh.checks) if (c.state !== "ok") out.push({ id: `live:health:${c.id}`, severity: c.state === "down" || c.state === "error" ? "high" : "medium", title: `${c.label} is ${c.state}`, detail: c.detail, source: "health report (live)" });
  for (const u of unavailable) out.push({ id: `live:unavailable:${u.sourceId}`, severity: "low", title: `${u.sourceId} did not answer`, detail: u.reason, source: "bridge" });
  return out;
}
