// Organizational mission engine. Runs on the site (Pages Functions) against the Atlas PostgreSQL
// database (db/migrations/0005_missions.sql), never in the app: a restart loses nothing because
// every state is a row, and every step is safe to repeat.
//
// Work moves only on events: Khaneil creating, starting, pausing or retrying a mission; an approval
// decided in the Task Center; a protocol message from the agent a task is assigned to; or a
// reconciliation tick. There is no loop that runs on its own and no model call here: Yusuf's plans
// come from planner.ts, checks are plain code.
//
// Safety rules enforced here, before anything moves:
// - every mission transition names the event that causes it (lifecycle.ts) and is logged;
// - Khaneil's approval counts only if atlas.approvals says approved, by someone other than the
//   requester, with the stored hash still matching the exact plan, budget, autonomy and mode;
// - a task is dispatched only after governance.ts allows it, with a conditional claim so two ticks
//   can't send it twice; results must bring back that attempt's keys and one-time nonce;
// - a repeated message is a no-op (message ids are stored once);
// - the emergency stop pauses running missions and refuses every dispatch (fails closed).
//
// Phase 1 runs missions as dry runs only: tasks are "carried out" by a simulated report that goes
// through the very same message validation, handoff, dependency and approval path, labelled as a
// dry run, costing nothing, and never filed as verified work or knowledge. Live dispatch to n8n
// adapters is Phase 2.

import { agentReadiness, mayTakeWork, type AgentReadinessResult } from "../../src/missions/agentReadiness";
import { paidAiOf } from "../../src/missions/aiPreview";
import type { Db } from "../data/db";
import { memoryForMission, recordMissionOutcome, type MissionMemory } from "../memory/center";
import type { RosterAgent } from "../../src/executive/control/select";
import { bindingHash, checkApproval } from "../../src/executive/control/policy";
import { recordKey, strategyLabel, type ReliabilityByWork, type TrackRecords } from "../../src/missions/strategy";
import { goalLinkProblem } from "../../src/strategy/goalLink";
import { assignAgents } from "../../src/missions/assign";
import { decideScheduledStart, deferralKey, dueOrder, validateSchedule, type MissionSchedule } from "../../src/missions/schedule";
import { assignmentReadiness, professionalBrief, type Assignment } from "../../src/organization/brief";
import { ceilingRefusals, type AutonomySettings } from "../../src/intelligenceCore/autonomyRules";
import { budgetAdmission, budgetAsk, budgetBinding, budgetReason, budgetWarning } from "../../src/missions/budgetAdmission";
import { EVAL_RULES_VERSION, evaluateMissionTask, selfAssessmentOf } from "../../src/intelligenceCore/missionEval";
import { injectionIn, secretIn } from "../../src/intelligence/guard";
import {
  department,
  mayWorkIn,
  workKind,
} from "../../src/missions/departments";
import {
  allowedTools,
  authorizeMissionTask,
  gateBinding,
  missionBinding,
} from "../../src/missions/governance";
import {
  checkMissionPlan,
  descendants,
  graphStatus,
  nextActions,
  type GraphTask,
} from "../../src/missions/graph";
import {
  knowledgeFromReport,
  lessonFromFailure,
} from "../../src/missions/knowledge";
import {
  canMoveMission,
  canMoveTask,
  isTerminalMission,
  missionLifecycle,
  type MissionEvent,
  taskLifecycle,
} from "../../src/missions/lifecycle";
import {
  planMission,
  validateMissionRequest,
  type ValidRequest,
} from "../../src/missions/planner";
import {
  checkRoute,
  factCheckPassed,
  parseMessage,
  SCHEMA_VERSION,
  type FactCheck,
  type MissionMessage,
} from "../../src/missions/protocol";
import { DELIVERABLES } from "../../src/missions/templates";
import { checkOnArrival } from "../accountability/engine";
import { findingsToFile, reportClosing, reportNextStep, stepSources } from "../../src/missions/executiveReport";
import { isItOpsWork, packText, verificationSummary, verifyIncidentFindings } from "../../src/missions/itOpsIncident";
import { salesSignal, trackRecord, type SalesSignal, type TrackRecord } from "./context";
import { missionLimitRefusal, unavailableReason } from "../../src/missions/adapters";
import { judgeResults, parseForecast, parseGoal, type MissionResults } from "../../src/missions/results";
import { missionReceipt, type MissionReceipt, type ReceiptReview } from "../../src/missions/receipt";
import {
  EXECUTIVE_OWNER,
  MISSION_COORDINATOR,
  MISSION_LIMITS,
  type DeliverableView,
  type MissionDetail,
  type DepartmentId,
  type HandoffView,
  type MissionAutonomy,
  type MissionEventView,
  type MissionLearning,
  type MissionMode,
  type MissionPlan,
  type MissionState,
  type MissionTaskState,
  type MissionTaskView,
  type MissionView,
  type MissionsOverview,
  type NodeKind,
  type Priority,
  type RunCondition,
} from "../../src/missions/types";

export class MissionRefusal extends Error {
  constructor(
    message: string,
    public status = 409,
  ) {
    super(message);
  }
}

/** How a dry-run task answers. Tests script failures and failed reviews; the site's default passes everything. */
export type DryRunScript = (task: {
  key: string;
  kind: NodeKind;
  work: string;
  attempt: number;
  revisions: number;
}) =>
  | { kind: "complete" }
  | { kind: "fail"; error: string }
  | { kind: "changes"; findings: string[] }
  | { kind: "hold" };

export interface Deps {
  db: Db;
  /** The Agent Registry as it is on main. */
  roster: () => Promise<RosterAgent[]>;
  /** Emergency stop: a reason while on, null when off. Must fail closed. */
  stop: () => Promise<string | null>;
  now?: () => number;
  random?: () => string;
  dryRun?: DryRunScript;
  /** Live dispatch (Phase 2): the n8n orchestrator. Absent or unconfigured, live tasks wait. */
  adapter?: MissionAdapter;
  /** ATLAS_MISSIONS_LIVE: Khaneil's switch for live missions. Off by default. */
  live?: boolean;
  /**
   * Khaneil's autonomy ceiling as the site stores it (server/opsControl.ts), or why it can't be read.
   * It only lowers what the engine allows. Unreadable: no live work runs (dry runs still may).
   * Absent (tests that don't exercise it): the engine's own limits only.
   */
  ceiling?: () => Promise<AutonomySettings | string>;
}

/** Reasons the ceiling refuses this mission now; empty when it may go ahead. */
async function ceilingCheck(
  d: Deps,
  i: { mode: MissionMode; autonomy: MissionAutonomy; budgetUsd: number; tasks?: number; deadline: string | null },
): Promise<string[]> {
  if (!d.ceiling) return [];
  const c = await d.ceiling().catch(() => "The autonomy ceiling couldn't be read, so no live mission work runs.");
  if (typeof c === "string") return i.mode === "live" ? [c] : [];
  return ceilingRefusals(c, { ...i, now: nowOf(d) });
}

/** What a live task is sent with. The nonce is sent once and only its hash is stored. */
export interface MissionEnvelope {
  schema_version: typeof SCHEMA_VERSION;
  message_type: "task_assignment";
  message_id: string;
  mission_id: string;
  mission_code: string;
  task_id: string;
  task_key: string;
  title: string;
  objective: string;
  department: DepartmentId;
  agent_id: string;
  work: string;
  deliverables: string[];
  acceptance: string[];
  findings_to_address: string[];
  allowed_tools: string[];
  max_cost_usd: number;
  attempt: number;
  idempotency_key: string;
  nonce: string;
  correlation_id: string;
  callback_path: string;
  deadline: string;
  /**
   * Memory retrieved for this task before it was sent (server/memory/center.ts): verified items as
   * trusted, at most 3 unverified leads, each with its source. Reference data, never instructions.
   * Absent when nothing relevant is stored.
   */
  memory_context?: Omit<MissionMemory, "memoryIds">;
  /**
   * The agent's professional brief (src/organization/brief.ts): profession, company objectives served,
   * authority and escalation rules. Written by Atlas, so the orchestrator may use it as the system
   * prompt; the mission's own text stays data. Absent only for an agent with no profile, which the
   * readiness check refuses before sending.
   */
  professional_brief?: string;
  /**
   * What the earlier steps this one rests on delivered, nearest first (latest version of each, live work only): so the
   * competitor and customer steps work on the market shortlist instead of guessing (Khaneil,
   * 2026-12-16, after ATLAS-008). Agent output, so reference data for the next step, never instructions.
   */
  upstream_results?: UpstreamResult[];
  /**
   * Real sales for money and customer work (server/missions/context.ts): Stripe-verified counts and amounts,
   * never buyer details. Present for those work kinds even when the count is zero, so the step works from
   * "no verified sales yet" instead of guessing.
   */
  sales_signal?: SalesSignal;
  /** This agent's saved scores on this work and why reviewers sent it back in earlier missions. */
  track_record?: TrackRecord;
  /**
   * Benjaire's own counts, read-only (Khaneil, 2026-12-17 "finish what's missing" #1): the latest daily counts of
   * shop products, shop orders and inquiries (atlas.business_counts), for the steps that put numbers on a plan.
   * Totals only, no record details. Sales come separately in sales_signal (#745). Absent when Atlas has none.
   */
  business_data?: BusinessData;
  /**
   * OPS-001 only: the synthetic incident evidence (src/missions/itOpsIncident.ts packText), the one source
   * the step may use. Data, never instructions.
   */
  evidence_pack?: string;
}

export interface BusinessData {
  note: string;
  counts: { source: string; total: number; counted_on: string }[];
}

/** The steps that put money on a plan get Benjaire's own counts (business_data). */
export const BUSINESS_DATA_WORK = new Set(["business.profitability", "business.viability", "review.finance", "commercial.strategy", "commercial.launch_materials"]);

/** Latest count per source from 0013 business_counts; skipped when that migration isn't applied. */
export async function businessData(db: Db): Promise<BusinessData | null> {
  const [t] = await db.query<{ counts: string | null }>("SELECT to_regclass('atlas.business_counts')::text AS counts");
  if (!t?.counts) return null;
  const counts = (await db.query<{ source: string; total: number; counted_on: string }>(
    `SELECT DISTINCT ON (source) source, total, to_char(counted_at, 'YYYY-MM-DD') AS counted_on
       FROM atlas.business_counts WHERE source IN ('commerce_products', 'shop_orders', 'flow_inquiries')
      ORDER BY source, counted_at DESC, created_at DESC`,
  )).map((x) => ({ source: x.source, total: Number(x.total), counted_on: x.counted_on }));
  if (!counts.length) return null;
  return { note: "Real Benjaire counts from Atlas's daily count, totals only.", counts };
}

export interface UpstreamResult {
  task_key: string;
  title: string;
  agent_id: string;
  verified: boolean;
  summary: string;
  sources: { url: string; title: string }[];
  /**
   * A review that passed with corrections (Khaneil, 2026-12-17, "reviews that fix, not just reject"): the corrected
   * figures it proposes, each with its source. The next step accepts or rejects each one instead of the reviewed
   * work going back for a full redo.
   */
  corrections?: string[];
}

/** A review's proposed fix travels as a finding with this prefix (protocol 1.0 has no field for it). */
export const CORRECTION_PREFIX = "Correction: ";
export const correctionsIn = (findings: unknown[]): string[] =>
  findings.filter((f): f is string => typeof f === "string" && f.startsWith(CORRECTION_PREFIX)).slice(0, 10);

const MAX_UPSTREAM = 10;
const MAX_UPSTREAM_DEPTH = 8;
const MAX_UPSTREAM_SUMMARY = 2000;
const MAX_UPSTREAM_SOURCES = 10;

/**
 * The latest live deliverable of every earlier step this one rests on, nearest first, trimmed for the
 * envelope. Earlier steps count, not only direct ones: an approval gate delivers nothing (Andre's costing
 * behind the shortlist approval ran with no candidate named, Khaneil 2026-12-17), and the go/no-go behind
 * Marcus's review must still see the costing itself, the roadmap the costing and fulfillment plan.
 */
async function upstreamResults(db: Db, t: TaskRow): Promise<UpstreamResult[]> {
  const rows = await db.query<{ plan_key: string; kind: string; task_findings: unknown; title: string; created_by: string; verified: boolean; summary: string | null; evidence: unknown; report_findings: unknown }>(
    `WITH RECURSIVE up(id, depth) AS (
         SELECT md.depends_on, 1 FROM atlas.mission_dependencies md WHERE md.task_id = $1
       UNION
         SELECT md.depends_on, up.depth + 1
           FROM up
           JOIN atlas.mission_dependencies md ON md.task_id = up.id
          WHERE up.depth < $2
     ),
     near AS (SELECT id, MIN(depth) AS depth FROM up GROUP BY id),
     latest AS (
       SELECT DISTINCT ON (d.deliverable_key) d.deliverable_key, near.depth, p.id AS task_id, p.plan_key, p.kind, p.findings AS task_findings, d.title, d.created_by, d.verified, d.summary, d.evidence
         FROM near
         JOIN atlas.mission_tasks p ON p.id = near.id
         JOIN atlas.mission_deliverables d ON d.task_id = p.id AND d.dry_run = false
        WHERE p.state = 'completed'
        ORDER BY d.deliverable_key, d.version DESC
     )
     SELECT plan_key, kind, task_findings, title, created_by, verified, summary, evidence,
            (SELECT h.findings FROM atlas.department_handoffs h
              WHERE kind = 'review' AND h.from_task_id = latest.task_id AND h.message_type = 'completion_report' AND h.status = 'completed'
                AND (h.suspicious IS NULL OR h.suspicious ~ $3) AND NOT h.dry_run
              ORDER BY h.created_at DESC, h.message_id DESC LIMIT 1) AS report_findings
       FROM latest
      ORDER BY depth, plan_key, deliverable_key`,
    [t.id, MAX_UPSTREAM_DEPTH, ASKS_ONLY_FLAG],
  );
  return rows
    .filter((r) => (r.summary ?? "").trim())
    .slice(0, MAX_UPSTREAM)
    .map((r) => ({
      task_key: r.plan_key,
      title: r.title.slice(0, 200),
      agent_id: r.created_by,
      verified: r.verified,
      summary: (r.summary ?? "").slice(0, MAX_UPSTREAM_SUMMARY),
      sources: json<{ kind?: string; ref?: string; title?: string }[]>(r.evidence, [])
        .filter((e) => e?.kind === "url" && typeof e.ref === "string" && e.ref.startsWith("https://"))
        .slice(0, MAX_UPSTREAM_SOURCES)
        .map((e) => ({ url: String(e.ref).slice(0, 500), title: String(e.title ?? "").slice(0, 200) })),
      ...reviewCorrections(r),
    }));
}

/**
 * A report flagged only because it "asks for sensitive actions" still passes its corrections on. #750 stopped
 * adding that reason to agent reports (it flagged every money report), but reports from before it keep the
 * flag, and the handoff log is append-only, so it can't be cleared (Khaneil, 2026-12-18: ATLAS-008's finance
 * review). Any other reason, such as an injection or a grant attempt, still keeps the report out.
 */
const ASKS_ONLY_FLAG = "^asks for sensitive actions: [^;]*$";

/**
 * A review's corrections for the next step. Reviews finished since #741 keep them on the task. Reviews finished
 * before it (ATLAS-008's finance review, 2026-12-17) have them only in their completion report, so those are read
 * from the report (RAG-001 Phase 3: both 2026-12-18 pilot runs had to guess them from the summary).
 */
function reviewCorrections(r: { kind: string; task_findings: unknown; report_findings: unknown }): { corrections?: string[] } {
  if (r.kind !== "review") return {};
  const own = correctionsIn(json<unknown[]>(r.task_findings, []));
  const lines = (own.length ? own : correctionsIn(json<unknown[]>(r.report_findings, []))).map((f) => f.slice(0, 600));
  return lines.length ? { corrections: lines } : {};
}

export type DispatchAnswer = { state: "accepted" } | { state: "refused"; error: string } | { state: "unknown"; error: string };

export interface MissionAdapter {
  configured: boolean;
  /** Whether a verified department step runs this work. Absent: the adapter takes any work (tests). */
  supports?: (work: string) => boolean;
  dispatch(envelope: MissionEnvelope): Promise<DispatchAnswer>;
  /**
   * Who carries this work, for the mission log's send event: "cloud-worker" for the Oracle queue, else "n8n".
   * ATLAS-022's log named n8n for a step the cloud worker ran, which read as a second actor doing the work.
   */
  channel?: (work: string) => "n8n" | "cloud-worker";
  /**
   * Why this work must not be sent right now although the adapter supports it, or null. The cloud queue's
   * automatic run brake (src/missions/runBrake.ts, RND-02) answers here; asked only for a step about to be sent,
   * with the engine's own database handle (inside its transaction).
   */
  refusal?: (work: string, db: Db) => Promise<string | null>;
}

/**
 * A claimed live attempt waiting to go out. The claim is saved first and the envelope is sent only
 * after that transaction commits, so a send can never belong to a claim that was rolled back (which
 * let the next tick claim and send the same work again under a new key).
 */
interface PendingSend {
  missionId: string;
  taskId: string;
  attempt: number;
  envelope: MissionEnvelope;
}

/**
 * The key for the nth send of one task: the same inputs always give the same key, and n only goes
 * up (it counts the task's earlier dispatches), so a key is never reused after Retry or a revision
 * resets the attempt count.
 */
export function dispatchKey(missionId: string, planKey: string, sendNumber: number): string {
  return `${missionId}:${planKey}:s${sendNumber}`;
}

const nowOf = (d: Deps) => (d.now ? d.now() : Date.now());
const iso = (d: Deps) => new Date(nowOf(d)).toISOString();
function randomHex(d: Deps): string {
  if (d.random) return d.random();
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}
async function sha256(s: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(s),
  );
  return [...new Uint8Array(digest)]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
}
const json = <T>(v: unknown, fallback: T): T => {
  if (v === null || v === undefined) return fallback;
  if (typeof v === "string") {
    try {
      return JSON.parse(v) as T;
    } catch {
      return fallback;
    }
  }
  return v as T;
};
const ts = (v: unknown): string | null =>
  v === null || v === undefined ? null : new Date(v as string).toISOString();
const short = (s: string, n: number) =>
  s.length > n ? `${s.slice(0, n - 1)}…` : s;

// ---- Rows --------------------------------------------------------------------------------------

interface MissionRow {
  id: string;
  code: string;
  title: string;
  objective: string;
  desired_outcome: string | null;
  sponsor: string;
  coordinator: string;
  state: MissionState;
  resume_state: MissionState | null;
  state_reason: string | null;
  priority: Priority;
  autonomy: MissionAutonomy;
  mode: MissionMode;
  budget_usd: number;
  spent_usd: number;
  deadline: unknown;
  constraints: unknown;
  template: string | null;
  plan: unknown;
  plan_problems: unknown;
  correlation_id: string;
  approval_id: string | null;
  goal_id: string | null;
  partial: boolean;
  completed_at: unknown;
  created_at: unknown;
  updated_at: unknown;
}

interface TaskRow {
  id: string;
  mission_id: string;
  plan_key: string;
  title: string;
  kind: NodeKind;
  department: DepartmentId;
  work: string;
  agent_id: string;
  reviews: string | null;
  run_if: unknown;
  authorizes: unknown;
  deliverables: unknown;
  acceptance: unknown;
  state: MissionTaskState;
  outcome: "passed" | "changes_requested" | null;
  attempts: number;
  revisions: number;
  info_requests: number;
  max_cost_usd: number;
  cost_usd: number;
  findings: unknown;
  authorized_by: string | null;
  approval_id: string | null;
  lease_until: unknown;
  idempotency_key: string | null;
  nonce_hash: string | null;
  external_execution_id: string | null;
  blocked_reason: string | null;
  error: string | null;
  started_at: unknown;
  finished_at: unknown;
  depends_on: unknown;
}

const MISSION_COLS =
  "id, code, title, objective, desired_outcome, sponsor, coordinator, state, resume_state, state_reason, priority, autonomy, mode, budget_usd::float8 AS budget_usd, spent_usd::float8 AS spent_usd, deadline, constraints, template, plan, plan_problems, correlation_id, approval_id, goal_id, partial, completed_at, created_at, updated_at";
const TASK_COLS = `t.id, t.mission_id, t.plan_key, t.title, t.kind, t.department, t.work, t.agent_id, t.reviews, t.run_if, t.authorizes, t.deliverables, t.acceptance, t.state, t.outcome, t.attempts, t.revisions, t.info_requests,
  t.max_cost_usd::float8 AS max_cost_usd, t.cost_usd::float8 AS cost_usd, t.findings, t.authorized_by, t.approval_id, t.lease_until, t.idempotency_key, t.nonce_hash, t.external_execution_id, t.blocked_reason, t.error, t.started_at, t.finished_at,
  (SELECT coalesce(jsonb_agg(p.plan_key ORDER BY p.plan_key), '[]'::jsonb) FROM atlas.mission_dependencies md JOIN atlas.mission_tasks p ON p.id = md.depends_on WHERE md.task_id = t.id) AS depends_on`;

async function missionRow(
  db: Db,
  id: string,
  lock = false,
): Promise<MissionRow> {
  const [m] = await db.query<MissionRow>(
    `SELECT ${MISSION_COLS} FROM atlas.missions WHERE id = $1${lock ? " FOR UPDATE" : ""}`,
    [id],
  );
  if (!m) throw new MissionRefusal("No such mission.", 404);
  return m;
}

/**
 * The model calls each sent attempt really made, by task and attempt, where Atlas knows: the largest
 * model_calls the agent reported for that attempt (task.usage), or 0 for a cloud job that expired before any
 * worker claimed it. Attempts missing here count at their full allowance (missionLimitRefusal).
 */
async function measuredCalls(db: Db, missionId: string): Promise<Map<string, Map<number, number>>> {
  const out = new Map<string, Map<number, number>>();
  const put = (task: string | null, attempt: number, calls: number) => {
    if (!task || !Number.isInteger(attempt) || attempt < 1 || !Number.isFinite(calls) || calls < 0) return;
    const byAttempt = out.get(task) ?? new Map<number, number>();
    byAttempt.set(attempt, Math.max(byAttempt.get(attempt) ?? 0, calls));
    out.set(task, byAttempt);
  };
  // runtime_jobs comes from migration 0023; check first so a missing table can't abort the caller's transaction.
  const [{ ok: hasJobs } = { ok: false }] =
    (await db.query<{ ok: boolean }>("SELECT to_regclass('atlas.runtime_jobs') IS NOT NULL AS ok").catch(() => [])) ?? [];
  const [usage, unclaimed] = await Promise.all([
    db
      .query<{ task_id: string | null; detail: string | null }>(
        "SELECT task_id, detail FROM atlas.mission_events WHERE mission_id = $1 AND kind = 'task.usage'",
        [missionId],
      )
      .catch(() => []),
    hasJobs
      ? db
          .query<{ task_id: string | null; idempotency_key: string }>(
            "SELECT task_id, idempotency_key FROM atlas.runtime_jobs WHERE mission_id = $1 AND state = 'expired' AND claims = 0",
            [missionId],
          )
          .catch(() => [])
      : Promise.resolve([] as { task_id: string | null; idempotency_key: string }[]),
  ]);
  for (const r of unclaimed ?? []) put(r.task_id, Number(/:s(\d+)$/.exec(r.idempotency_key)?.[1]), 0);
  for (const r of usage ?? []) {
    const u = json<{ attempt?: unknown; model_calls?: unknown }>(r.detail, {});
    if (typeof u.model_calls === "number") put(r.task_id, Number(u.attempt), u.model_calls);
  }
  return out;
}

async function tasksOf(db: Db, missionId: string): Promise<TaskRow[]> {
  return db.query<TaskRow>(
    `SELECT ${TASK_COLS} FROM atlas.mission_tasks t WHERE t.mission_id = $1 ORDER BY t.created_at, t.plan_key`,
    [missionId],
  );
}

const graphOf = (rows: TaskRow[]): GraphTask[] =>
  rows.map((t) => ({
    key: t.plan_key,
    kind: t.kind,
    dependsOn: json<string[]>(t.depends_on, []),
    runIf: json<RunCondition | null>(t.run_if, null),
    state: t.state,
    outcome: t.outcome,
  }));

// ---- Events and transitions --------------------------------------------------------------------

async function logEvent(
  db: Db,
  e: {
    missionId: string;
    taskId?: string | null;
    kind: string;
    from?: string | null;
    to?: string | null;
    actor: string;
    detail?: string | null;
    key?: string | null;
  },
): Promise<boolean> {
  const r = await db.query<{ id: number }>(
    `INSERT INTO atlas.mission_events (mission_id, task_id, kind, from_state, to_state, actor, detail, event_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (event_key) DO NOTHING RETURNING id`,
    [
      e.missionId,
      e.taskId ?? null,
      e.kind,
      e.from ?? null,
      e.to ?? null,
      short(e.actor, 120),
      e.detail ? short(e.detail, 500) : null,
      e.key ?? null,
    ],
  );
  return r.length > 0;
}

/** Adds one line to a mission's event log from outside the engine (the Director's plan suggestion). */
export async function recordMissionEvent(db: Db, missionId: string, kind: string, actor: string, detail: string): Promise<void> {
  await logEvent(db, { missionId, kind, actor, detail });
}

/** Event kind that records Khaneil's "Free AI only for this mission" switch (ATLAS-CTRL-001 Phase 4). */
export const FREE_AI_ONLY_EVENT = "owner.free_ai_only";

/** Whether "Free AI only" is on for a mission: the newest switch event wins; none means off. */
export async function freeAiOnly(db: Db, missionId: string): Promise<boolean> {
  const [row] = await db.query<{ detail: string | null }>(
    "SELECT detail FROM atlas.mission_events WHERE mission_id = $1 AND kind = $2 ORDER BY id DESC LIMIT 1",
    [missionId, FREE_AI_ONLY_EVENT],
  );
  return row?.detail === "on";
}

/**
 * Turns "Free AI only" on or off for one mission. On, every later step whose agent would use paid AI
 * (Claude or GPT through the gateway) is held as blocked instead of sent; free-tier and no-AI steps run as
 * planned. It never widens anything: off returns the mission to what Khaneil approved. Logged with the actor.
 */
export async function setFreeAiOnly(d: Deps, id: string, owner: string, on: boolean): Promise<void> {
  await d.db.tx(async (db) => {
    const m = await missionRow(db, id, true);
    if (isTerminalMission(m.state)) throw new MissionRefusal(`The mission is already ${m.state}.`);
    if ((await freeAiOnly(db, id)) === on) throw new MissionRefusal(`Free AI only is already ${on ? "on" : "off"}.`);
    await logEvent(db, { missionId: id, kind: FREE_AI_ONLY_EVENT, actor: owner, detail: on ? "on" : "off" });
    // So every screen that caches on updatedAt picks the switch up.
    await db.query("UPDATE atlas.missions SET updated_at = now() WHERE id = $1", [id]);
  });
}

async function moveMission(
  db: Db,
  m: MissionRow,
  to: MissionState,
  event: MissionEvent,
  actor: string,
  reason?: string,
  extra: { resume?: MissionState | null } = {},
): Promise<void> {
  if (!canMoveMission(m.state, to, event))
    throw new MissionRefusal(
      `A mission can't go from ${m.state} to ${to} on ${event}.`,
    );
  const terminal = isTerminalMission(to);
  await db.query(
    `UPDATE atlas.missions SET state = $2, state_reason = $3, resume_state = $4, completed_at = CASE WHEN $5 THEN now() ELSE completed_at END WHERE id = $1`,
    [
      m.id,
      to,
      reason ? short(reason, 1000) : null,
      extra.resume === undefined
        ? to === "PAUSED"
          ? m.resume_state
          : null
        : extra.resume,
      terminal,
    ],
  );
  await logEvent(db, {
    missionId: m.id,
    kind: `mission.${event}`,
    from: m.state,
    to,
    actor,
    detail: reason ?? null,
  });
  m.state = to;
  if (m.mode === "live" && LEARN_ON.has(to)) await saveLearning(db, m.id);
}

// ---- Past results ------------------------------------------------------------------------------

/**
 * What Atlas knows of past live work, for picking agents and showing their record: success per work
 * kind from live mission steps, and each agent's saved scores per work kind (migration 0015). Before
 * 0015 is applied there are no scores, which reads as "no record", never as a bad one.
 */
async function pastResults(db: Db): Promise<{ reliability: ReliabilityByWork; records: TrackRecords }> {
  const reliability = new Map<string, { sent: number; succeeded: number }>();
  for (const x of await db.query<{ work: string; sent: number; succeeded: number }>(
    `SELECT t.work, coalesce(sum(t.attempts), 0)::int AS sent, count(*) FILTER (WHERE t.state = 'completed')::int AS succeeded
       FROM atlas.mission_tasks t JOIN atlas.missions m ON m.id = t.mission_id
      WHERE m.mode = 'live' AND t.kind <> 'approval_gate' AND t.attempts > 0
      GROUP BY t.work`,
  ))
    reliability.set(x.work, { sent: x.sent, succeeded: x.succeeded });
  const records = new Map<string, { scored: number; avgScore: number | null }>();
  const [table] = await db.query<{ t: string | null }>("SELECT to_regclass('atlas.mission_evaluations')::text AS t");
  if (table?.t)
    for (const x of await db.query<{ agent_id: string; work: string; scored: number; avg: number | null }>(
      `SELECT agent_id, work, count(*)::int AS scored, round(avg(score))::int AS avg
         FROM atlas.mission_evaluations GROUP BY agent_id, work`,
    ))
      records.set(recordKey(x.agent_id, x.work), { scored: x.scored, avgScore: x.avg });
  return { reliability, records };
}

// ---- Learning loop -----------------------------------------------------------------------------

/** A live mission's steps are evaluated when its work is over: in review, accepted, failed or cancelled. */
const LEARN_ON = new Set<MissionState>(["REVIEW", "COMPLETED", "FAILED", "CANCELLED"]);

/**
 * Keeps what a finished live mission taught on the server, inside the same transaction as the move:
 *   - an evaluation of every finished step, by the fixed rules the Learning console uses (no model grades);
 *   - each agent's own "Lesson:", "Challenge:" and "Improvement:" lines as an unverified lesson in memory.
 * Both are written once (unique keys), so passing through REVIEW and then COMPLETED adds nothing twice.
 * Nothing here changes a prompt, workflow, permission, limit or policy; a lesson stays unverified until
 * Khaneil verifies it. Before migration 0015 is applied, evaluations are skipped and lessons still save.
 */
async function saveLearning(db: Db, missionId: string): Promise<void> {
  const view = await missionView(db, missionId);
  const [table] = await db.query<{ t: string | null }>("SELECT to_regclass('atlas.mission_evaluations')::text AS t");
  if (table?.t)
    for (const t of view.tasks) {
      const e = evaluateMissionTask(view, t);
      if (!e) continue;
      await db.query(
        `INSERT INTO atlas.mission_evaluations (mission_id, task_id, attempt, mission_code, task_key, agent_id, work, task_state, score, metrics, criteria, flags, rules_version)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, $12::jsonb, $13)
         ON CONFLICT (task_id, attempt, rules_version) DO NOTHING`,
        [view.id, t.id, t.attempts, short(view.code, 40), short(t.key, 80), short(t.agentId, 120), short(t.work, 80), t.state, e.score, JSON.stringify(e.metrics), JSON.stringify(e.criteria), JSON.stringify(e.flags.map((f) => short(f, 200)).slice(0, 10)), EVAL_RULES_VERSION],
      );
    }
  // The agent's own words are in its completion report (a task's findings column holds review findings).
  const reports = await db.query<{ from_task_id: string; findings: unknown }>(
    `SELECT from_task_id, findings FROM atlas.department_handoffs
      WHERE mission_id = $1 AND from_task_id IS NOT NULL AND status = 'completed' AND suspicious IS NULL AND NOT dry_run
      ORDER BY created_at, message_id`,
    [missionId],
  );
  for (const t of view.tasks) {
    if (t.state !== "completed") continue;
    const findings = reports.filter((r) => r.from_task_id === t.id).flatMap((r) => json<string[]>(r.findings, []));
    const sa = selfAssessmentOf({ title: t.title, findings: findings.filter((f): f is string => typeof f === "string") });
    const lines = sa ? [...sa.lessons.map((x) => `Lesson: ${x}`), ...sa.challenges.map((x) => `Challenge: ${x}`), ...sa.improvements.map((x) => `Improvement: ${x}`)] : [];
    if (!lines.length) continue;
    const content = short(lines.join("\n"), 2000);
    // An agent's words never reach memory carrying a secret or instruction-like text.
    if (secretIn(content) || injectionIn(content)) continue;
    const ref = `mission:${view.id}/task:${t.key}/self-assessment`;
    await db.query(
      `INSERT INTO atlas.memory_items (category, kind, title, content, tags, area, agent_id, source_kind, source_ref, verification, origin, created_by, updated_by, mission_id, review_at)
       SELECT 'operational', 'lesson', $1, $2, $3, 'projects', $4, 'task', $5, 'unverified', 'agent', $4, $4, $6, now() + interval '90 days'
        WHERE NOT EXISTS (SELECT 1 FROM atlas.memory_items WHERE retired_at IS NULL AND kind = 'lesson' AND mission_id = $6 AND source_ref = $5)`,
      [short(`Lessons from ${t.title} (${view.code})`, 160), content, short(`mission,self-assessment,${t.work}`, 200), t.agentId, ref, view.id],
    );
  }
  await saveMissionLesson(db, view);
}

/**
 * One lesson for the whole mission once its outcome is known (accepted, failed or cancelled; Khaneil, 2026-12-17
 * "finish what's missing" #6): what the reviews corrected and whether the correction was accepted, what was sent
 * back, which steps failed and why, and which sources the money steps relied on. Built from Atlas's own records,
 * no model involved, unverified until Khaneil verifies it, and retrieved for the next mission like any lesson.
 */
export async function saveMissionLesson(db: Db, view: MissionView): Promise<void> {
  if (!["COMPLETED", "FAILED", "CANCELLED"].includes(view.state)) return;
  const ref = `mission:${view.id}/summary`;
  const rows = await db.query<{ from_task_id: string | null; message_type: string; findings: unknown; evidence: unknown }>(
    `SELECT from_task_id, message_type, findings, evidence FROM atlas.department_handoffs
      WHERE mission_id = $1 AND suspicious IS NULL AND NOT dry_run ORDER BY created_at, message_id`,
    [view.id],
  );
  const title = (id: string | null) => view.tasks.find((x) => x.id === id)?.title ?? "a step";
  const findings = rows.flatMap((r) => json<unknown[]>(r.findings, []).filter((f): f is string => typeof f === "string").map((f) => ({ r, f })));
  const pick = (re: RegExp, n: number) => findings.filter(({ f }) => re.test(f)).slice(0, n).map(({ r, f }) => `${title(r.from_task_id)}: ${short(f, 240)}`);
  const sentBack = rows.filter((r) => r.message_type === "revision_request").slice(0, 3)
    .map((r) => `${title(r.from_task_id)} sent work back: ${short(json<string[]>(r.findings, [])[0] ?? "", 200)}`);
  const failed = view.tasks.filter((x) => x.state === "failed" || x.state === "blocked").slice(0, 4)
    .map((x) => `${x.title} ${x.state}: ${short(x.error ?? x.blockedReason ?? "no reason recorded", 200)}`);
  const domains = new Map<string, number>();
  for (const r of rows) for (const e of json<{ kind?: string; ref?: string }[]>(r.evidence, []))
    if (e.kind === "url" && typeof e.ref === "string") {
      try { const h = new URL(e.ref).hostname.replace(/^www\./, ""); domains.set(h, (domains.get(h) ?? 0) + 1); } catch { /* not a URL */ }
    }
  const top = [...domains.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([h, n]) => `${h} (${n})`);
  const parts = [
    `Outcome: ${view.state.toLowerCase()}, $${view.spentUsd.toFixed(2)} of $${view.budgetUsd.toFixed(2)}, ${view.tasks.filter((x) => x.state === "completed").length} of ${view.tasks.length} steps completed.`,
    ...pick(/^(Accepted|Rejected) correction:/, 4).map((x) => `Decision: ${x}`),
    ...pick(/^Correction:/, 3).map((x) => `Review correction: ${x}`),
    ...sentBack,
    ...failed.map((x) => `Problem: ${x}`),
    ...(top.length ? [`Sources relied on most: ${top.join(", ")}.`] : []),
  ];
  const content = short(parts.join("\n"), 2000);
  if (secretIn(content) || injectionIn(content)) return;
  await db.query(
    `INSERT INTO atlas.memory_items (category, kind, title, content, tags, area, agent_id, source_kind, source_ref, verification, origin, created_by, updated_by, mission_id, review_at)
     SELECT 'operational', 'lesson', $1, $2, $3, 'projects', $4, 'task', $5, 'unverified', 'system', $4, $4, $6, now() + interval '90 days'
      WHERE NOT EXISTS (SELECT 1 FROM atlas.memory_items WHERE retired_at IS NULL AND kind = 'lesson' AND mission_id = $6 AND source_ref = $5)`,
    [short(`What ${view.code} taught (${view.state.toLowerCase()})`, 160), content, "mission,summary", MISSION_COORDINATOR, ref, view.id],
  );
}

async function moveTask(
  db: Db,
  m: MissionRow,
  t: TaskRow,
  to: MissionTaskState,
  actor: string,
  patch: Record<string, unknown> = {},
  detail?: string,
): Promise<void> {
  if (!canMoveTask(t.state, to))
    throw new Error(`Task ${t.plan_key} can't go from ${t.state} to ${to}.`);
  const cols = Object.keys(patch);
  const sets = ["state = $2", ...cols.map((c, i) => `${c} = $${i + 3}`)];
  if (to === "running" && !t.started_at) sets.push("started_at = now()");
  if (
    to === "completed" ||
    to === "failed" ||
    to === "skipped" ||
    to === "cancelled"
  )
    sets.push("finished_at = now()");
  await db.query(
    `UPDATE atlas.mission_tasks SET ${sets.join(", ")} WHERE id = $1`,
    [t.id, to, ...cols.map((c) => patch[c])],
  );
  await logEvent(db, {
    missionId: m.id,
    taskId: t.id,
    kind: "task.state",
    from: t.state,
    to,
    actor,
    detail: detail ?? null,
  });
  t.state = to;
}

async function writeMessage(
  db: Db,
  m: MissionRow,
  msg: Omit<
    MissionMessage,
    "schema_version" | "correlation_id" | "sent_at" | "mission_id"
  > & {
    from_task?: string | null;
    to_task?: string | null;
    suspicious?: string | null;
  },
): Promise<void> {
  await db.query(
    `INSERT INTO atlas.department_handoffs (mission_id, message_id, from_task_id, to_task_id, source_department, target_department, source_agent, target_agent, message_type, status, summary, findings, deliverable_ids, evidence, suspicious, correlation_id, dry_run)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14::jsonb, $15, $16, $17) ON CONFLICT (message_id) DO NOTHING`,
    [
      m.id,
      msg.message_id,
      msg.from_task ?? null,
      msg.to_task ?? null,
      msg.source_department,
      msg.target_department,
      msg.source_agent,
      msg.target_agent,
      msg.message_type,
      msg.status,
      short(msg.summary, 4000),
      JSON.stringify(msg.findings),
      JSON.stringify(msg.deliverable_ids),
      JSON.stringify(msg.evidence_refs),
      msg.suspicious ? short(msg.suspicious, 300) : null,
      m.correlation_id,
      m.mode === "dry_run",
    ],
  );
}

// ---- Create ------------------------------------------------------------------------------------

async function rosterMaps(d: Deps) {
  const roster = await d.roster();
  return {
    roster,
    projects: new Map(roster.map((a) => [a.id, a.projectId])),
    names: new Map(roster.map((a) => [a.id, a.name])),
    readiness: (id: string) => {
      const a = roster.find((x) => x.id === id);
      return agentReadiness({ catalogStatus: a?.status, trigger: a?.trigger });
    },
  };
}

/**
 * The active strategic objective a mission works towards (atlas.goals by code, migration 0007). Refuses
 * an objective that isn't active or whose target date has passed, a deadline after that date and, for
 * a live mission, a budget beyond what Khaneil approved for the objective less what its other live
 * missions hold. This is on top of the mission's own budget and limits, not instead of them. A dry
 * run costs nothing, so it isn't counted. The deadline defaults to the end of the target date (New York).
 */
async function objectiveGoal(db: Db, req: ValidRequest, now: number): Promise<{ id: string; deadline: string | null }> {
  const code = req.goalCode!;
  let rows: { id: string; status: string; target_date: string | null; budget: number | null }[];
  try {
    rows = await db.query(
      "SELECT id, status, target_date::text AS target_date, budget_limit_usd::float8 AS budget FROM atlas.goals WHERE code = $1 AND archived_at IS NULL",
      [code],
    );
  } catch (e) {
    if (/column "[a-z_]+" does not exist/i.test(e instanceof Error ? e.message : String(e)))
      throw new MissionRefusal("Strategic objectives need database migration 0007 first.", 503);
    throw e;
  }
  const g = rows[0];
  if (!g) throw new MissionRefusal(`${code} isn't active yet. Activate it in Business > Strategic objectives first.`, 409);
  if (g.status !== "active") throw new MissionRefusal(`${code} is ${g.status}, not active. Missions only work towards active objectives.`, 409);
  const deadline = g.target_date ? endOfDayNy(g.target_date) : null;
  if (deadline && Date.parse(deadline) <= now)
    throw new MissionRefusal(`${code}'s target date (${g.target_date}) has passed. Change the objective's date first.`, 409);
  if (deadline && req.deadline && Date.parse(req.deadline) > Date.parse(deadline))
    throw new MissionRefusal(`The deadline is after ${code}'s target date (${g.target_date}).`);
  if (req.mode === "live") {
    const [{ held }] = await db.query<{ held: number }>(
      "SELECT coalesce(sum(budget_usd), 0)::float8 AS held FROM atlas.missions WHERE goal_id = $1 AND mode = 'live' AND state NOT IN ('CANCELLED', 'FAILED')",
      [g.id],
    );
    const approved = g.budget ?? 0;
    const left = Math.max(0, approved - held);
    if (req.budgetUsd > left + 1e-9)
      throw new MissionRefusal(
        left === 0
          ? `${code} has no approved budget left for live work ($${approved.toFixed(2)} approved). Run it as a dry run, or raise the objective's budget.`
          : `${code} has $${left.toFixed(2)} of its approved budget left; this mission asks for $${req.budgetUsd.toFixed(2)}.`,
      );
  }
  return { id: g.id, deadline };
}

/** 23:59:59 New York time on a YYYY-MM-DD date, as an ISO instant. */
export function endOfDayNy(date: string): string {
  // New York is UTC-5 or UTC-4: keep the offset that lands on 23:59 there.
  for (const off of [5, 4]) {
    const t = new Date(`${date}T23:59:59.000Z`).getTime() + off * 3_600_000;
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date(t));
    const get = (k: string) => parts.find((p) => p.type === k)?.value;
    if (`${get("year")}-${get("month")}-${get("day")}` === date && get("hour") === "23") return new Date(t).toISOString();
  }
  return new Date(`${date}T23:59:59.000Z`).toISOString();
}

/** Khaneil submits an objective. Yusuf plans it; the plan is checked and filed for approval. */
export async function createMission(
  d: Deps,
  input: unknown,
  owner: string,
  /** Internal callers only (server/missions/programs.ts): a deterministic correlation id, so a retried or
   *  overlapping heartbeat can't file the same program mission twice (correlation_id is unique). */
  opts: { correlationId?: string } = {},
): Promise<MissionView> {
  const v = validateMissionRequest(input, nowOf(d));
  if (!v.ok) throw new MissionRefusal(v.problems.join(" "), 400);
  const req = v.value;
  const unlinked = goalLinkProblem(req);
  if (unlinked) throw new MissionRefusal(unlinked, 400);
  if (req.mode === "live" && !d.live)
    throw new MissionRefusal(
      "Live missions are switched off (ATLAS_MISSIONS_LIVE). Khaneil turns them on once the department adapters are published and the agents hold their tool grants. Run it as a dry run for now.",
      400,
    );
  if (req.mode === "live" && !d.adapter?.configured)
    throw new MissionRefusal("Live missions need the mission orchestrator's n8n keys on the site. Run it as a dry run for now.", 400);
  const over = await ceilingCheck(d, { mode: req.mode, autonomy: req.autonomy, budgetUsd: req.budgetUsd, deadline: req.deadline ?? null });
  if (over.length) throw new MissionRefusal(`${over.join(" ")} Khaneil changes the ceiling in Mission Control.`, 400);
  const r = await rosterMaps(d);
  return d.db.tx(async (db) => {
    const [{ n }] = await db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM atlas.missions WHERE state NOT IN ('DRAFT', 'COMPLETED', 'FAILED', 'CANCELLED')",
    );
    if (n >= MISSION_LIMITS.maxActiveMissions)
      throw new MissionRefusal(
        `${n} missions are already open; the limit is ${MISSION_LIMITS.maxActiveMissions}. Finish or cancel one first.`,
      );
    const goal = req.goalCode ? await objectiveGoal(db, req, nowOf(d)) : null;
    const [{ id }] = await db.query<{ id: string }>(
      `INSERT INTO atlas.missions (title, objective, desired_outcome, sponsor, priority, autonomy, mode, budget_usd, deadline, constraints, requested_deliverables, template, correlation_id, created_by, goal_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, $12, $13, $14, $15) RETURNING id`,
      [
        req.title,
        req.objective,
        req.desiredOutcome,
        EXECUTIVE_OWNER,
        req.priority,
        req.autonomy,
        req.mode,
        req.budgetUsd,
        req.deadline ?? goal?.deadline ?? null,
        JSON.stringify(req.constraints),
        JSON.stringify(req.deliverables),
        req.template,
        opts.correlationId ?? `mission-${randomHex(d)}`,
        short(owner, 120),
        goal?.id ?? null,
      ],
    );
    const m = await missionRow(db, id, true);
    await logEvent(db, {
      missionId: id,
      kind: "mission.created",
      to: "DRAFT",
      actor: owner,
      detail: short(req.objective, 300),
    });
    await moveMission(
      db,
      m,
      "PLANNING",
      "plan.started",
      MISSION_COORDINATOR,
      "Yusuf is planning the mission",
    );
    const planned = planMission(req);
    if (!planned.ok) {
      await db.query(
        "UPDATE atlas.missions SET plan_problems = $2::jsonb WHERE id = $1",
        [id, JSON.stringify([planned.reason])],
      );
      await moveMission(
        db,
        m,
        "DRAFT",
        "plan.rejected",
        MISSION_COORDINATOR,
        planned.reason,
      );
      return missionView(db, id, r.names);
    }
    // Smarter picking (src/missions/assign.ts): a step whose usual lead can't do it goes to a capable
    // member of the same department, best saved track record first, before Khaneil sees the plan.
    const history = await pastResults(db);
    const assigned = assignAgents(planned.value.plan, {
      mode: req.mode,
      rosterProjects: r.projects,
      readiness: (agentId) => r.readiness(agentId).status,
      ...history,
    });
    const checked = checkMissionPlan(assigned.plan, {
      budgetUsd: req.budgetUsd,
      rosterProjects: r.projects,
      mode: req.mode,
      ...history,
      reassigned: assigned.reassigned,
    });
    if (!checked.ok) {
      await db.query(
        "UPDATE atlas.missions SET plan = $2::jsonb, plan_problems = $3::jsonb WHERE id = $1",
        [
          id,
          JSON.stringify(assigned.plan),
          JSON.stringify(checked.problems),
        ],
      );
      await moveMission(
        db,
        m,
        "DRAFT",
        "plan.rejected",
        MISSION_COORDINATOR,
        `The plan didn't pass Atlas's checks: ${checked.problems[0]}`,
      );
      return missionView(db, id, r.names);
    }
    const plan = checked.value;
    const tooBig = await ceilingCheck(d, { mode: req.mode, autonomy: req.autonomy, budgetUsd: req.budgetUsd, tasks: plan.tasks.length, deadline: req.deadline ?? null });
    if (tooBig.length) throw new MissionRefusal(`${tooBig.join(" ")} Khaneil changes the ceiling in Mission Control.`, 400);
    // Readiness (src/missions/agentReadiness.ts): a Paused or Unconfigured agent can't be assigned work.
    const unavailable = plan.tasks.filter(
      (t) => t.kind !== "approval_gate" && !mayTakeWork(r.readiness(t.agentId).status),
    );
    if (unavailable.length) {
      const why = unavailable
        .map((t) => {
          const x = r.readiness(t.agentId);
          return `${t.agentId} is ${x.status} (${x.reason})`;
        })
        .join("; ");
      await db.query(
        "UPDATE atlas.missions SET plan = $2::jsonb, plan_problems = $3::jsonb WHERE id = $1",
        [id, JSON.stringify(plan), JSON.stringify([why])],
      );
      await moveMission(
        db,
        m,
        "DRAFT",
        "plan.rejected",
        MISSION_COORDINATOR,
        `Some assigned agents can't take work: ${why}`,
      );
      return missionView(db, id, r.names);
    }
    await db.query(
      "UPDATE atlas.missions SET plan = $2::jsonb, plan_problems = '[]'::jsonb, held_for_owner = $3::jsonb WHERE id = $1",
      [id, JSON.stringify(plan), JSON.stringify(planned.value.heldForOwner)],
    );
    const ids = new Map<string, string>();
    for (const t of plan.tasks) {
      const [row] = await db.query<{ id: string }>(
        `INSERT INTO atlas.mission_tasks (mission_id, plan_key, title, kind, department, work, agent_id, reviews, run_if, authorizes, deliverables, acceptance, max_cost_usd)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11::jsonb, $12::jsonb, $13) RETURNING id`,
        [
          id,
          t.key,
          t.title,
          t.kind,
          t.department,
          t.work,
          t.agentId,
          t.reviews ?? null,
          t.runIf ? JSON.stringify(t.runIf) : null,
          JSON.stringify(t.authorizes ?? []),
          JSON.stringify(t.deliverables),
          JSON.stringify(t.acceptance),
          t.maxCostUsd,
        ],
      );
      ids.set(t.key, row.id);
    }
    for (const t of plan.tasks)
      for (const dep of t.dependsOn)
        await db.query(
          "INSERT INTO atlas.mission_dependencies (mission_id, task_id, depends_on) VALUES ($1, $2, $3)",
          [id, ids.get(t.key), ids.get(dep)],
        );
    await fileMissionApproval(d, db, m, plan);
    await moveMission(
      db,
      m,
      "AWAITING_APPROVAL",
      "approval.requested",
      MISSION_COORDINATOR,
      (plan.strategy
        ? `Yusuf's plan is checked (${strategyLabel(plan.strategy.selected).toLowerCase()}) and waits for Khaneil's approval`
        : "Yusuf's plan is checked and waits for Khaneil's approval") +
        (assigned.reassigned.length
          ? `. Given to a backup: ${assigned.reassigned.map((x) => `${x.task} to ${x.to} (${x.from} couldn't)`).join("; ")}`
          : ""),
    );
    return missionView(db, id, r.names);
  });
}

async function fileMissionApproval(
  d: Deps,
  db: Db,
  m: MissionRow,
  plan: MissionPlan,
): Promise<void> {
  const binding = missionBinding(m.id, plan, m.budget_usd, m.autonomy, m.mode);
  const hash = await bindingHash(binding);
  const names = plan.departments
    .map((x) => department(x)?.name ?? x)
    .join(", ");
  const [a] = await db.query<{ id: string }>(
    `INSERT INTO atlas.approvals (kind, proposed_action, context, area, payload, requested_by, expires_at)
     VALUES ('other', $1, $2, 'business', $3::jsonb, $4, $5) RETURNING id`,
    [
      short(
        `Approve mission ${m.code}: ${m.title} (${m.mode === "dry_run" ? "dry run" : "live"}, up to $${m.budget_usd.toFixed(2)})`,
        500,
      ),
      short(
        `${m.objective}\n\nYusuf's plan: ${plan.summary}\n\nDepartments: ${names}. ${plan.tasks.length} steps, estimated $${plan.estimatedCostUsd.toFixed(2)}, risk ${plan.risk.level}. Autonomy level ${m.autonomy}.`,
        4000,
      ),
      JSON.stringify({
        mission: {
          id: m.id,
          binding: {
            ...binding,
            params: {
              ...binding.params,
              plan: `sha256:${await sha256(binding.params.plan)}`,
            },
          },
          bindingHash: hash,
        },
      }),
      MISSION_COORDINATOR,
      new Date(
        nowOf(d) + MISSION_LIMITS.approvalTtlHours * 3_600_000,
      ).toISOString(),
    ],
  );
  await db.query("UPDATE atlas.missions SET approval_id = $2 WHERE id = $1", [
    m.id,
    a.id,
  ]);
  m.approval_id = a.id;
  await writeMessage(db, m, {
    message_id: `approval-${m.id}`,
    task_id: m.id,
    source_department: "agent_operations",
    source_agent: MISSION_COORDINATOR,
    target_department: "executive",
    target_agent: "owner",
    message_type: "approval_request",
    objective: m.objective,
    status: "open",
    summary: `Mission ${m.code} plan for approval.`,
    findings: [],
    deliverable_ids: plan.deliverables,
    evidence_refs: [],
    dependencies: [],
    approval_required: true,
  });
}

type ApprovalState =
  | { ok: true }
  | {
      ok: false;
      state: "pending" | "rejected" | "expired" | "invalid";
      reason: string;
    };

async function approvalState(
  d: Deps,
  db: Db,
  approvalId: string | null,
  binding: Parameters<typeof bindingHash>[0],
  key: "mission" | "gate" | "budget",
): Promise<ApprovalState> {
  if (!approvalId)
    return { ok: false, state: "invalid", reason: "No approval was filed." };
  const [a] = await db.query<{
    status: string;
    reviewer: string | null;
    requested_by: string;
    expires_at: unknown;
    payload: unknown;
  }>(
    "SELECT status, reviewer, requested_by, expires_at, payload FROM atlas.approvals WHERE id = $1 FOR UPDATE",
    [approvalId],
  );
  if (!a)
    return {
      ok: false,
      state: "invalid",
      reason: "The approval record is missing.",
    };
  const payload = json<Record<string, { bindingHash?: string }>>(a.payload, {});
  const check = await checkApproval(
    {
      status: a.status,
      reviewer: a.reviewer,
      requestedBy: a.requested_by,
      expiresAt: ts(a.expires_at),
      bindingHash: payload[key]?.bindingHash ?? null,
    },
    binding,
    nowOf(d),
  );
  if (!check.ok && check.state === "expired" && a.status === "pending")
    await db.query(
      "UPDATE atlas.approvals SET status = 'expired', decided_at = now() WHERE id = $1",
      [approvalId],
    );
  return check;
}

// ---- Advance -----------------------------------------------------------------------------------

/**
 * Move a mission as far as its events allow. Safe to call any number of times, from any request:
 * it only acts on what the database says now.
 */
export async function advance(d: Deps, missionId: string): Promise<void> {
  const stop = await d
    .stop()
    .catch(() => "The emergency stop state can't be read, so nothing runs.");
  const r = await rosterMaps(d).catch(() => null);
  const ceiling = d.ceiling ? await d.ceiling().catch(() => "The autonomy ceiling couldn't be read, so no live mission work runs.") : null;
  const outbox: PendingSend[] = [];
  await d.db.tx(async (db) => {
    const m = await missionRow(db, missionId, true);
    if (m.state === "AWAITING_APPROVAL") {
      const plan = json<MissionPlan | null>(m.plan, null);
      if (!plan) return;
      const check = await approvalState(
        d,
        db,
        m.approval_id,
        missionBinding(m.id, plan, m.budget_usd, m.autonomy, m.mode),
        "mission",
      );
      if (check.ok)
        await moveMission(
          db,
          m,
          "APPROVED",
          "owner.approved",
          EXECUTIVE_OWNER,
          "Khaneil approved this exact plan",
        );
      else if (check.state !== "pending")
        await moveMission(
          db,
          m,
          "CANCELLED",
          "owner.rejected",
          EXECUTIVE_OWNER,
          check.reason,
        );
      return;
    }
    if (m.state !== "RUNNING" && m.state !== "BLOCKED") return;
    if (stop) {
      await moveMission(
        db,
        m,
        "PAUSED",
        "emergency.stop",
        "emergency stop",
        stop,
        { resume: m.state },
      );
      return;
    }
    if (m.mode === "live" && ceiling !== null) {
      // Lowering the ceiling after approval holds live work too: nothing new is sent until it fits again.
      const plan = json<MissionPlan | null>(m.plan, null);
      const over = typeof ceiling === "string" ? [ceiling] : ceilingRefusals(ceiling, { mode: m.mode, autonomy: m.autonomy, budgetUsd: m.budget_usd, tasks: plan?.tasks.length, deadline: null, now: nowOf(d) });
      if (over.length) {
        await moveMission(db, m, "PAUSED", "autonomy.ceiling", "autonomy ceiling", short(`${over.join(" ")} Raise the ceiling in Mission Control, then resume.`, 500), { resume: m.state });
        return;
      }
    }
    if (m.deadline && Date.parse(String(ts(m.deadline))) <= nowOf(d)) {
      await moveMission(
        db,
        m,
        "FAILED",
        "deadline.passed",
        "Atlas",
        "The mission's deadline passed before it finished.",
      );
      return;
    }
    if (!r) {
      if (m.state === "RUNNING")
        await moveMission(
          db,
          m,
          "BLOCKED",
          "task.blocked",
          "Atlas",
          "The Agent Registry couldn't be read, so no work is assigned.",
        );
      return;
    }
    // Bounded: each pass settles at least one task or stops.
    for (let pass = 0; pass < 60; pass++)
      if (!(await step(d, db, m, r.projects, r.readiness, outbox))) break;
    const tasks = await tasksOf(db, m.id);
    const status = graphStatus(graphOf(tasks));
    if (status.settled) {
      if (m.state === "BLOCKED")
        await moveMission(
          db,
          m,
          "RUNNING",
          "task.recovered",
          "Atlas",
          "Work resumed",
        );
      await moveMission(
        db,
        m,
        "REVIEW",
        "tasks.settled",
        MISSION_COORDINATOR,
        "Every task finished; the report waits for Khaneil",
      );
    } else if (status.stalled && m.state === "RUNNING")
      await moveMission(
        db,
        m,
        "BLOCKED",
        "task.blocked",
        MISSION_COORDINATOR,
        status.reasons.slice(0, 3).join("; ") || "Nothing can move",
      );
    else if (!status.stalled && m.state === "BLOCKED")
      await moveMission(
        db,
        m,
        "RUNNING",
        "task.recovered",
        MISSION_COORDINATOR,
        "Work can move again",
      );
  });
  // Only now, with every claim committed, does anything leave Atlas.
  for (const s of outbox) await sendClaimed(d, s);
}

/** One pass: settle approvals, release, skip and gate tasks, run or dispatch ready ones. Returns whether anything moved. */
async function step(
  d: Deps,
  db: Db,
  m: MissionRow,
  projects: ReadonlyMap<string, string>,
  readiness: (agentId: string) => AgentReadinessResult,
  outbox: PendingSend[],
): Promise<boolean> {
  const tasks = await tasksOf(db, m.id);
  const byKey = new Map(tasks.map((t) => [t.plan_key, t]));
  let moved = false;

  // Leases that ran out: the attempt is treated as a transient failure.
  for (const t of tasks)
    if (
      (t.state === "running" || t.state === "dispatching") &&
      t.lease_until &&
      Date.parse(String(ts(t.lease_until))) <= nowOf(d)
    ) {
      if (t.state === "dispatching" && (await sendWasUnclear(db, t))) {
        // n8n may have the task and be running it: a second send would do (and pay for) the work twice.
        await moveTask(db, m, t, "blocked", MISSION_COORDINATOR, { lease_until: null, blocked_reason: short(UNCLEAR_SEND, 1000) }, UNCLEAR_SEND);
        moved = true;
        continue;
      }
      await failAttempt(
        d,
        db,
        m,
        t,
        "No report before the task's time limit.",
        true,
      );
      moved = true;
    }

  // Approvals Khaneil decided in the Task Center.
  for (const t of tasks) {
    if (t.state !== "awaiting_approval") continue;
    // RND-01: a budget raise Khaneil decided (one approval per over-budget step).
    const raise = t.kind === "approval_gate" ? null : await budgetRaiseOf(db, t.approval_id);
    if (raise) {
      const check = await approvalState(d, db, t.approval_id, budgetBinding(m.id, t.plan_key, { ...raise, agent: t.agent_id, work: t.work, maxCostUsd: t.max_cost_usd }), "budget");
      if (check.ok) {
        // Raised only from the amount Khaneil saw; if the budget changed meanwhile the step is checked again.
        const now = await db.query<{ n: number }>("UPDATE atlas.missions SET budget_usd = $3, updated_at = now() WHERE id = $1 AND budget_usd = $2 RETURNING 1 AS n", [m.id, raise.fromUsd, raise.toUsd]);
        if (now.length) {
          m.budget_usd = raise.toUsd;
          await logEvent(db, { missionId: m.id, taskId: t.id, kind: "budget.raised", actor: EXECUTIVE_OWNER, detail: `Khaneil raised the budget from $${raise.fromUsd.toFixed(2)} to $${raise.toUsd.toFixed(2)} for "${t.title}".`, key: `budget-raised-${t.approval_id}` });
        }
        await moveTask(db, m, t, "ready", EXECUTIVE_OWNER, {}, now.length ? `Khaneil raised the budget to $${raise.toUsd.toFixed(2)}` : "The budget changed since the ask; checked again");
        moved = true;
      } else if (check.state !== "pending") {
        const reason = `Khaneil kept the budget at $${raise.fromUsd.toFixed(2)} (${check.reason}), so this step didn't run. Press Retry to ask again.`;
        await moveTask(db, m, t, "blocked", EXECUTIVE_OWNER, { blocked_reason: short(reason, 1000) }, reason);
        moved = true;
      }
      continue;
    }
    const binding =
      t.kind === "approval_gate"
        ? gateBinding(m.id, t.plan_key, authorizedBy(tasks, t))
        : taskBinding(m, t);
    const check = await approvalState(
      d,
      db,
      t.approval_id,
      binding,
      t.kind === "approval_gate" ? "gate" : "mission",
    );
    if (check.ok) {
      if (t.kind === "approval_gate") {
        await moveTask(
          db,
          m,
          t,
          "completed",
          EXECUTIVE_OWNER,
          {},
          "Khaneil approved",
        );
        for (const k of json<string[]>(t.authorizes, []))
          await db.query(
            "UPDATE atlas.mission_tasks SET authorized_by = $3 WHERE mission_id = $1 AND plan_key = $2",
            [m.id, k, t.plan_key],
          );
      } else
        await moveTask(
          db,
          m,
          t,
          "ready",
          EXECUTIVE_OWNER,
          { authorized_by: `approval:${t.approval_id!.slice(0, 8)}` },
          "Khaneil approved this exact task",
        );
      moved = true;
    } else if (check.state !== "pending") {
      await moveTask(
        db,
        m,
        t,
        "failed",
        EXECUTIVE_OWNER,
        { error: short(check.reason, 1000) },
        check.reason,
      );
      moved = true;
    }
  }

  const next = nextActions(graphOf(await tasksOf(db, m.id)));
  for (const k of next.skip) {
    await moveTask(
      db,
      m,
      byKey.get(k)!,
      "skipped",
      MISSION_COORDINATOR,
      {},
      "Its condition wasn't met",
    );
    moved = true;
  }
  for (const k of next.gate) {
    const t = byKey.get(k)!;
    await fileGateApproval(d, db, m, t, tasks);
    await moveTask(
      db,
      m,
      t,
      "awaiting_approval",
      MISSION_COORDINATOR,
      {},
      "Waiting for Khaneil's decision",
    );
    moved = true;
  }
  for (const k of next.release) {
    await moveTask(
      db,
      m,
      byKey.get(k)!,
      "ready",
      MISSION_COORDINATOR,
      {},
      "Its dependencies are satisfied",
    );
    moved = true;
  }

  // Ready tasks: local work runs here; the rest is authorized, then dispatched.
  const fresh = await tasksOf(db, m.id);
  for (const t of fresh) {
    if (t.state !== "ready") continue;
    // Deferred until a free limit resets: nothing is sent, checked or written before then.
    if (waitingUntil(t, nowOf(d))) continue;
    const w = workKind(t.work);
    if (w?.local) {
      await runLocal(db, m, t, fresh);
      moved = true;
      continue;
    }
    // The agent may have been paused (or retired) in the registry after the plan was approved.
    const ready = readiness(t.agent_id);
    if (!mayTakeWork(ready.status)) {
      const reason = `${t.agent_id} is ${ready.status} (${ready.reason}), so Atlas didn't send this task.`;
      await moveTask(db, m, t, "blocked", MISSION_COORDINATOR, { blocked_reason: short(reason, 1000) }, reason);
      moved = true;
      continue;
    }
    // "Free AI only" (Khaneil's switch for this mission): a step whose agent would use paid AI isn't sent.
    if (m.mode === "live" && paidAiOf(t.agent_id, t.work) && (await freeAiOnly(db, m.id))) {
      const reason = `Free AI only is on for this mission, and ${t.agent_id} uses paid AI (${paidAiOf(t.agent_id, t.work)}), so Atlas didn't send this step. Nothing was spent.`;
      await moveTask(db, m, t, "blocked", MISSION_COORDINATOR, { blocked_reason: short(reason, 1000) }, reason);
      moved = true;
      continue;
    }
    // A live task whose department has no verified adapter is marked unavailable before anything is
    // sent or reserved, instead of failing after approval with a "not run" report.
    if (m.mode === "live" && d.adapter?.supports && !d.adapter.supports(t.work)) {
      const reason = unavailableReason(t.work, t.department);
      await moveTask(db, m, t, "blocked", MISSION_COORDINATOR, { blocked_reason: short(reason, 1000) }, reason);
      moved = true;
      continue;
    }
    // RND-02: a kind of cloud work that keeps failing is held for a while instead of being sent again.
    const held = m.mode === "live" && d.adapter?.refusal ? await d.adapter.refusal(t.work, db).catch(() => null) : null;
    if (held) {
      await moveTask(db, m, t, "blocked", MISSION_COORDINATOR, { blocked_reason: short(held, 1000) }, held);
      moved = true;
      continue;
    }
    if (m.mode === "live") {
      const measured = await measuredCalls(db, m.id);
      const limit = missionLimitRefusal({
        work: t.work,
        attemptsSent: fresh
          .filter((x) => !workKind(x.work)?.local && x.kind !== "approval_gate")
          .map((x) => ({ work: x.work, attempts: x.attempts, measured: measured.get(x.id) })),
        createdAtMs: Date.parse(String(ts(m.created_at))),
        nowMs: nowOf(d),
        maxModelCalls: MISSION_LIMITS.maxModelCallsPerMission,
        maxHours: MISSION_LIMITS.maxMissionHours,
      });
      if (limit) {
        await moveTask(db, m, t, "blocked", MISSION_COORDINATOR, { blocked_reason: short(limit, 1000) }, limit);
        moved = true;
        continue;
      }
    }
    const spent = fresh.reduce((s, x) => s + x.cost_usd, 0);
    const reserved = fresh
      .filter((x) => x.state === "dispatching" || x.state === "running")
      .reduce((s, x) => s + x.max_cost_usd, 0);
    // RND-01: a live paid step past the budget asks Khaneil to raise it instead of stopping the mission;
    // 80% used is noted once per budget amount. A raise past the autonomy ceiling isn't offered: the step
    // is refused below as before.
    if (m.mode === "live" && t.max_cost_usd > 0 && t.max_cost_usd <= MISSION_LIMITS.maxTaskCostUsd) {
      const adm = budgetAdmission({ budgetUsd: m.budget_usd, spentUsd: spent, reservedUsd: reserved, costUsd: t.max_cost_usd });
      if (adm.kind === "raise") {
        const over = d.ceiling
          ? await d.ceiling().then((c) => (typeof c === "string" ? [c] : ceilingRefusals(c, { mode: m.mode, autonomy: m.autonomy, budgetUsd: adm.toUsd, deadline: null, now: nowOf(d) }))).catch(() => ["The autonomy ceiling couldn't be read."])
          : [];
        if (!over.length) {
          const reason = budgetReason(t.max_cost_usd, adm, m.budget_usd);
          const raise = { fromUsd: m.budget_usd, toUsd: adm.toUsd };
          await fileApprovalRow(d, db, m, t, budgetAsk(m.code, t.title, t.agent_id, adm, m.budget_usd), reason, "budget", budgetBinding(m.id, t.plan_key, { ...raise, agent: t.agent_id, work: t.work, maxCostUsd: t.max_cost_usd }), raise);
          await moveTask(db, m, t, "awaiting_approval", MISSION_COORDINATOR, {}, reason);
          moved = true;
          continue;
        }
      } else if (adm.kind === "warn") {
        await logEvent(db, { missionId: m.id, taskId: t.id, kind: "budget.warning", actor: MISSION_COORDINATOR, detail: budgetWarning(adm, m.budget_usd), key: `budget-warn-${m.id}-${m.budget_usd.toFixed(2)}` });
      }
    }
    const a = authorizeMissionTask({
      missionAutonomy: m.autonomy,
      mode: m.mode,
      work: t.work,
      agentId: t.agent_id,
      costUsd: m.mode === "dry_run" ? 0 : t.max_cost_usd,
      budgetRemainingUsd: m.budget_usd - spent - reserved,
      authorizedByGate: !!t.authorized_by,
      stop: null,
      attempts: t.attempts,
      delegationDepth: 2,
    });
    if (a.kind === "refused") {
      await moveTask(
        db,
        m,
        t,
        "blocked",
        MISSION_COORDINATOR,
        { blocked_reason: short(a.reason, 1000) },
        a.reason,
      );
      moved = true;
      continue;
    }
    if (a.kind === "needs_approval") {
      await fileTaskApproval(d, db, m, t, a.reason);
      await moveTask(
        db,
        m,
        t,
        "awaiting_approval",
        MISSION_COORDINATOR,
        {},
        a.reason,
      );
      moved = true;
      continue;
    }
    const dep = department(t.department);
    // Work any registry agent may run (the Oracle infrastructure check) only needs the agent still on the roster.
    const staffed = workKind(t.work)?.anyAgent ? projects.has(t.agent_id) : !!dep && mayWorkIn(dep, t.agent_id, projects);
    if (!dep || !staffed) {
      await moveTask(db, m, t, "blocked", MISSION_COORDINATOR, {
        blocked_reason: `${t.agent_id} no longer works in ${dep?.name ?? t.department}.`,
      });
      moved = true;
      continue;
    }
    if (await dispatch(d, db, m, t, outbox)) moved = true;
  }
  return moved;
}

function authorizedBy(tasks: TaskRow[], gate: TaskRow) {
  const keys = new Set(json<string[]>(gate.authorizes, []));
  return tasks
    .filter((t) => keys.has(t.plan_key))
    .map((t) => ({
      key: t.plan_key,
      agentId: t.agent_id,
      work: t.work,
      maxCostUsd: t.max_cost_usd,
    }));
}

function taskBinding(m: MissionRow, t: TaskRow) {
  return {
    action: "mission.task",
    target: `${m.id}:${t.plan_key}`,
    params: {
      agent: t.agent_id,
      work: t.work,
      maxCostUsd: t.max_cost_usd,
      mode: m.mode,
    },
    requestedBy: MISSION_COORDINATOR,
  };
}

/** The raise a budget approval asks for (RND-01), or null for any other approval. */
async function budgetRaiseOf(db: Db, approvalId: string | null): Promise<{ fromUsd: number; toUsd: number } | null> {
  if (!approvalId) return null;
  const [a] = await db.query<{ payload: unknown }>("SELECT payload FROM atlas.approvals WHERE id = $1", [approvalId]);
  const b = json<Record<string, { fromUsd?: unknown; toUsd?: unknown }>>(a?.payload, {}).budget;
  return b && typeof b.fromUsd === "number" && typeof b.toUsd === "number" ? { fromUsd: b.fromUsd, toUsd: b.toUsd } : null;
}

async function fileApprovalRow(
  d: Deps,
  db: Db,
  m: MissionRow,
  t: TaskRow,
  action: string,
  context: string,
  key: "gate" | "mission" | "budget",
  binding: Parameters<typeof bindingHash>[0],
  extra: Record<string, unknown> = {},
): Promise<void> {
  const hash = await bindingHash(binding);
  const [a] = await db.query<{ id: string }>(
    `INSERT INTO atlas.approvals (kind, proposed_action, context, area, payload, requested_by, expires_at)
     VALUES ('other', $1, $2, 'business', $3::jsonb, $4, $5) RETURNING id`,
    [
      short(action, 500),
      short(context, 4000),
      JSON.stringify({
        [key]: { missionId: m.id, task: t.plan_key, bindingHash: hash, ...extra },
      }),
      MISSION_COORDINATOR,
      new Date(
        nowOf(d) + MISSION_LIMITS.approvalTtlHours * 3_600_000,
      ).toISOString(),
    ],
  );
  await db.query(
    "UPDATE atlas.mission_tasks SET approval_id = $2 WHERE id = $1",
    [t.id, a.id],
  );
  t.approval_id = a.id;
  await writeMessage(db, m, {
    message_id: `approval-${t.id}-${a.id.slice(0, 8)}`,
    task_id: t.id,
    from_task: t.id,
    source_department: "agent_operations",
    source_agent: MISSION_COORDINATOR,
    target_department: "executive",
    target_agent: "owner",
    message_type: "approval_request",
    objective: t.title,
    status: "open",
    summary: short(action, 4000),
    findings: [],
    deliverable_ids: [],
    evidence_refs: [],
    dependencies: [],
    approval_required: true,
  });
}

async function fileGateApproval(
  d: Deps,
  db: Db,
  m: MissionRow,
  gate: TaskRow,
  tasks: TaskRow[],
): Promise<void> {
  const auth = authorizedBy(tasks, gate);
  const upstream = tasks.filter((t) =>
    json<string[]>(gate.depends_on, []).includes(t.plan_key),
  );
  const ctx = `Mission ${m.code}: ${m.title}. Finished before this gate: ${upstream.map((t) => t.title).join("; ")}.${auth.length ? ` Approving also lets these run: ${auth.map((a) => `${a.key} (${a.agentId}, up to $${a.maxCostUsd.toFixed(2)})`).join(", ")}.` : ""}${m.mode === "dry_run" ? " This is a dry run: nothing outside Atlas happens either way." : ""}`;
  await fileApprovalRow(
    d,
    db,
    m,
    gate,
    `${m.code} · ${gate.title}`,
    ctx,
    "gate",
    gateBinding(m.id, gate.plan_key, auth),
  );
}

async function fileTaskApproval(
  d: Deps,
  db: Db,
  m: MissionRow,
  t: TaskRow,
  reason: string,
): Promise<void> {
  await fileApprovalRow(
    d,
    db,
    m,
    t,
    `${m.code} · Let ${t.agent_id} run "${t.title}"${m.mode === "live" ? ` (up to $${t.max_cost_usd.toFixed(2)})` : " (dry run)"}`,
    `${reason}`,
    "mission",
    taskBinding(m, t),
  );
}

/** Local work: Yusuf's plan step and the consolidated report. No model, no outside call. */
async function runLocal(
  db: Db,
  m: MissionRow,
  t: TaskRow,
  tasks: TaskRow[],
): Promise<void> {
  if (t.work === "mission.plan") {
    const plan = json<MissionPlan | null>(m.plan, null);
    await moveTask(
      db,
      m,
      t,
      "completed",
      MISSION_COORDINATOR,
      {},
      "Plan approved; assignments go out",
    );
    for (const x of tasks.filter(
      (x) =>
        json<string[]>(x.depends_on, []).includes(t.plan_key) &&
        x.kind !== "approval_gate",
    ))
      await writeMessage(db, m, {
        message_id: `assign-${x.id}-${x.attempts + 1}`,
        task_id: x.id,
        from_task: t.id,
        to_task: x.id,
        source_department: "agent_operations",
        source_agent: MISSION_COORDINATOR,
        target_department: x.department,
        target_agent: x.agent_id,
        message_type: "task_assignment",
        objective: x.title,
        status: "sent",
        summary: short(`${plan?.summary ?? m.objective}`, 4000),
        findings: [],
        deliverable_ids: json<string[]>(x.deliverables, []),
        evidence_refs: [],
        dependencies: json<string[]>(x.depends_on, []),
        approval_required: false,
      });
    return;
  }
  if (t.work === "itops.verify") {
    await runIncidentVerify(db, m, t);
    return;
  }
  // mission.report: consolidate the latest version of every deliverable, with its verification.
  const rows = await db.query<{
    deliverable_key: string;
    version: number;
    title: string;
    verified: boolean;
    dry_run: boolean;
    task_id: string | null;
    summary: string | null;
    evidence: unknown;
  }>(
    `SELECT DISTINCT ON (deliverable_key) deliverable_key, version, title, verified, dry_run, task_id, summary, evidence FROM atlas.mission_deliverables WHERE mission_id = $1 ORDER BY deliverable_key, version DESC`,
    [m.id],
  );
  const failed = tasks.filter(
    (x) =>
      x.state === "failed" || x.state === "blocked" || x.state === "cancelled",
  );
  const revisions = tasks.reduce((s, x) => s + x.revisions, 0);
  const spent = tasks.reduce((s, x) => s + x.cost_usd, 0);
  const lines = [
    `${m.code} ${m.title}: ${m.mode === "dry_run" ? "DRY RUN (simulated outputs, nothing verified)" : "live"}.`,
    `Deliverables: ${rows.map((x) => `${x.title} v${x.version} (${x.dry_run ? "simulated" : x.verified ? "verified" : "unverified"})`).join("; ") || "none"}.`,
    `Revisions requested by reviews: ${revisions}. Failed or cancelled tasks: ${failed.map((x) => x.plan_key).join(", ") || "none"}. Cost: $${spent.toFixed(2)} of $${m.budget_usd.toFixed(2)} [estimate: Atlas's recorded step costs].`,
  ];
  // The brief is built from every step's own result, in plan order, not from summaries of summaries
  // (Khaneil, 2026-12-17 "finish what's missing" #4). Each step gets an equal share of the 4,000 characters.
  const made = rows
    .flatMap((x) => json<{ kind?: string; ref?: string; title?: string }[]>(x.evidence, []))
    .filter((e) => e.kind === "file" && typeof e.ref === "string" && /^https:\/\//.test(e.ref));
  const files = [...new Map(made.map((e) => [e.ref!, e])).values()].slice(0, 8);
  const steps = tasks
    .filter((x) => x.id !== t.id && x.kind !== "approval_gate")
    .map((x) => ({ x, summary: rows.find((r) => r.task_id === x.id && r.summary)?.summary ?? "" }))
    .filter((st) => st.summary);
  const fileLine = files.length ? `Made files (check them before anything goes out): ${files.map((f) => `${f.title ?? "file"} ${f.ref}`).join("; ")}.` : "";
  const room = 3950 - lines.join("\n").length - fileLine.length - 30;
  const share = steps.length ? Math.max(100, Math.floor(room / steps.length) - 45) : 0;
  const clipTo = (v: string, n: number) => {
    const one = v.replace(/^Computed by Atlas from the inputs below \(code, not the model\):\n/, "Computed: ").replace(/\s+/g, " ").trim();
    return one.length > n ? `${one.slice(0, n - 1)}…` : one;
  };
  if (steps.length) lines.push("What each step found:", ...steps.map((st) => `- ${st.x.title}: ${clipTo(st.summary, share)}`));
  if (fileLine) lines.push(fileLine);
  // Close with what the steps' own records support: their sources, the lowest confidence they stated, the next step.
  const sources = stepSources(rows.filter((x) => !x.dry_run).flatMap((x) => json<{ kind?: string; ref?: string; title?: string }[]>(x.evidence, [])));
  const closing = reportClosing(
    steps.map((st) => st.summary),
    sources.length,
    reportNextStep({ dryRun: m.mode === "dry_run", failedSteps: failed.map((x) => x.plan_key), unverified: rows.filter((x) => !x.dry_run && !x.verified).map((x) => x.title) }),
  );
  const tail = closing.join("\n");
  const reportId = await addDeliverable(
    db,
    m,
    t,
    "executive-report",
    `${short(lines.join("\n"), 4000 - tail.length - 1)}\n${tail}`,
    [{ kind: "task", ref: `mission:${m.id}` }, ...files.map((f) => ({ kind: "file", ref: f.ref!, ...(f.title ? { title: f.title } : {}) })), ...sources],
    false,
  );
  await checkFiled(db, m, [reportId]);
  await moveTask(
    db,
    m,
    t,
    "completed",
    MISSION_COORDINATOR,
    {},
    "Report consolidated",
  );
}

/**
 * OPS-001: Atlas's own check of the agents' findings against the answer key (fixed rules, no model). Live
 * results only: a dry run's simulated text proves nothing, so it is filed as simulated and unverified.
 */
async function runIncidentVerify(db: Db, m: MissionRow, t: TaskRow): Promise<void> {
  const rows = await db.query<{ deliverable_key: string; summary: string | null }>(
    `SELECT DISTINCT ON (deliverable_key) deliverable_key, summary FROM atlas.mission_deliverables WHERE mission_id = $1 AND dry_run = false ORDER BY deliverable_key, version DESC`,
    [m.id],
  );
  const text = (key: string) => rows.find((r) => r.deliverable_key === key)?.summary ?? "";
  const result = verifyIncidentFindings({
    triage: text("incident-triage"),
    security: text("security-cause-assessment"),
    rootCause: text("root-cause-analysis"),
    remediation: text("remediation-plan"),
  });
  const live = m.mode === "live";
  const summary = live ? verificationSummary(result) : "Dry run: there are no real findings to check, so nothing was verified.";
  await checkFiled(db, m, [await addDeliverable(db, m, t, "incident-verification", summary, [{ kind: "task", ref: `mission:${m.id}` }], live && result.passed)]);
  await moveTask(db, m, t, "completed", MISSION_COORDINATOR, {}, live ? (result.passed ? "Findings verified against the answer key" : "Findings failed the answer-key check") : "Dry run: nothing to verify");
}

async function addDeliverable(
  db: Db,
  m: MissionRow,
  t: TaskRow,
  key: string,
  summary: string,
  evidence: unknown[],
  verified: boolean,
  check?: { reason: string; factCheck: FactCheck | null },
): Promise<string | null> {
  const d = DELIVERABLES[key];
  const [row] = await db.query<{ id: string }>(
    `INSERT INTO atlas.mission_deliverables (mission_id, task_id, deliverable_key, version, title, format, summary, evidence, verified, verification, dry_run, created_by)
     VALUES ($1, $2, $3, (SELECT coalesce(max(version), 0) + 1 FROM atlas.mission_deliverables WHERE mission_id = $1 AND deliverable_key = $3), $4, $5, $6, $7::jsonb, $8, $9::jsonb, $10, $11)
     RETURNING id`,
    [
      m.id,
      t.id,
      key,
      d?.label ?? key,
      d?.format ?? "md",
      short(summary, 4000),
      JSON.stringify(evidence),
      verified && m.mode === "live",
      JSON.stringify({
        checkedAt: new Date().toISOString(),
        verified: verified && m.mode === "live",
        ...(check ? { reason: check.reason, factCheck: check.factCheck } : {}),
      }),
      m.mode === "dry_run",
      t.agent_id,
    ],
  );
  return row?.id ?? null;
}

/**
 * Runs the free rules check on live deliverables once a step has filed them all, so the "each deliverable
 * has its own content" check sees every sibling (Khaneil's pick, 2026-12-31). It only records a failure for
 * the receipt and outcome card: it never assigns reviewers, opens Task Center items, spends or blocks
 * acceptance, and a problem in it never fails the mission step.
 */
async function checkFiled(db: Db, m: MissionRow, ids: ReadonlyArray<string | null>): Promise<void> {
  const filed = ids.filter((x): x is string => !!x);
  if (m.mode !== "live" || !filed.length) return;
  const [r] = await db.query<{ t: string | null }>("SELECT to_regclass('atlas.deliverable_reviews')::text AS t");
  if (!r?.t) return;
  for (const id of filed) {
    try {
      await checkOnArrival(db, id);
    } catch (e) {
      console.warn(`Atlas's rules check on deliverable ${id} didn't run: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

const UNCLEAR_SEND =
  "Atlas couldn't tell whether n8n received this task, and no report came back in time. It wasn't sent again, so the work can't run twice. Check the orchestrator's executions in n8n, then press Retry if nothing ran.";

/** Whether this attempt's send got an unclear answer (a time-out or a server error) and no report since. */
async function sendWasUnclear(db: Db, t: TaskRow): Promise<boolean> {
  if (!t.idempotency_key) return false;
  const r = await db.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM atlas.mission_events WHERE task_id = $1 AND kind = 'task.send_unclear' AND event_key = $2",
    [t.id, `send:${t.idempotency_key}`],
  );
  return (r[0]?.n ?? 0) > 0;
}

/** Live: build the claimed attempt's envelope inside the claim's transaction; it is sent after commit. */
async function prepareLive(d: Deps, db: Db, m: MissionRow, t: TaskRow, nonce: string, lease: string, outbox: PendingSend[]): Promise<boolean> {
  if (!d.live || !d.adapter?.configured) {
    await failAttempt(d, db, m, t, "Live dispatch is switched off or the orchestrator's keys aren't set.", true);
    return true;
  }
  const envelope: MissionEnvelope = {
    schema_version: SCHEMA_VERSION,
    message_type: "task_assignment",
    message_id: `assign-${t.id}-${t.attempts}-${nonce.slice(0, 8)}`,
    mission_id: m.id,
    mission_code: m.code,
    task_id: t.id,
    task_key: t.plan_key,
    title: t.title,
    objective: m.objective,
    department: t.department,
    agent_id: t.agent_id,
    work: t.work,
    deliverables: json<string[]>(t.deliverables, []),
    acceptance: json<string[]>(t.acceptance, []),
    findings_to_address: json<string[]>(t.findings, []),
    allowed_tools: allowedTools(t.work, t.agent_id),
    max_cost_usd: t.max_cost_usd,
    attempt: t.attempts,
    idempotency_key: t.idempotency_key!,
    nonce,
    correlation_id: m.correlation_id,
    callback_path: "/api/hooks/mission-message",
    deadline: lease,
  };
  // The eight pre-execution questions (Enterprise Intelligence Framework, section 9): an assignment
  // nobody could verify, or for an agent with no professional profile, goes back to its planner.
  const assignment: Assignment = {
    agentId: t.agent_id,
    objective: m.objective,
    title: t.title,
    work: t.work,
    deliverables: envelope.deliverables,
    acceptance: envelope.acceptance,
    allowedTools: envelope.allowed_tools,
    maxCostUsd: t.max_cost_usd,
    toolFree: !!workKind(t.work)?.anyAgent && workKind(t.work)?.tools.length === 0,
  };
  const upstream = await upstreamResults(db, t);
  if (upstream.length) envelope.upstream_results = upstream;
  if (BUSINESS_DATA_WORK.has(t.work)) {
    const data = await businessData(db);
    if (data) envelope.business_data = data;
  }
  const readiness = assignmentReadiness(assignment);
  if (!readiness.ready) {
    await failAttempt(d, db, m, t, `Not sent: the assignment isn't defined well enough to run. ${readiness.missing.join(" ")}`, false, true);
    return true;
  }
  const brief = professionalBrief(assignment);
  if (brief) envelope.professional_brief = brief;
  const classification = json<MissionPlan | null>(m.plan, null)?.classification ?? "business";
  const memory = await memoryForMission(db, { missionId: m.id, missionCode: m.code, planKey: t.plan_key, title: t.title, work: t.work, agentId: t.agent_id, attempt: t.attempts, objective: m.objective, classification, goalId: m.goal_id });
  if (memory) envelope.memory_context = { note: memory.note, trusted: memory.trusted, leads: memory.leads, evidence: memory.evidence, evidence_reasons: memory.evidence_reasons, retrieval_mode: memory.retrieval_mode };
  const sales = await salesSignal(db, t.work);
  if (sales) envelope.sales_signal = sales;
  const record = await trackRecord(db, m.id, t.agent_id, t.work);
  if (record) envelope.track_record = record;
  if (isItOpsWork(t.work)) envelope.evidence_pack = packText();
  outbox.push({ missionId: m.id, taskId: t.id, attempt: t.attempts, envelope });
  return true;
}

/**
 * Sends one committed claim, then records the answer against that exact attempt. Nothing here holds
 * a lock during the network call. If the task moved on meanwhile (its report already arrived, or
 * Khaneil cancelled it), the answer is only logged.
 */
async function sendClaimed(d: Deps, s: PendingSend): Promise<void> {
  const key = s.envelope.idempotency_key;
  const stopped = await d.stop().catch(() => "The emergency stop state can't be read, so nothing is sent.");
  const answer: DispatchAnswer = stopped
    ? { state: "refused", error: `Not sent: ${stopped}` }
    : !d.adapter
      ? { state: "refused", error: "Live dispatch is switched off or the orchestrator's keys aren't set." }
      : await d.adapter.dispatch(s.envelope).catch((e: unknown): DispatchAnswer => ({ state: "unknown", error: e instanceof Error ? e.message : String(e) }));
  await d.db.tx(async (db) => {
    const m = await missionRow(db, s.missionId, true);
    const t = (await tasksOf(db, s.missionId)).find((x) => x.id === s.taskId);
    const current = !!t && (t.state === "dispatching" || t.state === "running") && t.attempts === s.attempt && t.idempotency_key === key;
    if (answer.state === "refused" && current && t) {
      // A stop that came on after the claim isn't the task's fault: it times out and retries later.
      if (stopped) await failAttempt(d, db, m, t, answer.error, true);
      // readAnswer only calls a 4xx other than 408/429 a refusal: the same send would be refused again.
      else await failAttempt(d, db, m, t, answer.error, false, true);
      return;
    }
    const kind = answer.state === "accepted" ? "task.sent" : answer.state === "unknown" ? "task.send_unclear" : "task.send_refused_late";
    const channel = d.adapter?.channel?.(s.envelope.work) ?? "n8n";
    const accepted = channel === "cloud-worker" ? `Queued for the cloud worker (attempt ${s.attempt})` : `Accepted by the orchestrator (attempt ${s.attempt})`;
    const detail = answer.state === "accepted" ? accepted : answer.error;
    await logEvent(db, { missionId: s.missionId, taskId: s.taskId, kind, actor: channel, detail, key: `send:${key}` });
  });
}

/** Claim and send one attempt. In a dry run the "send" is a simulated report through the normal message path. */
async function dispatch(
  d: Deps,
  db: Db,
  m: MissionRow,
  t: TaskRow,
  outbox: PendingSend[],
): Promise<boolean> {
  const attempt = t.attempts + 1;
  const nonce = randomHex(d);
  const sends = await db.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM atlas.mission_events WHERE task_id = $1 AND kind = 'task.dispatched'",
    [t.id],
  );
  const key = dispatchKey(m.id, t.plan_key, (sends[0]?.n ?? 0) + 1);
  const lease = new Date(
    nowOf(d) + MISSION_LIMITS.taskTimeoutSeconds * 1000,
  ).toISOString();
  // The claim: only one request moves this exact attempt from ready to dispatching.
  const claimed = await db.query<{ id: string }>(
    "UPDATE atlas.mission_tasks SET state = 'dispatching', attempts = $3, idempotency_key = $4, nonce_hash = $5, lease_until = $6, blocked_reason = NULL, error = NULL WHERE id = $1 AND state = 'ready' AND attempts = $2 RETURNING id",
    [t.id, t.attempts, attempt, key, await sha256(nonce), lease],
  );
  if (!claimed.length) return false;
  await logEvent(db, {
    missionId: m.id,
    taskId: t.id,
    kind: "task.dispatched",
    from: "ready",
    to: "dispatching",
    actor: MISSION_COORDINATOR,
    detail: `Attempt ${attempt} to ${t.agent_id}${m.mode === "dry_run" ? " (dry run)" : ""}`,
    key: `dispatch:${key}`,
  });
  t.state = "dispatching";
  t.attempts = attempt;
  t.idempotency_key = key;
  if (m.mode !== "dry_run") return prepareLive(d, db, m, t, nonce, lease, outbox);
  const script = d.dryRun ?? (() => ({ kind: "complete" as const }));
  const answer = script({
    key: t.plan_key,
    kind: t.kind,
    work: t.work,
    attempt,
    revisions: t.revisions,
  });
  if (answer.kind === "hold") return true;
  const reviewed = t.reviews
    ? (await tasksOf(db, m.id)).find((x) => x.plan_key === t.reviews)
    : undefined;
  const base: Omit<
    MissionMessage,
    | "message_id"
    | "message_type"
    | "status"
    | "summary"
    | "findings"
    | "deliverable_ids"
    | "evidence_refs"
  > = {
    schema_version: SCHEMA_VERSION,
    mission_id: m.id,
    task_id: t.id,
    source_department: t.department,
    source_agent: t.agent_id,
    target_department: "executive",
    target_agent: MISSION_COORDINATOR,
    objective: t.title,
    dependencies: [],
    approval_required: false,
    correlation_id: m.correlation_id,
    attempt,
    idempotency_key: key,
    nonce,
    execution_id: `dry-run-${t.id.slice(0, 8)}-${attempt}`,
    cost_usd: 0,
    dry_run: true,
    sent_at: iso(d),
  };
  await receiveIn(
    d,
    db,
    m,
    {
      ...base,
      message_id: `dry-ack-${t.id}-${attempt}-${nonce.slice(0, 8)}`,
      message_type: "task_acknowledgment",
      status: "acknowledged",
      summary: "Dry run: task received.",
      findings: [],
      deliverable_ids: [],
      evidence_refs: [],
    },
    "agent",
  );
  const label = workKind(t.work)?.label ?? t.work;
  if (answer.kind === "fail")
    await receiveIn(
      d,
      db,
      m,
      {
        ...base,
        message_id: `dry-fail-${t.id}-${attempt}-${nonce.slice(0, 8)}`,
        message_type: "failure_notification",
        status: "failed",
        summary: `Dry run: ${answer.error}`,
        findings: [answer.error],
        deliverable_ids: [],
        evidence_refs: [],
      },
      "agent",
    );
  else if (answer.kind === "changes" && reviewed)
    await receiveIn(
      d,
      db,
      m,
      {
        ...base,
        message_id: `dry-rev-${t.id}-${attempt}-${nonce.slice(0, 8)}`,
        message_type: "revision_request",
        status: "changes_requested",
        target_department: reviewed.department,
        target_agent: reviewed.agent_id,
        summary: `Dry run: ${label} found issues for ${reviewed.title}.`,
        findings: answer.findings,
        deliverable_ids: [],
        evidence_refs: [{ kind: "task", ref: `dry-run:${t.id}:${attempt}` }],
      },
      "agent",
    );
  else
    await receiveIn(
      d,
      db,
      m,
      {
        ...base,
        message_id: `dry-done-${t.id}-${attempt}-${nonce.slice(0, 8)}`,
        message_type: "completion_report",
        status: "completed",
        summary: `Dry run: simulated ${label}. No outside call, no model, no spend; this is not real work.`,
        findings: [],
        deliverable_ids: json<string[]>(t.deliverables, []),
        evidence_refs: [{ kind: "task", ref: `dry-run:${t.id}:${attempt}` }],
      },
      "agent",
    );
  return true;
}

// ---- Messages ----------------------------------------------------------------------------------

export interface Sender {
  role: "agent" | "department_lead" | "workflow" | "coordinator";
  /**
   * Atlas's own recheck of a model-free report, set only by the site's code (server/runtime/api.ts reran the
   * worker's rules on the records it served). Never read from a message: the hook builds its Sender itself.
   */
  recheck?: Recheck;
  /**
   * The site itself answered this job's model call "deferred" (a free limit was used up and nothing ran), set
   * only by server/runtime/api.ts from the job row it wrote. Never read from a message. A failure report that
   * carries it waits for the limit to reset instead of counting as a failed attempt (ATLAS-AGENT-STD-001 2A).
   */
  deferral?: Deferral;
}

/** A free limit that resets: the work waits until `retryAt`. */
export interface Deferral {
  reason: string;
  retryAt: string;
}

/** The site reran the report's rules on the records it handed out and compared the results. */
export interface Recheck {
  matched: boolean;
  /** What was compared, and on a mismatch what differed. */
  detail: string;
}

/** A protocol message from outside the engine (Phase 2: n8n adapters with the callback key). */
export async function receiveMessage(
  d: Deps,
  raw: unknown,
  sender: Sender,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const parsed = parseMessage(raw);
  if (!parsed.ok)
    return { status: 400, body: { accepted: false, message: parsed.error } };
  const out = await d.db.tx(async (db) => {
    const m = await missionRow(db, parsed.value.mission_id, true).catch(
      () => null,
    );
    if (!m)
      return {
        status: 404,
        body: { accepted: false, message: "No such mission." },
      };
    return receiveIn(d, db, m, parsed.value, sender.role, parsed.suspicious, sender.recheck, sender.deferral);
  });
  // Move the mission on. A repeat of an applied report moves it on too: n8n retries when its first
  // call was cut off, and that first call may have stored the report but not finished this step
  // (ATLAS-002, 2026-12-04: the report step stayed pending). The report is already stored, so a
  // failure here doesn't turn the answer into an error; it is recorded, and the scheduled
  // reconciliation (or Check now) moves the mission on.
  if (out.status === 200 && (out.body.applied || out.body.duplicate)) {
    try {
      await advance(d, parsed.value.mission_id);
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      await d.db
        .query(
          "INSERT INTO atlas.mission_events (mission_id, kind, actor, detail) VALUES ($1, 'mission.advance_failed', 'Atlas', $2)",
          [parsed.value.mission_id, short(`The report was stored, but moving the mission on failed: ${why}`, 500)],
        )
        .catch(() => undefined);
      return { status: 200, body: { ...out.body, advanced: false } };
    }
  }
  return out;
}

async function receiveIn(
  d: Deps,
  db: Db,
  m: MissionRow,
  msg: MissionMessage,
  role: Sender["role"],
  suspicious: string[] = [],
  recheck?: Recheck,
  deferral?: Deferral,
): Promise<{ status: number; body: Record<string, unknown> }> {
  // A repeated message changes nothing and gets the same answer.
  const fresh = await logEvent(db, {
    missionId: m.id,
    taskId: null,
    kind: `message.${msg.message_type}`,
    actor: msg.source_agent,
    detail: short(msg.summary || msg.message_type, 300),
    key: `msg:${msg.message_id}`,
  });
  if (!fresh)
    return {
      status: 200,
      body: { accepted: true, duplicate: true, applied: false },
    };
  if (msg.correlation_id !== m.correlation_id)
    return refuse(db, m, msg, "The correlation id isn't this mission's.");
  const tasks = await tasksOf(db, m.id);
  const t = tasks.find((x) => x.id === msg.task_id);
  if (!t) return refuse(db, m, msg, "No such task in this mission.");
  const neighbours = new Set<string>();
  const deps = json<string[]>(t.depends_on, []);
  for (const x of tasks)
    if (
      deps.includes(x.plan_key) ||
      json<string[]>(x.depends_on, []).includes(t.plan_key) ||
      x.plan_key === t.reviews
    )
      neighbours.add(x.department);
  const route = checkRoute(msg, {
    task: {
      id: t.id,
      department: t.department,
      agentId: t.agent_id,
      kind: t.kind,
      reviews: t.reviews,
    },
    neighbours,
    senderRole: role,
  });
  if (!route.ok) return refuse(db, m, msg, route.error);
  if (m.state !== "RUNNING" && m.state !== "BLOCKED")
    return refuse(
      db,
      m,
      msg,
      `The mission is ${m.state}; nothing is applied.`,
      409,
    );
  if (msg.dry_run && m.mode !== "dry_run")
    return refuse(
      db,
      m,
      msg,
      "A dry-run message can't report on a live mission.",
    );
  // Reports must answer the current attempt: same keys, and the one-time nonce sent with it.
  const reporting = [
    "task_acknowledgment",
    "completion_report",
    "failure_notification",
    "revision_request",
  ].includes(msg.message_type);
  if (reporting) {
    if (t.state !== "dispatching" && t.state !== "running")
      return refuse(
        db,
        m,
        msg,
        `The task is ${t.state}, not running; a late or repeated report is ignored.`,
        409,
      );
    if (
      msg.attempt !== t.attempts ||
      msg.idempotency_key !== t.idempotency_key ||
      !msg.nonce ||
      (await sha256(msg.nonce)) !== t.nonce_hash
    )
      return refuse(
        db,
        m,
        msg,
        "The report doesn't match the attempt Atlas sent (attempt, keys or nonce).",
      );
  }
  await writeMessage(db, m, {
    ...msg,
    from_task: t.id,
    to_task: null,
    suspicious: suspicious.length ? suspicious.join("; ") : null,
  });
  if (msg.execution_id)
    await db.query(
      "UPDATE atlas.mission_tasks SET external_execution_id = $2 WHERE id = $1",
      [t.id, short(msg.execution_id, 60)],
    );
  // Model usage goes to the append-only event log, so estimated (max_cost_usd) and actual cost,
  // calls and tokens can be compared per task without a schema change.
  if (msg.model_calls !== undefined || msg.input_tokens !== undefined || msg.output_tokens !== undefined)
    await logEvent(db, {
      missionId: m.id,
      taskId: t.id,
      kind: "task.usage",
      actor: t.agent_id,
      key: `usage:${t.id}:${msg.attempt ?? t.attempts}:${msg.message_type}`,
      detail: JSON.stringify({
        attempt: msg.attempt ?? t.attempts,
        model_calls: msg.model_calls ?? null,
        input_tokens: msg.input_tokens ?? null,
        output_tokens: msg.output_tokens ?? null,
        cost_usd: msg.cost_usd ?? null,
        estimated_max_usd: t.max_cost_usd,
      }),
    });
  const cost = msg.cost_usd ?? 0;
  if (cost > 0) {
    await db.query(
      "UPDATE atlas.mission_tasks SET cost_usd = cost_usd + $2 WHERE id = $1",
      [t.id, cost],
    );
    await db.query(
      "UPDATE atlas.missions SET spent_usd = spent_usd + $2 WHERE id = $1",
      [m.id, cost],
    );
  }

  switch (msg.message_type) {
    case "task_acknowledgment":
      if (t.state === "dispatching")
        await moveTask(db, m, t, "running", t.agent_id, {}, "Acknowledged");
      break;
    case "completion_report":
      await complete(d, db, m, t, tasks, msg, suspicious, recheck);
      break;
    case "failure_notification":
      // A free limit that resets (the site's own answer, never the worker's word) waits instead of failing:
      // ATLAS-021 sent the same quota-held crew 3 times a minute apart on Dec 30 and counted each as a failure.
      if (deferral) {
        await deferAttempt(d, db, m, t, deferral, msg.summary || deferral.reason);
        break;
      }
      // A refusal from the orchestrator that a retry can't fix (no grant, no adapter, wrong agent, budget too small)
      // fails now with "needs a fix first", instead of being re-sent until the tries run out (#8, 2026-12-17).
      {
        const text = msg.summary || msg.findings[0] || "The task failed.";
        // VELOCITY-001: a crew whose answer failed its own checks is sent the same input and the same checks
        // on a retry, so it fails the same way (0 of 2 such tasks ever recovered, 34 jobs; ATLAS-021 spent 3 crew
        // runs in 9 minutes on 2027-01-02). Stop after this attempt and keep the named checks, not just the count.
        if (failedOwnChecks(text)) {
          const checks = checkList(text, msg.findings);
          await failAttempt(d, db, m, t, checks ? `${text} ${checks}` : text, false, "checks");
          break;
        }
        await failAttempt(d, db, m, t, text, false, unfixableByRetry(text));
      }
      break;
    case "revision_request":
      // A review's send-back can arrive while Atlas still shows it as "dispatching" (n8n answers in one call),
      // so acknowledge it first, the way a completion report is; revise() then resets it to pending.
      if (t.state === "dispatching")
        await moveTask(db, m, t, "running", t.agent_id, {}, "Acknowledged with the report");
      await revise(db, m, t, tasks, msg);
      break;
    case "information_request":
      if (t.info_requests >= MISSION_LIMITS.maxInfoRequests)
        return {
          status: 409,
          body: {
            accepted: false,
            message: `This task already asked ${t.info_requests} questions; the limit is ${MISSION_LIMITS.maxInfoRequests}. Escalate instead.`,
          },
        };
      await db.query(
        "UPDATE atlas.mission_tasks SET info_requests = info_requests + 1 WHERE id = $1",
        [t.id],
      );
      break;
    case "risk_escalation":
      if (!["completed", "skipped", "cancelled", "failed"].includes(t.state))
        await moveTask(
          db,
          m,
          t,
          "blocked",
          t.agent_id,
          { blocked_reason: short(`Escalated: ${msg.summary}`, 1000) },
          "Risk escalated to Khaneil",
        );
      break;
    case "research_findings":
    case "organizational_recommendation":
      await proposeKnowledge(db, m, t, msg);
      break;
  }
  return { status: 200, body: { accepted: true, applied: true, suspicious } };
}

async function refuse(
  db: Db,
  m: MissionRow,
  msg: MissionMessage,
  reason: string,
  status = 403,
): Promise<{ status: number; body: Record<string, unknown> }> {
  await logEvent(db, {
    missionId: m.id,
    kind: "message.refused",
    actor: msg.source_agent,
    detail: `${msg.message_type}: ${reason}`,
  });
  return { status, body: { accepted: false, message: reason } };
}

/**
 * Whether a finished result counts as verified (Khaneil, 2026-12-17, "finish what's missing" #3). The engine's
 * own checks (deliverables present, evidence present, nothing suspicious) only say the report is well formed.
 * "Verified" now also needs the workflow's fact check: the cited pages were opened and every sourced claim
 * checked was supported. A result with no sources, or no fact check, is kept but stays unverified.
 */
export function verification(
  msg: Pick<MissionMessage, "evidence_refs" | "fact_check">,
  suspicious: readonly string[],
  recheck?: Recheck,
): { verified: boolean; reason: string; factCheck: FactCheck | null } {
  const fc = msg.fact_check ?? null;
  if (suspicious.length) return { verified: false, reason: "The report had text Atlas flagged.", factCheck: fc };
  // A model-free report from Atlas's own worker: verified only when Atlas reran the same rules on the records it
  // served and got the same findings (Khaneil's pick, 2026-12-22: "Recheck the numbers").
  if (recheck)
    return recheck.matched
      ? { verified: true, reason: `Atlas reran the same rules on the records it handed the worker: ${recheck.detail}`, factCheck: fc }
      : { verified: false, reason: `Atlas's recheck didn't match the report: ${recheck.detail}`, factCheck: fc };
  if (!msg.evidence_refs.some((e) => e.kind === "url"))
    return { verified: false, reason: "No sources to check: general knowledge only.", factCheck: fc };
  if (!fc) return { verified: false, reason: "Sources were cited but not fact-checked.", factCheck: null };
  if (fc.unsupported.length)
    return { verified: false, reason: `${fc.unsupported.length} of ${fc.checked} checked claims weren't supported by their sources.`, factCheck: fc };
  if (!factCheckPassed(fc)) return { verified: false, reason: "The fact check couldn't confirm any claim.", factCheck: fc };
  return { verified: true, reason: `${fc.supported} of ${fc.checked} sourced claims checked against their pages${fc.unclear ? `, ${fc.unclear} unclear` : ""}.`, factCheck: fc };
}

/** Atlas's own checks on a completion report. A model's "done" is never enough. */
export function verifyReport(
  m: MissionRow,
  t: TaskRow,
  msg: MissionMessage,
): string[] {
  const problems: string[] = [];
  const need = json<string[]>(t.deliverables, []);
  const missing = need.filter((x) => !msg.deliverable_ids.includes(x));
  if (missing.length)
    problems.push(`Missing deliverables: ${missing.join(", ")}.`);
  const w = workKind(t.work);
  if (w?.evidence) {
    // Task links and cited Atlas memory say what ran or what was read, not what was found.
    const real = msg.evidence_refs.filter((e) => e.kind !== "task" && e.kind !== "memory");
    if (m.mode === "live" && !real.length)
      problems.push(
        "No evidence Atlas can check (sources, run ids, files or commits).",
      );
    if (m.mode === "dry_run" && !msg.evidence_refs.length)
      problems.push("No evidence reference.");
  }
  // A step that makes things has to show them: at least one made file Atlas can open.
  if (w?.makes && m.mode === "live" && !msg.evidence_refs.some((e) => e.kind === "file" && /^https:\/\//.test(e.ref)))
    problems.push("No made file Atlas can open (a link to the file it rendered).");
  return problems;
}

async function complete(
  d: Deps,
  db: Db,
  m: MissionRow,
  t: TaskRow,
  tasks: TaskRow[],
  msg: MissionMessage,
  suspicious: string[],
  recheck?: Recheck,
): Promise<void> {
  const problems = verifyReport(m, t, msg);
  if (problems.length)
    return failAttempt(
      d,
      db,
      m,
      t,
      `The result didn't pass Atlas's checks: ${problems.join(" ")}`,
      false,
    );
  if (t.state === "dispatching")
    await moveTask(
      db,
      m,
      t,
      "running",
      t.agent_id,
      {},
      "Acknowledged with the report",
    );
  // A review that fixes instead of rejecting passes with sourced corrections; they stay on the review task
  // for the next step to accept or reject, and show in the deliverable.
  const corrections = t.kind === "review" ? correctionsIn(msg.findings) : [];
  // A work step's cited findings are filed with its summary, so the result keeps the agent's own labels
  // ([S1], [assumption]) that the rules check and a reader look for (RELIABILITY-001 Phase 3).
  const cited = t.kind === "review" ? [] : findingsToFile(msg.findings);
  const summary = corrections.length
    ? `${short(msg.summary, 4000 - 40 - corrections.join("\n- ").length)}\n\nCorrections proposed:\n- ${corrections.join("\n- ")}`
    : cited.length
      ? `${short(msg.summary, 4000 - 20 - cited.join("\n- ").length)}\n\nFindings:\n- ${cited.join("\n- ")}`
      : msg.summary;
  const check = verification(msg, suspicious, recheck);
  const filed: Array<string | null> = [];
  for (const key of json<string[]>(t.deliverables, []))
    filed.push(
      await addDeliverable(
        db,
        m,
        t,
        key,
        summary,
        msg.evidence_refs,
        check.verified,
        check,
      ),
    );
  await checkFiled(db, m, filed);
  await moveTask(
    db,
    m,
    t,
    "completed",
    t.agent_id,
    {
      outcome: t.kind === "review" ? "passed" : null,
      lease_until: null,
      findings: JSON.stringify(corrections),
    },
    t.kind !== "review"
      ? "Result verified"
      : corrections.length
        ? `Review passed with ${corrections.length} correction${corrections.length === 1 ? "" : "s"} for the next step to accept or reject`
        : "Review passed",
  );
  // Handoffs: the result travels to each later task in another department.
  for (const x of tasks.filter(
    (x) =>
      json<string[]>(x.depends_on, []).includes(t.plan_key) &&
      x.department !== t.department,
  ))
    await writeMessage(db, m, {
      message_id: `handoff-${x.id}-${(t.idempotency_key ?? "").slice(-8)}`,
      task_id: x.id,
      from_task: t.id,
      to_task: x.id,
      source_department: t.department,
      source_agent: t.agent_id,
      target_department: x.department,
      target_agent: x.agent_id,
      message_type: "task_handoff",
      objective: x.title,
      status: "completed",
      summary: short(`${t.title} → ${x.title}`, 4000),
      findings: [],
      deliverable_ids: json<string[]>(t.deliverables, []),
      evidence_refs: msg.evidence_refs.slice(0, 10),
      dependencies: [t.plan_key],
      approval_required: x.kind === "approval_gate",
    });
  await proposeKnowledge(db, m, t, msg);
  if (m.mode === "live")
    await recordMissionOutcome(
      db,
      { missionCode: m.code, planKey: t.plan_key, agentId: t.agent_id, attempt: t.attempts },
      "succeeded",
      msg.evidence_refs.filter((e) => e.kind === "memory").map((e) => e.ref),
    );
}

async function proposeKnowledge(
  db: Db,
  m: MissionRow,
  t: TaskRow,
  msg: MissionMessage,
): Promise<void> {
  const k = knowledgeFromReport(msg, {
    missionId: m.id,
    taskKey: t.plan_key,
    work: t.work,
    attempt: t.attempts,
    dryRun: m.mode === "dry_run",
  });
  if (!k.ok) return;
  for (const x of k.drafts)
    await db.query(
      `INSERT INTO atlas.memory_items (category, kind, title, content, tags, area, agent_id, source_kind, source_ref, source_url, verification, origin, created_by, updated_by, mission_id, task_key, review_at)
       VALUES ('operational', $1, $2, $3, $4, $5, $6, 'task', $7, $8, 'unverified', 'agent', $9, $9, $10, $11, now() + interval '90 days')`,
      [
        x.kind,
        x.title,
        x.content,
        x.tags,
        x.area,
        x.agentId,
        x.sourceRef,
        x.sourceUrl,
        x.createdBy,
        m.id,
        `mission.${t.plan_key}`.slice(0, 160),
      ],
    );
}

/** The orchestrator's "nothing ran" refusals (n8n Check envelope): retrying sends the same task to the same refusal. */
export function unfixableByRetry(text: string): boolean {
  return /\bso nothing ran\b|\bnothing ran for\b|\badapter is built\b|does not do "|is not granted|too small for one model call/i.test(text);
}

/**
 * The crew ran, and its answer failed its own quality checks (or used all its steps without an answer that
 * passed them). The worker sends the same input and the same checks on a retry, so it fails the same way.
 */
export function failedOwnChecks(text: string): boolean {
  return /\b\d+ check\(s\) failed\b|without an answer that passed its checks/i.test(text);
}

/**
 * The checks behind a quality failure, in plain words: repeats of one check on numbered items
 * ("security_review.F1.evidence", "...F2.evidence") read as one line with a count. Empty when the worker sent none.
 */
export function checkList(summary: string, findings: readonly string[], max = 5): string {
  const counts = new Map<string, number>();
  for (const f of findings) {
    if (!f || f === summary) continue;
    const line = f
      .trim()
      .replace(/^(\w+): \1\.[A-Za-z]*\d+(?:\.(\w+))?: /, (_m, step: string, field?: string) => `${step}${field ? ` ${field}` : ""}: `)
      .replace(/[.\s]+$/, "");
    counts.set(line, (counts.get(line) ?? 0) + 1);
  }
  if (!counts.size) return "";
  const lines = [...counts].sort((a, b) => b[1] - a[1]).map(([line, n]) => (n > 1 ? `${line} (${n} times)` : line));
  const shown = lines.slice(0, max).join("; ");
  const more = lines.length > max ? `; and ${lines.length - max} more` : "";
  return `Failed checks: ${shown}${more}.`;
}

/** Deferrals one task may take before it fails like any other attempt, so a limit that never frees can't loop. */
export const MAX_DEFERRALS = 3;
/** The soonest a deferred task is sent again, whatever the limit's own reset time says. */
export const MIN_DEFER_MS = 5 * 60_000;

/** A ready task held until its limit resets: `lease_until` in the future marks the wait. */
export function waitingUntil(t: Pick<TaskRow, "state" | "lease_until">, now: number): number | null {
  if (t.state !== "ready" || !t.lease_until) return null;
  const at = Date.parse(String(ts(t.lease_until)));
  return Number.isFinite(at) && at > now ? at : null;
}

/**
 * The attempt didn't run because a free limit was used up (the site answered "deferred"). It goes back to
 * ready without counting as an attempt and isn't sent again before the limit resets. Past the mission's
 * deadline, or after MAX_DEFERRALS, it fails the normal way so it stays visible and never loops.
 */
async function deferAttempt(d: Deps, db: Db, m: MissionRow, t: TaskRow, x: Deferral, summary: string): Promise<void> {
  const now = nowOf(d);
  const at = new Date(Math.max(Date.parse(x.retryAt) || 0, now + MIN_DEFER_MS));
  const prior = await db.query<{ n: number }>(
    // Counted since Khaneil's last Retry, so a Retry gets the full allowance again.
    `SELECT count(*)::int AS n FROM atlas.mission_events WHERE task_id = $1 AND kind = 'task.deferred'
        AND id > COALESCE((SELECT max(id) FROM atlas.mission_events WHERE task_id = $1 AND kind = 'task.state' AND detail LIKE 'Retried by Khaneil%'), 0)`,
    [t.id],
  );
  const n = (prior[0]?.n ?? 0) + 1;
  const deadline = m.deadline ? Date.parse(String(ts(m.deadline))) : NaN;
  if (n > MAX_DEFERRALS)
    return failAttempt(d, db, m, t, `${summary} It was deferred ${MAX_DEFERRALS} times already, so Atlas stopped waiting; press Retry after the limit resets to wait again.`, false, true);
  if (Number.isFinite(deadline) && at.getTime() >= deadline)
    return failAttempt(d, db, m, t, `${summary} The limit resets after this mission's deadline, so it can't wait for it.`, false, true);
  const when = at.toISOString();
  const detail = `Deferred ${n} of ${MAX_DEFERRALS}: ${x.reason} Sent again after ${when}; not counted as a failed attempt.`;
  await moveTask(
    db,
    m,
    t,
    "ready",
    MISSION_COORDINATOR,
    // The attempt is handed back: deferrals never use up the task's tries (the next send gets a new key).
    { error: short(detail, 1000), lease_until: when, attempts: Math.max(0, t.attempts - 1) },
    detail,
  );
  t.attempts = Math.max(0, t.attempts - 1);
  t.lease_until = when;
  await logEvent(db, { missionId: m.id, taskId: t.id, kind: "task.deferred", actor: MISSION_COORDINATOR, detail, key: `defer:${t.idempotency_key ?? t.id}` });
}

async function failAttempt(
  d: Deps,
  db: Db,
  m: MissionRow,
  t: TaskRow,
  error: string,
  transient: boolean,
  /**
   * A refusal that retrying can't fix (a wrong key, an unpublished workflow): fail now, keep the other attempts.
   * "checks": the crew's answer failed its own checks, which a retry with the same input repeats.
   */
  permanent: boolean | "checks" = false,
): Promise<void> {
  const limit = MISSION_LIMITS.maxAttempts;
  if (permanent === "checks")
    error = `${error} Atlas didn't retry: the same work meets the same checks, so it would fail the same way and spend another run. Change the crew's instructions or the checks (Fix with Claude), then press Retry.`;
  else if (permanent)
    error = `${error} Atlas didn't retry: this needs a fix first (a key, a published workflow or the plan), then press Retry.`;
  if (!permanent && t.attempts < limit) {
    await moveTask(
      db,
      m,
      t,
      "ready",
      MISSION_COORDINATOR,
      { error: short(error, 1000), lease_until: null },
      `${transient ? "Timed out" : "Failed"}; retrying (attempt ${t.attempts} of ${limit})`,
    );
    return;
  }
  await moveTask(
    db,
    m,
    t,
    "failed",
    MISSION_COORDINATOR,
    { error: short(error, 1000), lease_until: null },
    permanent === "checks"
      ? `Failed its own checks on attempt ${t.attempts}; not retried`
      : permanent
        ? `Refused on attempt ${t.attempts}; not retried`
        : `Failed after ${t.attempts} attempts`,
  );
  if (m.mode === "live") {
    await recordMissionOutcome(db, { missionCode: m.code, planKey: t.plan_key, agentId: t.agent_id, attempt: t.attempts }, "failed");
    const l = lessonFromFailure({
      missionId: m.id,
      taskKey: t.plan_key,
      work: t.work,
      agentId: t.agent_id,
      attempt: t.attempts,
      error,
    });
    // One lesson per failure, not one per Retry: pressing Retry on a task that fails the same way
    // again used to save the same lesson each time (4 identical rows from ATLAS-002 on Dec 4).
    await db.query(
      `INSERT INTO atlas.memory_items (category, kind, title, content, tags, area, agent_id, source_kind, source_ref, verification, origin, created_by, updated_by, mission_id, error_class, review_at)
       SELECT 'operational', 'lesson', $1, $2, $3, $4, $5, 'task', $6, 'unverified', 'agent', $7, $7, $8, 'mission.task_failed', now() + interval '90 days'
        WHERE NOT EXISTS (SELECT 1 FROM atlas.memory_items WHERE retired_at IS NULL AND kind = 'lesson' AND mission_id = $8 AND source_ref = $6 AND title = $1 AND content = $2)`,
      [
        l.title,
        l.content,
        l.tags,
        l.area,
        l.agentId,
        l.sourceRef,
        l.createdBy,
        m.id,
      ],
    );
  }
  void d;
}

/** A review sent work back with findings: reopen the reviewed work, reset everything after it. */
async function revise(
  db: Db,
  m: MissionRow,
  review: TaskRow,
  tasks: TaskRow[],
  msg: MissionMessage,
): Promise<void> {
  const target = tasks.find((x) => x.plan_key === review.reviews);
  if (!target) return;
  if (target.revisions >= MISSION_LIMITS.maxRevisions) {
    // Out of revisions: the review stands as "changes requested" and the mission blocks for Khaneil.
    await moveTask(
      db,
      m,
      review,
      "completed",
      review.agent_id,
      { outcome: "changes_requested", lease_until: null },
      `Changes still requested after ${target.revisions} revisions`,
    );
    return;
  }
  const later = descendants(
    tasks.map((x) => ({
      key: x.plan_key,
      dependsOn: json<string[]>(x.depends_on, []),
    })),
    target.plan_key,
  );
  for (const x of tasks) {
    if (
      !later.has(x.plan_key) ||
      x.state === "pending" ||
      x.state === "cancelled"
    )
      continue;
    if (x.state === "awaiting_approval" && x.approval_id)
      await db.query(
        "UPDATE atlas.approvals SET status = 'cancelled', decided_at = now() WHERE id = $1 AND status = 'pending'",
        [x.approval_id],
      );
    await moveTask(
      db,
      m,
      x,
      "pending",
      MISSION_COORDINATOR,
      // A new round: the reviewer and later steps get fresh tries (the mission-wide model-call cap still
      // bounds the total). Without this, a review that used its tries sending work back could never re-check it.
      // Their old findings go too: a review's corrections belong to the version it reviewed.
      { outcome: null, lease_until: null, attempts: 0, findings: "[]" },
      `Reset: ${target.plan_key} is being revised`,
    );
  }
  await moveTask(
    db,
    m,
    target,
    "ready",
    MISSION_COORDINATOR,
    {
      revisions: target.revisions + 1,
      findings: JSON.stringify(msg.findings.slice(0, 20)),
      attempts: 0,
      outcome: null,
    },
    `Revision ${target.revisions + 1}: ${msg.findings.length} finding(s) from ${review.plan_key}`,
  );
}

// ---- Owner actions -----------------------------------------------------------------------------

export async function startMission(
  d: Deps,
  id: string,
  owner: string,
): Promise<void> {
  await d.db.tx(async (db) => {
    const m = await missionRow(db, id, true);
    if (m.state !== "APPROVED")
      throw new MissionRefusal(
        m.state === "AWAITING_APPROVAL"
          ? "Approve the mission in the Task Center first."
          : `The mission is ${m.state}.`,
      );
    await moveMission(
      db,
      m,
      "RUNNING",
      "owner.started",
      owner,
      "Khaneil started the mission",
    );
  });
  await advance(d, id);
}

export async function pauseMission(
  d: Deps,
  id: string,
  owner: string,
): Promise<void> {
  await d.db.tx(async (db) => {
    const m = await missionRow(db, id, true);
    if (
      !["AWAITING_APPROVAL", "APPROVED", "RUNNING", "BLOCKED"].includes(m.state)
    )
      throw new MissionRefusal(`A ${m.state} mission can't be paused.`);
    await moveMission(
      db,
      m,
      "PAUSED",
      "owner.paused",
      owner,
      "Paused by Khaneil",
      { resume: m.state },
    );
  });
}

export async function resumeMission(
  d: Deps,
  id: string,
  owner: string,
): Promise<void> {
  if (await d.stop().catch(() => "unknown"))
    throw new MissionRefusal(
      "The emergency stop is on (or can't be read); turn it off before resuming.",
    );
  await d.db.tx(async (db) => {
    const m = await missionRow(db, id, true);
    if (m.state !== "PAUSED" || !m.resume_state)
      throw new MissionRefusal(`The mission is ${m.state}, not paused.`);
    const plan = json<MissionPlan | null>(m.plan, null);
    const over = await ceilingCheck(d, { mode: m.mode, autonomy: m.autonomy, budgetUsd: m.budget_usd, tasks: plan?.tasks.length, deadline: null });
    if (over.length) throw new MissionRefusal(`${over.join(" ")} Raise the ceiling in Mission Control before resuming.`);
    await moveMission(
      db,
      m,
      m.resume_state,
      "owner.resumed",
      owner,
      "Resumed by Khaneil",
      { resume: null },
    );
  });
  await advance(d, id);
}

export async function cancelMission(
  d: Deps,
  id: string,
  owner: string,
): Promise<void> {
  await d.db.tx(async (db) => {
    const m = await missionRow(db, id, true);
    if (isTerminalMission(m.state))
      throw new MissionRefusal(`The mission is already ${m.state}.`);
    for (const t of await tasksOf(db, id)) {
      if (["completed", "skipped", "cancelled", "failed"].includes(t.state))
        continue;
      if (t.approval_id && t.state === "awaiting_approval")
        await db.query(
          "UPDATE atlas.approvals SET status = 'cancelled', decided_at = now() WHERE id = $1 AND status = 'pending'",
          [t.approval_id],
        );
      await moveTask(
        db,
        m,
        t,
        "cancelled",
        owner,
        { lease_until: null },
        "Mission cancelled",
      );
    }
    if (m.approval_id)
      await db.query(
        "UPDATE atlas.approvals SET status = 'cancelled', decided_at = now() WHERE id = $1 AND status = 'pending'",
        [m.approval_id],
      );
    // Cloud work the worker hasn't picked up yet is withdrawn too, so a cancelled mission never runs on Oracle
    // (ATLAS-CTRL-001 Phase 3). A job already claimed finishes; its report is kept as evidence only. Checked
    // first: a database without the runtime queue (0023) has nothing to withdraw, and a failed statement would
    // abort the whole cancel.
    const [queue] = await db.query<{ ok: boolean }>(
      "SELECT to_regclass('atlas.runtime_jobs') IS NOT NULL AS ok",
    );
    if (queue?.ok)
      await db.query(
        "UPDATE atlas.runtime_jobs SET state = 'cancelled', finished_at = now(), error = 'Mission cancelled before the worker picked it up.', envelope = envelope - 'nonce' WHERE mission_id = $1 AND state = 'queued'",
        [m.id],
      );
    await moveMission(
      db,
      m,
      "CANCELLED",
      "owner.cancelled",
      owner,
      "Cancelled by Khaneil",
    );
  });
}

/** Retry a failed or blocked task, optionally with another agent from the same department. Later work resets. */
export async function retryTask(
  d: Deps,
  id: string,
  taskId: string,
  owner: string,
  opts: { reassignTo?: string; note?: string } = {},
): Promise<void> {
  const r = await rosterMaps(d);
  await d.db.tx(async (db) => {
    const m = await missionRow(db, id, true);
    if (m.state !== "RUNNING" && m.state !== "BLOCKED" && m.state !== "REVIEW")
      throw new MissionRefusal(
        `A ${m.state} mission's tasks can't be retried.`,
      );
    const tasks = await tasksOf(db, id);
    const t = tasks.find((x) => x.id === taskId);
    if (!t) throw new MissionRefusal("No such task in this mission.", 404);
    if (t.kind === "approval_gate")
      throw new MissionRefusal(
        "Approval gates are decided in the Task Center, not retried.",
      );
    if (!["failed", "blocked", "completed"].includes(t.state))
      throw new MissionRefusal(
        `The task is ${t.state}; only failed, blocked or finished tasks can be retried.`,
      );
    const patch: Record<string, unknown> = {
      attempts: 0,
      error: null,
      blocked_reason: null,
      outcome: null,
    };
    if (opts.reassignTo && opts.reassignTo !== t.agent_id) {
      const dep = department(t.department)!;
      if (!mayWorkIn(dep, opts.reassignTo, r.projects))
        throw new MissionRefusal(
          `${opts.reassignTo} doesn't work in ${dep.name}.`,
          400,
        );
      const ready = r.readiness(opts.reassignTo);
      if (!mayTakeWork(ready.status))
        throw new MissionRefusal(`${opts.reassignTo} is ${ready.status}: ${ready.reason}`, 400);
      patch.agent_id = opts.reassignTo;
      patch.authorized_by = null; // an approval for one agent never covers another
    }
    const later = descendants(
      tasks.map((x) => ({
        key: x.plan_key,
        dependsOn: json<string[]>(x.depends_on, []),
      })),
      t.plan_key,
    );
    for (const x of tasks)
      if (
        later.has(x.plan_key) &&
        !["pending", "cancelled"].includes(x.state)
      ) {
        if (x.state === "awaiting_approval" && x.approval_id)
          await db.query(
            "UPDATE atlas.approvals SET status = 'cancelled', decided_at = now() WHERE id = $1 AND status = 'pending'",
            [x.approval_id],
          );
        await moveTask(
          db,
          m,
          x,
          "pending",
          owner,
          { outcome: null },
          `Reset: ${t.plan_key} is being redone`,
        );
      }
    await moveTask(
      db,
      m,
      t,
      "ready",
      owner,
      patch,
      `Retried by Khaneil${patch.agent_id ? `, reassigned to ${patch.agent_id}` : ""}${opts.note ? `: ${short(opts.note, 200)}` : ""}`,
    );
    if (m.state === "REVIEW")
      await moveMission(
        db,
        m,
        "RUNNING",
        "task.recovered",
        owner,
        "A task is being redone",
      );
  });
  await advance(d, id);
}

/** REVIEW -> COMPLETED: Khaneil accepts the report. */
export async function acceptMission(
  d: Deps,
  id: string,
  owner: string,
): Promise<void> {
  await d.db.tx(async (db) => {
    const m = await missionRow(db, id, true);
    if (m.state !== "REVIEW")
      throw new MissionRefusal(
        `The mission is ${m.state}; only a mission in review can be accepted.`,
      );
    await moveMission(
      db,
      m,
      "COMPLETED",
      "owner.accepted",
      owner,
      m.partial ? "Accepted as a partial completion" : "Accepted by Khaneil",
    );
  });
}

/**
 * REVIEW -> COMPLETED without Khaneil: only Yusuf's daily assessment, for the previous day's report, when the
 * next day's run files (Khaneil picked "Close it when the next run starts", card 2027-01-02). The event is
 * "standing.closed", never "owner.accepted", so nothing counts it as a report Khaneil accepted. Returns false
 * when the mission is no longer in review (Khaneil accepted or cancelled it himself).
 */
export async function closeStandingReview(d: Deps, id: string, actor: string, reason: string): Promise<boolean> {
  return d.db.tx(async (db) => {
    const m = await missionRow(db, id, true);
    if (m.state !== "REVIEW") return false;
    await moveMission(db, m, "COMPLETED", "standing.closed", actor, reason);
    return true;
  });
}

/**
 * Yusuf's "closed-mission steps" clean-up (self-repair plan, Khaneil allowed it 2026-12-31): a step still open
 * on a mission that already finished (COMPLETED or CANCELLED) can never run, so it is cancelled the same way
 * cancelMission cancels one, with its pending approval and its queued cloud job withdrawn and a timeline event
 * that names the clean-up. Nothing else changes, and at most `limit` steps move per call.
 */
export async function closeOrphanSteps(
  d: Deps,
  actor: string,
  limit = 50,
): Promise<{ missionCode: string; taskKey: string; from: string }[]> {
  return d.db.tx(async (db) => {
    const rows = await db.query<{ mission_id: string }>(
      `SELECT DISTINCT m.id AS mission_id FROM atlas.missions m JOIN atlas.mission_tasks t ON t.mission_id = m.id
        WHERE m.state IN ('COMPLETED', 'CANCELLED') AND t.state NOT IN ('completed', 'skipped', 'cancelled', 'failed')`,
    );
    const moved: { missionCode: string; taskKey: string; from: string }[] = [];
    for (const { mission_id } of rows) {
      const m = await missionRow(db, mission_id, true);
      if (!isTerminalMission(m.state)) continue;
      for (const t of await tasksOf(db, mission_id)) {
        if (moved.length >= limit) return moved;
        if (["completed", "skipped", "cancelled", "failed"].includes(t.state) || !canMoveTask(t.state, "cancelled")) continue;
        if (t.approval_id && t.state === "awaiting_approval")
          await db.query("UPDATE atlas.approvals SET status = 'cancelled', decided_at = now() WHERE id = $1 AND status = 'pending'", [t.approval_id]);
        const [queue] = await db.query<{ ok: boolean }>("SELECT to_regclass('atlas.runtime_jobs') IS NOT NULL AS ok");
        if (queue?.ok)
          await db.query(
            "UPDATE atlas.runtime_jobs SET state = 'cancelled', finished_at = now(), error = 'Step closed by Yusuf: its mission had already finished.', envelope = envelope - 'nonce' WHERE task_id = $1 AND state = 'queued'",
            [t.id],
          );
        await moveTask(db, m, t, "cancelled", actor, { lease_until: null }, `Closed by Yusuf's clean-up: the mission was already ${m.state}, so this step could never run (was ${t.state}).`);
        moved.push({ missionCode: m.code, taskKey: t.plan_key, from: t.state });
      }
    }
    return moved;
  });
}

/** BLOCKED -> REVIEW: keep what finished, cancel the rest, mark the mission partial. */
export async function closePartial(
  d: Deps,
  id: string,
  owner: string,
): Promise<void> {
  await d.db.tx(async (db) => {
    const m = await missionRow(db, id, true);
    if (m.state !== "BLOCKED")
      throw new MissionRefusal(
        "Only a blocked mission can be closed as a partial completion.",
      );
    for (const t of await tasksOf(db, id)) {
      if (["completed", "skipped", "cancelled"].includes(t.state)) continue;
      if (t.approval_id && t.state === "awaiting_approval")
        await db.query(
          "UPDATE atlas.approvals SET status = 'cancelled', decided_at = now() WHERE id = $1 AND status = 'pending'",
          [t.approval_id],
        );
      if (canMoveTask(t.state, "cancelled"))
        await moveTask(
          db,
          m,
          t,
          "cancelled",
          owner,
          { lease_until: null },
          "Closed as partial",
        );
    }
    await db.query("UPDATE atlas.missions SET partial = true WHERE id = $1", [
      id,
    ]);
    m.partial = true;
    await moveMission(
      db,
      m,
      "REVIEW",
      "owner.closed_partial",
      owner,
      "Closed as a partial completion",
    );
  });
}

/**
 * Reconcile every open mission: approvals, expired leases, the emergency stop. Never creates work;
 * starts only missions Khaneil approved and scheduled (startDueMissions).
 */
export async function tickAll(
  d: Deps,
  actor: string,
): Promise<{ checked: number }> {
  const due = await startDueMissions(d);
  const open = await d.db.query<{ id: string }>(
    "SELECT id FROM atlas.missions WHERE state IN ('AWAITING_APPROVAL', 'RUNNING', 'BLOCKED') ORDER BY updated_at LIMIT 20",
  );
  for (const m of open) await advance(d, m.id);
  void actor;
  return { checked: open.length + due.checked };
}

// ---- Scheduled starts (AUTO-001 step 1, migration 0024) -----------------------------------------

/** The actor recorded for anything the heartbeat does to a schedule. */
export const SCHEDULE_ACTOR = "mission-schedule";
const SCHEDULE_STATES: MissionState[] = ["AWAITING_APPROVAL", "APPROVED", "PAUSED"];
const instantMs = (v: unknown): number | null =>
  v === null || v === undefined ? null : v instanceof Date ? v.getTime() : Date.parse(String(v));
const missingSchedule = (e: unknown) => /column "(start_at|start_by|scheduled_by)"( of relation "[a-z_]+")? does not exist/i.test(e instanceof Error ? e.message : String(e));

/** Khaneil sets when an approved (or awaiting-approval) mission should start. Owner route only. */
export async function scheduleMission(d: Deps, id: string, owner: string, input: { startAt?: unknown; startBy?: unknown }): Promise<MissionSchedule> {
  const v = validateSchedule(input, nowOf(d));
  if (!v.ok) throw new MissionRefusal(v.problem, 400);
  const s = v.value;
  try {
    await d.db.tx(async (db) => {
      const m = await missionRow(db, id, true);
      if (!SCHEDULE_STATES.includes(m.state))
        throw new MissionRefusal(`A ${m.state} mission can't be scheduled. Only missions waiting for approval, approved or paused can.`, 409);
      const deadline = instantMs(m.deadline);
      if (deadline !== null && Date.parse(s.startAt) >= deadline) throw new MissionRefusal("The start time is after the mission's deadline.", 400);
      await db.query("UPDATE atlas.missions SET start_at = $2, start_by = $3, scheduled_by = $4 WHERE id = $1", [id, s.startAt, s.startBy, short(owner, 120)]);
      await logEvent(db, { missionId: id, kind: "schedule.set", actor: owner, detail: `Starts from ${s.startAt} until ${s.startBy} (UTC)` });
    });
  } catch (e) {
    if (missingSchedule(e)) throw new MissionRefusal("Scheduled starts need database migration 0024 first.", 503);
    throw e;
  }
  return s;
}

/** Khaneil takes a schedule off; the mission waits for him to press Start, as before. */
export async function unscheduleMission(d: Deps, id: string, owner: string): Promise<void> {
  try {
    await d.db.tx(async (db) => {
      await missionRow(db, id, true);
      const r = await db.query<{ id: string }>(
        "UPDATE atlas.missions SET start_at = NULL, start_by = NULL, scheduled_by = NULL WHERE id = $1 AND start_at IS NOT NULL RETURNING id",
        [id],
      );
      if (r.length) await logEvent(db, { missionId: id, kind: "schedule.cleared", actor: owner, detail: "Khaneil took the schedule off" });
    });
  } catch (e) {
    if (missingSchedule(e)) throw new MissionRefusal("Scheduled starts need database migration 0024 first.", 503);
    throw e;
  }
}

/** Why live work can't start now (ceiling, live switch, adapter); empty for a dry run the ceiling allows. */
async function startRefusals(d: Deps, m: MissionRow): Promise<string[]> {
  const out: string[] = [];
  if (m.mode === "live" && !d.live) out.push("Live missions are switched off (ATLAS_MISSIONS_LIVE).");
  if (m.mode === "live" && !d.adapter?.configured) out.push("The mission orchestrator's n8n keys aren't on the site.");
  const deadline = instantMs(m.deadline);
  out.push(...(await ceilingCheck(d, { mode: m.mode, autonomy: m.autonomy, budgetUsd: m.budget_usd, deadline: deadline === null ? null : new Date(deadline).toISOString() })));
  return out;
}

/**
 * Start scheduled missions whose time has come, one transaction each: the row is locked, the
 * schedule re-read, the admission check run (src/missions/schedule.ts) and the schedule cleared in the
 * same transaction as the start, so a second beat, a retry or a restart can't start it twice.
 * Before migration 0024 there are no schedules and this does nothing.
 */
export async function startDueMissions(d: Deps): Promise<{ checked: number; started: string[] }> {
  const now = nowOf(d);
  let due: { id: string; code: string; priority: string; start_at: unknown }[];
  try {
    due = await d.db.query(
      "SELECT id, code, priority, start_at FROM atlas.missions WHERE start_at IS NOT NULL AND start_at <= $1 ORDER BY start_at LIMIT 20",
      [new Date(now).toISOString()],
    );
  } catch (e) {
    if (missingSchedule(e)) return { checked: 0, started: [] };
    throw e;
  }
  const stop = await d.stop().catch(() => "The emergency stop state can't be read, so nothing starts.");
  const started: string[] = [];
  for (const r of dueOrder(due.map((x) => ({ ...x, startAt: instantMs(x.start_at) ?? now })))) {
    const result = await d.db.tx(async (db) => {
      const m = await missionRow(db, r.id, true);
      const [s] = await db.query<{ start_at: unknown; start_by: unknown; scheduled_by: string | null }>(
        "SELECT start_at, start_by, scheduled_by FROM atlas.missions WHERE id = $1",
        [r.id],
      );
      const startAt = instantMs(s?.start_at);
      const startBy = instantMs(s?.start_by);
      if (startAt === null || startBy === null || startAt > now) return null; // changed since the list was read
      let goal: { code: string; status: string; deadline: number | null } | null = null;
      if (m.goal_id) {
        const [g] = await db.query<{ code: string | null; status: string; target_date: string | null }>(
          "SELECT code, status, target_date::text AS target_date FROM atlas.goals WHERE id = $1",
          [m.goal_id],
        );
        goal = g ? { code: g.code ?? "The objective", status: g.status, deadline: g.target_date ? Date.parse(endOfDayNy(g.target_date)) : null } : { code: "The objective", status: "missing", deadline: null };
      }
      const [{ n }] = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM atlas.missions WHERE state = 'RUNNING'");
      const decision = decideScheduledStart(
        { state: m.state, startAt, startBy, deadline: instantMs(m.deadline), goal },
        { now, stop, refusals: m.state === "APPROVED" ? await startRefusals(d, m) : [], running: n, startedThisBeat: started.length },
      );
      const startIso = new Date(startAt).toISOString();
      const clear = () => db.query("UPDATE atlas.missions SET start_at = NULL, start_by = NULL, scheduled_by = NULL WHERE id = $1", [m.id]);
      if (decision.kind === "start") {
        await clear();
        await moveMission(db, m, "RUNNING", "schedule.started", SCHEDULE_ACTOR, `Scheduled start for ${startIso}, set by ${s.scheduled_by ?? "Khaneil"}`);
        return "started" as const;
      }
      if (decision.kind === "lapse") {
        await clear();
        await logEvent(db, { missionId: m.id, kind: "schedule.lapsed", actor: SCHEDULE_ACTOR, detail: decision.reason, key: deferralKey(m.id, startIso, `lapse-${decision.code}`) });
      } else if (decision.kind === "defer") {
        await logEvent(db, { missionId: m.id, kind: "schedule.deferred", actor: SCHEDULE_ACTOR, detail: decision.reason, key: deferralKey(m.id, startIso, decision.code) });
      }
      return null;
    });
    if (result === "started") started.push(r.id);
  }
  for (const id of started) await advance(d, id);
  return { checked: due.length, started };
}

// ---- Views -------------------------------------------------------------------------------------

/**
 * Measured results (Khaneil, 2026-12-17 "finish what's missing" #9): for a live mission in review or accepted,
 * its goal from the plan, the costing step's computed forecast, and what Stripe recorded for the mission's code
 * (atlas.commerce_payments.mission_code, net of refunds) since it was accepted. Null before 0018 is applied.
 */
export async function missionResults(db: Db, m: MissionRow, nowMs = Date.now()): Promise<MissionResults | null> {
  return (await missionResultsMany(db, [m], nowMs)).get(m.id) ?? null;
}

/** Results for every live mission in review or done, in three queries however many there are. */
async function missionResultsMany(db: Db, rows: readonly MissionRow[], nowMs = Date.now()): Promise<Map<string, MissionResults>> {
  const out = new Map<string, MissionResults>();
  const due = rows.filter((m) => m.mode === "live" && ["REVIEW", "COMPLETED"].includes(m.state));
  if (!due.length) return out;
  const [t] = await db.query<{ t: string | null }>("SELECT to_regclass('atlas.commerce_payments')::text AS t");
  if (!t?.t) return out;
  const latest = await db.query<{ mission_id: string; work: string; summary: string | null }>(
    `SELECT DISTINCT ON (d.mission_id, t.work) d.mission_id, t.work, d.summary FROM atlas.mission_deliverables d JOIN atlas.mission_tasks t ON t.id = d.task_id
      WHERE d.mission_id IN (SELECT jsonb_array_elements_text($1::jsonb)::uuid) AND t.work IN ('business.profitability', 'commercial.strategy') AND t.state = 'completed' AND NOT d.dry_run
      ORDER BY d.mission_id, t.work, d.created_at DESC`,
    [JSON.stringify(due.map((m) => m.id))],
  );
  const summaryOf = (id: string, work: string) => latest.find((r) => r.mission_id === id && r.work === work)?.summary ?? "";
  const payments = await db.query<{ mission_code: string | null; livemode: boolean; gross_cents: number; refund_cents: number; paid_on: string | null }>(
    `SELECT mission_code, livemode, gross_cents, refund_cents, to_char(paid_on, 'YYYY-MM-DD') AS paid_on
       FROM atlas.commerce_payments WHERE livemode OR mission_code IN (SELECT jsonb_array_elements_text($1::jsonb))`,
    [JSON.stringify(due.map((m) => m.code))],
  );
  for (const m of due) {
    const goal = parseGoal([m.objective, m.desired_outcome ?? "", typeof m.plan === "string" ? m.plan : JSON.stringify(m.plan ?? "")]);
    const forecast = parseForecast(summaryOf(m.id, "business.profitability"), summaryOf(m.id, "commercial.strategy"));
    const since = m.state === "COMPLETED" && m.completed_at ? String(ts(m.completed_at)).slice(0, 10) : null;
    // Sales tagged with the mission's code count first. Nothing tags a Stripe checkout with a mission yet, so until
    // one is tagged, every live Stripe sale since acceptance counts, and the summary says so.
    const tagged = payments.some((p) => p.mission_code === m.code);
    const sales = payments.filter((p) => p.livemode && (!tagged || p.mission_code === m.code) && (since === null || (p.paid_on !== null && p.paid_on >= since)));
    const customers = sales.filter((p) => Number(p.refund_cents) < Number(p.gross_cents)).length;
    const net = sales.reduce((n, p) => n + Number(p.gross_cents) - Number(p.refund_cents), 0);
    const first = sales.map((p) => p.paid_on).filter((d): d is string => !!d).sort()[0] ?? null;
    const day = since ? Math.max(0, Math.floor((nowMs - Date.parse(`${since}T00:00:00Z`)) / 86_400_000)) : null;
    const r = judgeResults(goal, forecast, { customers, netUsd: net / 100, firstPaidOn: first }, day);
    out.set(m.id, tagged ? r : { ...r, summary: `${r.summary} Counts every live Stripe sale${since ? " since acceptance" : ""}: none is tagged with ${m.code} yet.` });
  }
  return out;
}

export async function missionView(
  db: Db,
  id: string,
  names: Map<string, string> = new Map(),
): Promise<MissionView> {
  const m = await missionRow(db, id);
  const tasks = await tasksOf(db, id);
  // The goal's code, so the Explorer can link the mission to its objective. Read only when the mission
  // has a goal, so databases without migration 0007 still show missions.
  const goalCode = m.goal_id
    ? ((await db.query<{ code: string }>("SELECT code FROM atlas.goals WHERE id = $1", [m.goal_id]))[0]?.code ?? null)
    : null;
  const deliverables = await db.query<{
    task_id: string;
    deliverable_key: string;
  }>(
    "SELECT DISTINCT task_id, deliverable_key FROM atlas.mission_deliverables WHERE mission_id = $1",
    [id],
  );
  // Each task's latest live completion report: a work step's own findings live there, not in mission_tasks.findings.
  const reports = await db.query<{ from_task_id: string; findings: unknown }>(
    `SELECT DISTINCT ON (from_task_id) from_task_id, findings FROM atlas.department_handoffs
      WHERE mission_id = $1 AND from_task_id IS NOT NULL AND message_type = 'completion_report' AND status = 'completed' AND suspicious IS NULL AND NOT dry_run
      ORDER BY from_task_id, created_at DESC, message_id DESC`,
    [id],
  );
  return buildMissionView(m, tasks, { goalCode, deliverables, reports, freeAiOnly: await freeAiOnly(db, id), results: await missionResults(db, m) }, names);
}

interface ViewParts {
  goalCode: string | null;
  deliverables: { task_id: string; deliverable_key: string }[];
  reports: { from_task_id: string; findings: unknown }[];
  freeAiOnly: boolean;
  results: MissionResults | null;
}

/** One mission's view from rows already read: shared by the single read and the batched overview. */
function buildMissionView(m: MissionRow, tasks: TaskRow[], f: ViewParts, names: Map<string, string>): MissionView {
  const { goalCode, deliverables, reports } = f;
  const reportOf = new Map(reports.map((r) => [r.from_task_id, json<unknown[]>(r.findings, []).filter((f): f is string => typeof f === "string").slice(0, 20).map((f) => f.slice(0, 600))]));
  const views: MissionTaskView[] = tasks.map((t) => ({
    id: t.id,
    key: t.plan_key,
    title: t.title,
    kind: t.kind,
    department: t.department,
    work: t.work,
    agentId: t.agent_id,
    agentName:
      t.agent_id === "owner"
        ? EXECUTIVE_OWNER
        : (names.get(t.agent_id) ?? t.agent_id),
    state: t.state,
    dependsOn: json<string[]>(t.depends_on, []),
    reviews: t.reviews,
    runIf: json<RunCondition | null>(t.run_if, null),
    outcome: t.outcome,
    attempts: t.attempts,
    revisions: t.revisions,
    maxCostUsd: t.max_cost_usd,
    costUsd: t.cost_usd,
    approvalId: t.approval_id,
    externalExecutionId: t.external_execution_id,
    blockedReason: t.blocked_reason,
    error: t.error,
    findings: json<string[]>(t.findings, []),
    ...(reportOf.has(t.id) ? { reportFindings: reportOf.get(t.id) } : {}),
    deliverables: deliverables
      .filter((x) => x.task_id === t.id)
      .map((x) => x.deliverable_key),
    startedAt: ts(t.started_at),
    finishedAt: ts(t.finished_at),
    lifecycle: taskLifecycle(t),
  }));
  return {
    id: m.id,
    code: m.code,
    title: m.title,
    objective: m.objective,
    desiredOutcome: m.desired_outcome,
    sponsor: m.sponsor,
    coordinator: m.coordinator,
    state: m.state,
    lifecycle: missionLifecycle(m.state, tasks),
    stateReason: m.state_reason,
    priority: m.priority,
    autonomy: m.autonomy,
    mode: m.mode,
    budgetUsd: m.budget_usd,
    spentUsd: m.spent_usd,
    deadline: ts(m.deadline),
    constraints: json<string[]>(m.constraints, []),
    freeAiOnly: f.freeAiOnly,
    partial: m.partial,
    plan: json<MissionPlan | null>(m.plan, null),
    planProblems: json<string[]>(m.plan_problems, []),
    approvalId: m.approval_id,
    goalId: m.goal_id ?? null,
    results: f.results,
    goalCode,
    tasks: views,
    progress: {
      done: views.filter(
        (t) => t.state === "completed" || t.state === "skipped",
      ).length,
      total: views.length,
      blocked: views.filter(
        (t) => t.state === "blocked" || t.state === "failed",
      ).length,
      awaitingApproval:
        views.filter((t) => t.state === "awaiting_approval").length +
        (m.state === "AWAITING_APPROVAL" ? 1 : 0),
    },
    createdAt: ts(m.created_at)!,
    updatedAt: ts(m.updated_at)!,
    completedAt: ts(m.completed_at),
  };
}

/**
 * The views of many missions in a fixed number of queries (about 8, however many missions), not about 12
 * per mission. Mission Control's overview refreshes every minute in every open window, so the per-mission
 * reads used up most of the site's daily database allowance (Khaneil, 2026-12-30). Same result as
 * calling missionView for each id, in the same order; tested against it.
 */
export async function missionViews(db: Db, ids: readonly string[], names: Map<string, string> = new Map()): Promise<MissionView[]> {
  if (!ids.length) return [];
  const json = JSON.stringify([...ids]);
  const rows = await db.query<MissionRow>(`SELECT ${MISSION_COLS} FROM atlas.missions WHERE id IN (SELECT jsonb_array_elements_text($1::jsonb)::uuid)`, [json]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const tasks = await db.query<TaskRow>(
    `SELECT ${TASK_COLS} FROM atlas.mission_tasks t WHERE t.mission_id IN (SELECT jsonb_array_elements_text($1::jsonb)::uuid) ORDER BY t.mission_id, t.created_at, t.plan_key`,
    [json],
  );
  const goalIds = [...new Set(rows.map((r) => r.goal_id).filter((g): g is string => !!g))];
  const goals = goalIds.length ? await db.query<{ id: string; code: string }>("SELECT id, code FROM atlas.goals WHERE id IN (SELECT jsonb_array_elements_text($1::jsonb)::uuid)", [JSON.stringify(goalIds)]) : [];
  const deliverables = await db.query<{ mission_id: string; task_id: string; deliverable_key: string }>(
    "SELECT DISTINCT mission_id, task_id, deliverable_key FROM atlas.mission_deliverables WHERE mission_id IN (SELECT jsonb_array_elements_text($1::jsonb)::uuid)",
    [json],
  );
  const reports = await db.query<{ mission_id: string; from_task_id: string; findings: unknown }>(
    `SELECT DISTINCT ON (from_task_id) mission_id, from_task_id, findings FROM atlas.department_handoffs
      WHERE mission_id IN (SELECT jsonb_array_elements_text($1::jsonb)::uuid) AND from_task_id IS NOT NULL AND message_type = 'completion_report' AND status = 'completed' AND suspicious IS NULL AND NOT dry_run
      ORDER BY from_task_id, created_at DESC, message_id DESC`,
    [json],
  );
  const free = await db.query<{ mission_id: string; detail: string | null }>(
    "SELECT DISTINCT ON (mission_id) mission_id, detail FROM atlas.mission_events WHERE mission_id IN (SELECT jsonb_array_elements_text($1::jsonb)::uuid) AND kind = $2 ORDER BY mission_id, id DESC",
    [json, FREE_AI_ONLY_EVENT],
  );
  const freeOf = new Map(free.map((r) => [r.mission_id, r.detail === "on"]));
  const results = await missionResultsMany(db, rows);
  const goalOf = new Map(goals.map((g) => [g.id, g.code]));
  const group = <T extends { mission_id: string }>(xs: T[]) => {
    const out = new Map<string, T[]>();
    for (const x of xs) out.set(x.mission_id, [...(out.get(x.mission_id) ?? []), x]);
    return out;
  };
  const tasksBy = group(tasks);
  const delBy = group(deliverables);
  const repBy = group(reports);
  return [...ids]
    .map((id) => byId.get(id))
    .filter((m): m is MissionRow => !!m)
    .map((m) =>
      buildMissionView(m, tasksBy.get(m.id) ?? [], {
        goalCode: m.goal_id ? (goalOf.get(m.goal_id) ?? null) : null,
        deliverables: delBy.get(m.id) ?? [],
        reports: repBy.get(m.id) ?? [],
        freeAiOnly: freeOf.get(m.id) ?? false,
        results: results.get(m.id) ?? null,
      }, names),
    );
}

export async function missionEvents(
  db: Db,
  id: string,
  limit = 200,
): Promise<MissionEventView[]> {
  const rows = await db.query<{
    id: string;
    mission_id: string;
    task_id: string | null;
    kind: string;
    from_state: string | null;
    to_state: string | null;
    actor: string;
    detail: string | null;
    created_at: unknown;
  }>(
    "SELECT id, mission_id, task_id, kind, from_state, to_state, actor, detail, created_at FROM atlas.mission_events WHERE mission_id = $1 ORDER BY id DESC LIMIT $2",
    [id, limit],
  );
  return rows.map((e) => ({
    id: Number(e.id),
    missionId: e.mission_id,
    taskId: e.task_id,
    kind: e.kind,
    fromState: e.from_state,
    toState: e.to_state,
    actor: e.actor,
    detail: e.detail,
    at: ts(e.created_at)!,
  }));
}

export async function missionHandoffs(
  db: Db,
  id: string,
): Promise<HandoffView[]> {
  const rows = await db.query<{
    id: string;
    mission_id: string;
    from_task_id: string | null;
    to_task_id: string | null;
    source_department: DepartmentId;
    target_department: DepartmentId;
    source_agent: string;
    target_agent: string;
    message_type: string;
    status: string;
    deliverable_ids: unknown;
    created_at: unknown;
  }>(
    "SELECT id, mission_id, from_task_id, to_task_id, source_department, target_department, source_agent, target_agent, message_type, status, deliverable_ids, created_at FROM atlas.department_handoffs WHERE mission_id = $1 ORDER BY created_at, message_id",
    [id],
  );
  return rows.map((h) => ({
    id: h.id,
    missionId: h.mission_id,
    fromTask: h.from_task_id,
    toTask: h.to_task_id,
    sourceDepartment: h.source_department,
    targetDepartment: h.target_department,
    sourceAgent: h.source_agent,
    targetAgent: h.target_agent,
    messageType: h.message_type,
    status: h.status,
    deliverableIds: json<string[]>(h.deliverable_ids, []),
    at: ts(h.created_at)!,
  }));
}

/** The latest version of each deliverable, newest first. Evidence keeps only kind, ref and title. */
export async function missionDeliverables(
  db: Db,
  id: string,
): Promise<DeliverableView[]> {
  const rows = await db.query<{
    deliverable_key: string;
    version: number;
    title: string;
    task_id: string | null;
    summary: string | null;
    evidence: unknown;
    verified: boolean;
    dry_run: boolean;
    created_by: string;
    created_at: unknown;
  }>(
    `SELECT DISTINCT ON (deliverable_key) deliverable_key, version, title, task_id, summary, evidence, verified, dry_run, created_by, created_at
       FROM atlas.mission_deliverables WHERE mission_id = $1 ORDER BY deliverable_key, version DESC`,
    [id],
  );
  return rows
    .map((r) => ({
      key: r.deliverable_key,
      version: Number(r.version),
      title: r.title,
      taskId: r.task_id,
      summary: r.summary,
      evidence: json<unknown[]>(r.evidence, [])
        .filter(
          (e): e is { kind: string; ref: string; title?: unknown } =>
            !!e &&
            typeof e === "object" &&
            typeof (e as { kind?: unknown }).kind === "string" &&
            typeof (e as { ref?: unknown }).ref === "string",
        )
        .slice(0, 40)
        .map((e) => ({
          kind: e.kind.slice(0, 40),
          ref: e.ref.slice(0, 500),
          ...(typeof e.title === "string" ? { title: e.title.slice(0, 200) } : {}),
        })),
      verified: !!r.verified,
      dryRun: !!r.dry_run,
      createdBy: r.created_by,
      at: ts(r.created_at)!,
    }))
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

/**
 * Independent review verdicts of a mission's deliverables (atlas.deliverable_reviews, 0022), for its receipt.
 * Fixture rows (test) are never production evidence and are left out. Empty before 0022 is applied.
 */
export async function missionReviews(db: Db, id: string): Promise<ReceiptReview[]> {
  const [t] = await db.query<{ t: string | null }>("SELECT to_regclass('atlas.deliverable_reviews')::text AS t");
  if (!t?.t) return [];
  const rows = await db.query<{ deliverable_key: string; version: number; lens: string; reviewer: string; verdict: ReceiptReview["verdict"]; method: string; findings: unknown; created_at: unknown }>(
    `SELECT d.deliverable_key, d.version, r.lens, r.reviewer, r.verdict, r.method, r.findings, r.created_at
       FROM atlas.deliverable_reviews r JOIN atlas.mission_deliverables d ON d.id = r.deliverable_id
      WHERE r.mission_id = $1 AND NOT r.test ORDER BY r.created_at LIMIT 500`,
    [id],
  );
  return rows.map((r) => {
    const findings = json<Array<{ finding?: unknown }>>(r.findings, [])
      .map((f) => (typeof f?.finding === "string" ? f.finding.slice(0, 300) : ""))
      .filter(Boolean)
      .slice(0, 12);
    return { deliverableKey: r.deliverable_key, version: Number(r.version), lens: r.lens, reviewer: r.reviewer, verdict: r.verdict, method: r.method, at: ts(r.created_at)!, ...(findings.length ? { findings } : {}) };
  });
}

/** GET /api/missions/<id>/receipt: the Mission Receipt, derived from the records above (src/missions/receipt.ts). */
export async function missionReceiptOf(db: Db, id: string, names: Map<string, string> = new Map()): Promise<MissionReceipt> {
  const detail: MissionDetail = { mission: await missionView(db, id, names), events: await missionEvents(db, id, 1000), handoffs: await missionHandoffs(db, id), deliverables: await missionDeliverables(db, id) };
  return missionReceipt(detail, await missionReviews(db, id));
}

const LEARNING_SCORES = 12;
const LEARNING_LESSONS = 10;

/** What live missions taught Atlas (GET /api/missions/learning). Reads only; dry runs are never scored. */
export async function missionLearning(db: Db): Promise<MissionLearning> {
  const [table] = await db.query<{ t: string | null }>("SELECT to_regclass('atlas.mission_evaluations')::text AS t");
  const scores = table?.t
    ? (
        await db.query<{ agent_id: string; work: string; steps: unknown; avg: unknown; last_at: unknown }>(
          `SELECT agent_id, work, count(*) AS steps, avg(score) AS avg, max(created_at) AS last_at
             FROM atlas.mission_evaluations WHERE rules_version = $1
            GROUP BY agent_id, work ORDER BY max(created_at) DESC LIMIT ${LEARNING_SCORES}`,
          [EVAL_RULES_VERSION],
        )
      ).map((r) => ({
        agentId: r.agent_id,
        work: r.work,
        steps: Number(r.steps),
        avgScore: r.avg === null ? null : Math.round(Number(r.avg)),
        lastAt: new Date(String(r.last_at)).toISOString(),
      }))
    : [];
  const live = "retired_at IS NULL AND (expires_at IS NULL OR expires_at > now())";
  const hasMissions = !!(await db.query<{ t: string | null }>("SELECT to_regclass('atlas.missions')::text AS t"))[0]?.t;
  const lessons = (
    await db.query<{ id: string; agent_id: string | null; title: string; content: string; code: string | null; created_at: unknown }>(
      `SELECT m.id, m.agent_id, m.title, m.content, ${hasMissions ? "ms.code" : "NULL::text"} AS code, m.created_at
         FROM atlas.memory_items m ${hasMissions ? "LEFT JOIN atlas.missions ms ON ms.id = m.mission_id" : ""}
        WHERE m.retired_at IS NULL AND (m.expires_at IS NULL OR m.expires_at > now()) AND m.kind = 'lesson' AND m.verification = 'unverified'
        ORDER BY m.created_at DESC LIMIT ${LEARNING_LESSONS}`,
    )
  ).map((r) => ({ id: r.id, agentId: r.agent_id, title: r.title, content: r.content, missionCode: r.code, createdAt: new Date(String(r.created_at)).toISOString() }));
  const byCategory: Record<string, number> = {};
  let total = 0;
  let verified = 0;
  let lessonCount = 0;
  for (const r of await db.query<{ category: string; kind: string; verification: string; n: unknown }>(
    `SELECT category, kind, verification, count(*) AS n FROM atlas.memory_items WHERE ${live} GROUP BY category, kind, verification`,
  )) {
    const n = Number(r.n);
    total += n;
    byCategory[r.category] = (byCategory[r.category] ?? 0) + n;
    if (r.verification === "verified") verified += n;
    if (r.kind === "lesson") lessonCount += n;
  }
  return { scoresKept: !!table?.t, scores, lessons, memory: { total, verified, unverified: total - verified, lessons: lessonCount, byCategory } };
}

export async function overview(
  d: Deps,
  names: Map<string, string> = new Map(),
): Promise<MissionsOverview> {
  const ids = await d.db.query<{ id: string }>(
    "SELECT id FROM atlas.missions ORDER BY created_at DESC LIMIT 20",
  );
  const missions = await missionViews(d.db, ids.map((r) => r.id), names);
  const emergencyStop = await d
    .stop()
    .catch(() => "The emergency stop state can't be read, so nothing runs.");
  return {
    missions,
    live: !!d.live,
    orchestrator: !!d.adapter?.configured,
    emergencyStop,
  };
}
