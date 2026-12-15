// GET reports/agents: per-agent counts for the Data Intelligence Center's daily agent self-reports
// (n8n "Data Intelligence · Agent Self-Reports", docs/agent-self-reports.md). Counts only: no run
// summaries, errors, inputs or memory content ever leave here (memory is counted by verification and kind), so the key that reads it needs no
// areas or tables. Each row is keyed by the catalog agent it belongs to: an agent key's runs count
// for the catalog entry its policy names (task-writer -> atlas-task-writer); a run recorded under a
// catalog id counts for that id.
// Work counts (Workforce Intelligence, Khaneil 2026-12-05) come from the mission tables (migration 0005):
// tasks an agent was assigned and their states, deliverables it produced (verified or not, dry runs left
// out), and work linked to a goal. Pending approvals come from its runs. Counts only, like the rest.
// Intelligence Reports (Khaneil, 2026-12-15) also list each agent's newest deliverables by identifier only
// (mission code, deliverable key, format, verified, goal area and priority), so a report can say which
// mission and which kind of goal a piece of work served. Still no titles, summaries or memory content.

import { commercePaymentsReady } from "./commercePayments";
import type { Db } from "./db";
import { AGENT_POLICIES } from "./policy";

export interface AgentReportRow {
  catalogId: string;
  runs: number;
  succeeded: number;
  failed: number;
  running: number;
  lastRunAt: string | null;
  lastFailureAt: string | null;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  memoryItems: number;
  /** Of memoryItems: verified by Khaneil, waiting to be checked, and verified procedures (trusted methods). */
  memoryVerified: number;
  memoryToCheck: number;
  memoryProcedures: number;
  memoryLessons: number;
  memoryUpdatedAt: string | null;
  feedback: number;
  feedbackPassed: number;
  /** Runs linked to a goal in the window. */
  goalRuns: number;
  /** Mission tasks assigned to the agent in the window, and their states now. */
  tasksAssigned: number;
  tasksCompleted: number;
  tasksFailed: number;
  tasksBlocked: number;
  tasksAwaitingApproval: number;
  /** Of tasksAssigned: tasks whose mission serves a goal. */
  goalTasks: number;
  /** Mission deliverables from its tasks in the window (not dry runs), and how many were verified. */
  deliverables: number;
  deliverablesVerified: number;
  /** Approvals its runs asked for that are still pending (any age). */
  approvalsPending: number;
  /** Newest deliverables (at most DELIVERABLE_ITEMS), identifiers only; empty without the mission tables. */
  recentDeliverables: DeliverableRef[];
}

/** One deliverable by identifier: never its title, summary or evidence text. */
export interface DeliverableRef {
  mission: string;
  missionState: string;
  key: string;
  version: number;
  format: string;
  verified: boolean;
  createdAt: string | null;
  /** The goal its mission serves: area and priority only (goal wording stays private). Null when none. */
  goalArea: string | null;
  goalPriority: string | null;
  goalStatus: string | null;
}

/** Most deliverables listed per agent. */
export const DELIVERABLE_ITEMS = 8;

/** How many days of runs the counts cover. */
export const REPORT_WINDOW_DAYS = 30;

const catalogOf = (agentId: string) => AGENT_POLICIES[agentId]?.catalogId ?? agentId;
const iso = (v: unknown) => (v == null ? null : new Date(v as string).toISOString());

/** Are the mission tables there (migration 0005)? Without them work counts are unknown, never zero. */
export async function missionsReady(db: Db): Promise<boolean> {
  const [row] = await db.query<{ ok: boolean }>("SELECT to_regclass('atlas.mission_tasks') IS NOT NULL AS ok");
  return !!row?.ok;
}

/**
 * Organization-level verified sales for the report window, from the Stripe-verified ledger (migration 0018).
 * Counts and amounts only, never buyer details. null when the ledger table isn't there: unknown, never zero.
 */
export interface CommerceSummary {
  ledger: true; rowsEver: number; liveOrders: number; netCents: number; currencies: string[]; lastPaidOn: string | null; windowDays: number;
}

// The site's postgres.js client runs with fetch_types off, so arrays come back as text ("{usd}").
// Plain text only here: the currency list is joined in SQL and split in code.
export async function commerceSummary(db: Db, days = REPORT_WINDOW_DAYS): Promise<CommerceSummary | null> {
  if (!(await commercePaymentsReady(db))) return null;
  const [x] = await db.query<Record<string, unknown>>(
    `SELECT (SELECT count(*)::int FROM atlas.commerce_payments) AS rows_ever,
            count(*) FILTER (WHERE gross_cents > refund_cents)::int AS live_orders,
            coalesce(sum(gross_cents - refund_cents), 0)::bigint AS net_cents,
            coalesce(string_agg(DISTINCT currency, ','), '') AS currencies,
            (SELECT to_char(max(paid_on), 'YYYY-MM-DD') FROM atlas.commerce_payments WHERE livemode) AS last_paid_on
       FROM atlas.commerce_payments WHERE livemode AND paid_on > (now() - make_interval(days => $1))::date`,
    [days],
  );
  return { ledger: true, rowsEver: Number(x?.rows_ever ?? 0), liveOrders: Number(x?.live_orders ?? 0), netCents: Number(x?.net_cents ?? 0),
    currencies: String(x?.currencies ?? "").split(',').filter(Boolean).sort(), lastPaidOn: x?.last_paid_on == null ? null : String(x.last_paid_on), windowDays: days };
}

export async function agentReports(db: Db, memoryReady: boolean, workReady = false): Promise<{ windowDays: number; workRecorded: boolean; commerce: CommerceSummary | null; agents: AgentReportRow[] }> {
  const runs = await db.query<Record<string, unknown>>(
    `SELECT agent_id, count(*)::int AS runs,
            count(*) FILTER (WHERE status = 'succeeded')::int AS succeeded,
            count(*) FILTER (WHERE status = 'failed')::int AS failed,
            count(*) FILTER (WHERE status IN ('queued', 'running'))::int AS running,
            max(started_at) AS last_run, max(started_at) FILTER (WHERE status = 'failed') AS last_failure,
            coalesce(sum(input_tokens), 0)::bigint AS input_tokens, coalesce(sum(output_tokens), 0)::bigint AS output_tokens,
            coalesce(sum(cost_usd), 0)::float8 AS cost,
            count(*) FILTER (WHERE goal_id IS NOT NULL)::int AS goal_runs
       FROM atlas.agent_runs WHERE started_at > now() - make_interval(days => $1) GROUP BY agent_id`,
    [REPORT_WINDOW_DAYS],
  );
  const memory = memoryReady
    ? await db.query<Record<string, unknown>>(`SELECT agent_id, count(*)::int AS n,
              count(*) FILTER (WHERE verification = 'verified')::int AS verified,
              count(*) FILTER (WHERE verification = 'unverified')::int AS to_check,
              count(*) FILTER (WHERE kind = 'procedure' AND verification = 'verified')::int AS procedures,
              count(*) FILTER (WHERE kind = 'lesson')::int AS lessons,
              max(updated_at) AS updated
         FROM atlas.memory_items WHERE agent_id IS NOT NULL AND retired_at IS NULL AND (expires_at IS NULL OR expires_at > now()) GROUP BY agent_id`)
    : [];
  const feedback = memoryReady
    ? await db.query<Record<string, unknown>>("SELECT agent_id, count(*)::int AS n, count(*) FILTER (WHERE verdict = 'passed')::int AS passed FROM atlas.run_feedback WHERE created_at > now() - make_interval(days => $1) GROUP BY agent_id", [REPORT_WINDOW_DAYS])
    : [];
  const tasks = workReady
    ? await db.query<Record<string, unknown>>(
        `SELECT t.agent_id, count(*)::int AS n,
                count(*) FILTER (WHERE t.state = 'completed')::int AS completed,
                count(*) FILTER (WHERE t.state = 'failed')::int AS failed,
                count(*) FILTER (WHERE t.state = 'blocked')::int AS blocked,
                count(*) FILTER (WHERE t.state = 'awaiting_approval')::int AS awaiting,
                count(*) FILTER (WHERE m.goal_id IS NOT NULL)::int AS goal_tasks
           FROM atlas.mission_tasks t JOIN atlas.missions m ON m.id = t.mission_id
          WHERE t.created_at > now() - make_interval(days => $1) AND t.agent_id <> 'owner' GROUP BY t.agent_id`,
        [REPORT_WINDOW_DAYS],
      )
    : [];
  const delivered = workReady
    ? await db.query<Record<string, unknown>>(
        `SELECT t.agent_id, count(*)::int AS n, count(*) FILTER (WHERE d.verified)::int AS verified
           FROM atlas.mission_deliverables d JOIN atlas.mission_tasks t ON t.id = d.task_id
          WHERE NOT d.dry_run AND d.created_at > now() - make_interval(days => $1) GROUP BY t.agent_id`,
        [REPORT_WINDOW_DAYS],
      )
    : [];
  const recent = workReady
    ? await db.query<Record<string, unknown>>(
        `SELECT * FROM (
           SELECT t.agent_id, m.code AS mission, m.state AS mission_state, d.deliverable_key AS key, d.version, d.format, d.verified, d.created_at,
                  g.area AS goal_area, g.priority AS goal_priority, g.status AS goal_status,
                  row_number() OVER (PARTITION BY t.agent_id ORDER BY d.created_at DESC, d.id) AS n
             FROM atlas.mission_deliverables d JOIN atlas.mission_tasks t ON t.id = d.task_id JOIN atlas.missions m ON m.id = d.mission_id
             LEFT JOIN atlas.goals g ON g.id = m.goal_id
            WHERE NOT d.dry_run AND d.created_at > now() - make_interval(days => $1)) x
          WHERE n <= $2 ORDER BY agent_id, created_at DESC`,
        [REPORT_WINDOW_DAYS, DELIVERABLE_ITEMS],
      )
    : [];
  const pending = await db.query<Record<string, unknown>>(
    "SELECT r.agent_id, count(*)::int AS n FROM atlas.approvals a JOIN atlas.agent_runs r ON r.id = a.run_id WHERE a.status = 'pending' GROUP BY r.agent_id",
  );
  const rows = new Map<string, AgentReportRow>();
  const row = (agentId: string) => {
    const id = catalogOf(String(agentId));
    let r = rows.get(id);
    if (!r) rows.set(id, (r = { catalogId: id, runs: 0, succeeded: 0, failed: 0, running: 0, lastRunAt: null, lastFailureAt: null, inputTokens: 0, outputTokens: 0, costUsd: 0, memoryItems: 0, memoryVerified: 0, memoryToCheck: 0, memoryProcedures: 0, memoryLessons: 0, memoryUpdatedAt: null, feedback: 0, feedbackPassed: 0, goalRuns: 0, tasksAssigned: 0, tasksCompleted: 0, tasksFailed: 0, tasksBlocked: 0, tasksAwaitingApproval: 0, goalTasks: 0, deliverables: 0, deliverablesVerified: 0, approvalsPending: 0, recentDeliverables: [] }));
    return r;
  };
  const later = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b);
  for (const x of runs) {
    const r = row(x.agent_id as string);
    r.runs += Number(x.runs); r.succeeded += Number(x.succeeded); r.failed += Number(x.failed); r.running += Number(x.running);
    r.lastRunAt = later(r.lastRunAt, iso(x.last_run)); r.lastFailureAt = later(r.lastFailureAt, iso(x.last_failure));
    r.inputTokens += Number(x.input_tokens); r.outputTokens += Number(x.output_tokens);
    r.costUsd = Math.round((r.costUsd + Number(x.cost)) * 10000) / 10000;
    r.goalRuns += Number(x.goal_runs ?? 0);
  }
  for (const x of memory) {
    const r = row(x.agent_id as string);
    r.memoryItems += Number(x.n); r.memoryVerified += Number(x.verified ?? 0); r.memoryToCheck += Number(x.to_check ?? 0);
    r.memoryProcedures += Number(x.procedures ?? 0); r.memoryLessons += Number(x.lessons ?? 0); r.memoryUpdatedAt = later(r.memoryUpdatedAt, iso(x.updated));
  }
  for (const x of feedback) { const r = row(x.agent_id as string); r.feedback += Number(x.n); r.feedbackPassed += Number(x.passed); }
  for (const x of tasks) {
    const r = row(x.agent_id as string);
    r.tasksAssigned += Number(x.n); r.tasksCompleted += Number(x.completed); r.tasksFailed += Number(x.failed); r.tasksBlocked += Number(x.blocked);
    r.tasksAwaitingApproval += Number(x.awaiting); r.goalTasks += Number(x.goal_tasks);
  }
  for (const x of delivered) { const r = row(x.agent_id as string); r.deliverables += Number(x.n); r.deliverablesVerified += Number(x.verified); }
  for (const x of pending) row(x.agent_id as string).approvalsPending += Number(x.n);
  const text = (v: unknown) => (v == null ? null : String(v));
  for (const x of recent) {
    const r = row(x.agent_id as string);
    if (r.recentDeliverables.length >= DELIVERABLE_ITEMS) continue;
    r.recentDeliverables.push({ mission: String(x.mission), missionState: String(x.mission_state), key: String(x.key), version: Number(x.version), format: String(x.format), verified: x.verified === true,
      createdAt: iso(x.created_at), goalArea: text(x.goal_area), goalPriority: text(x.goal_priority), goalStatus: text(x.goal_status) });
  }
  const commerce = await commerceSummary(db);
  return { windowDays: REPORT_WINDOW_DAYS, workRecorded: workReady, commerce, agents: [...rows.values()].sort((a, b) => a.catalogId.localeCompare(b.catalogId)) };
}
