// The one place that records runs Atlas did not start itself into atlas.agent_runs, under the catalog
// agent (catalog/*.yaml id) they belong to. Khaneil, 2026-12-04: "yes run the simpler way": every
// agent's runs land in the Atlas database without a key per agent.
//
// Two callers:
//   - POST runs/mirror (api.ts), allowed only for a key whose policy has `mirrorRuns` (the n8n
//     "Data Intelligence · Agent Self-Reports" workflow). After each cycle it posts the n8n executions
//     and GitHub Actions runs it already read for every agent (docs/agent-self-reports.md).
//   - recordAgentRun / recordAgentRuns, for server code such as the on-demand Run button, which
//     records its own runs (source "on-demand") through the same path.
//
// A run is keyed by source + external run id + catalog id, so posting the same run again only
// updates it (a running run that has since finished) and never adds a second row. A finished run is
// never moved back to running. A run an agent key already recorded itself (same external run id
// under that key, for example task-writer) is left alone, so nothing is counted twice.
// What is stored: status, times, workflow id, and for callers that have them the model, tokens and
// cost (and a short summary or error). Never inputs, prompts, outputs or secrets.
//
// Provenance (migration 0008, Data & Intelligence Center Phase 2): once applied, a run also keeps its
// source, what triggered it, the workflow version, department, parent run / correlation id for
// multi-agent work, mission, where its output is (a reference, never the output), a short error class,
// and whether its cost was measured or estimated. Each call also widens atlas.run_source_coverage, so
// Atlas can say from when a source has been mirrored. Before 0008 these fields are accepted and
// dropped (provenanceDropped), and everything else is recorded as before.

import { FINAL_RUN_STATUSES, type Checked } from "../../src/data/records";
import type { Db } from "./db";
import { AGENT_POLICIES } from "./policy";

export const RUN_SOURCES = ["n8n", "github", "on-demand"] as const;
export type RunSource = (typeof RUN_SOURCES)[number];
/** timed_out is left out: only Atlas marks a run timed out. */
export const RECORDABLE_STATUSES = ["queued", "running", "succeeded", "failed", "cancelled"] as const;
export type RecordableStatus = (typeof RECORDABLE_STATUSES)[number];
/** Most runs one call records; the self-reports workflow sends more in several calls. */
export const MAX_RUNS_PER_CALL = 150;
/** Oldest start accepted. n8n and GitHub keep less than this anyway. */
export const MAX_AGE_DAYS = 400;
export const TRIGGER_TYPES = ["schedule", "manual", "webhook", "run-now", "mission", "retry", "event"] as const;
export type TriggerType = (typeof TRIGGER_TYPES)[number];
export const COST_BASES = ["measured", "estimated"] as const;
export type CostBasis = (typeof COST_BASES)[number];

export interface AgentRunRecord {
  /** The catalog agent or automation (catalog/*.yaml id) the run belongs to. */
  catalogId: string;
  source: RunSource;
  /** The run's id where it ran: n8n execution id, GitHub run id, or the Run button's own run id. */
  externalId: string;
  status: RecordableStatus;
  /** ISO 8601. */
  startedAt: string;
  finishedAt?: string | null;
  /** n8n workflow id, GitHub "owner/repo/file.yml", or the on-demand workflow's id. */
  workflowId?: string | null;
  model?: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  costUsd?: number | null;
  /** One short line: what it did. Never inputs or outputs. */
  resultSummary?: string | null;
  error?: string | null;
  // Provenance, stored once migration 0008 is applied.
  triggerType?: TriggerType | null;
  /** n8n workflow version id or git commit. */
  workflowVersion?: string | null;
  /** Department id (src/catalog) the agent worked for. */
  departmentId?: string | null;
  /** Atlas run id (uuid) of the run that started this one. Ignored when no such run exists. */
  parentRunId?: string | null;
  /** One id shared by every run of a multi-agent operation. */
  correlationId?: string | null;
  /** Atlas mission id (uuid). Ignored when no such mission exists. */
  missionId?: string | null;
  /** Where the output is: a link or Output Library key. Never the output itself. */
  outputRef?: string | null;
  /** Short failure class: timeout, auth, rate-limit, validation, upstream, code, unknown, ... */
  errorClass?: string | null;
  /** measured = the provider reported the cost; estimated = computed from tokens. Needs costUsd. */
  costBasis?: CostBasis | null;
}

export interface RecordResult {
  recorded: number;
  updated: number;
  unchanged: number;
  /** Already recorded by the agent's own key (same external run id); not added again. */
  alreadyRecorded: number;
  refused: { index: number; reason: string }[];
  /** Atlas's run id for each accepted run, by its position in the input (null when skipped as already recorded). */
  runIds: (string | null)[];
  /** Runs whose provenance fields were dropped because migration 0008 isn't applied yet. */
  provenanceDropped: number;
}

const PROVENANCE_KEYS = ["triggerType", "workflowVersion", "departmentId", "parentRunId", "correlationId", "missionId", "outputRef", "errorClass", "costBasis"] as const;
const hasProvenance = (r: AgentRunRecord) => PROVENANCE_KEYS.some((k) => r[k] != null);

/** Is migration 0008 applied? Until it is, provenance is dropped and runs record as before. */
export async function provenanceReady(db: Db): Promise<boolean> {
  const [row] = await db.query<{ ok: boolean }>("SELECT to_regclass('atlas.run_source_coverage') IS NOT NULL AS ok");
  return !!row?.ok;
}

const CATALOG_ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
const EXTERNAL_ID = /^[A-Za-z0-9._:-]{1,120}$/;
const WORKFLOW_ID = /^[A-Za-z0-9._:/-]{1,120}$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEPARTMENT_ID = /^[a-z0-9][a-z0-9-]{0,59}$/;
const ERROR_CLASS = /^[a-z][a-z0-9-]{0,39}$/;
const VERSION = /^[A-Za-z0-9._:/-]{1,80}$/;
const KEYS = ["catalogId", "source", "externalId", "status", "startedAt", "finishedAt", "workflowId", "model", "inputTokens", "outputTokens", "costUsd", "resultSummary", "error", ...PROVENANCE_KEYS] as string[];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

function time(v: unknown, k: string, nowMs: number): Checked<string> {
  if (typeof v !== "string" || v.length > 40) return { ok: false, error: `${k} must be an ISO 8601 time.` };
  const ms = Date.parse(v);
  if (!Number.isFinite(ms)) return { ok: false, error: `${k} must be an ISO 8601 time.` };
  if (ms > nowMs + 10 * 60_000) return { ok: false, error: `${k} is in the future.` };
  if (ms < nowMs - MAX_AGE_DAYS * 86_400_000) return { ok: false, error: `${k} is more than ${MAX_AGE_DAYS} days ago.` };
  return { ok: true, value: new Date(ms).toISOString() };
}

/** Checks one run as sent. Unknown fields are refused; long text is cut, not refused. */
export function parseRunRecord(v: unknown, nowMs = Date.now()): Checked<AgentRunRecord> {
  if (!isObject(v)) return { ok: false, error: "Each run must be a JSON object." };
  const extra = Object.keys(v).find((k) => !KEYS.includes(k));
  if (extra) return { ok: false, error: `Unknown property "${extra.slice(0, 60)}".` };
  if (typeof v.catalogId !== "string" || !CATALOG_ID.test(v.catalogId)) return { ok: false, error: "catalogId must be a catalog id (lower-case letters, digits and dashes)." };
  if (typeof v.source !== "string" || !(RUN_SOURCES as readonly string[]).includes(v.source)) return { ok: false, error: `source must be one of: ${RUN_SOURCES.join(", ")}.` };
  if (typeof v.externalId !== "string" || !EXTERNAL_ID.test(v.externalId)) return { ok: false, error: "externalId must be 1–120 letters, digits or . _ : -" };
  if (typeof v.status !== "string" || !(RECORDABLE_STATUSES as readonly string[]).includes(v.status)) return { ok: false, error: `status must be one of: ${RECORDABLE_STATUSES.join(", ")}.` };
  const started = time(v.startedAt, "startedAt", nowMs);
  if (!started.ok) return started;
  const out: AgentRunRecord = { catalogId: v.catalogId, source: v.source as RunSource, externalId: v.externalId, status: v.status as RecordableStatus, startedAt: started.value };
  if (v.finishedAt != null) {
    const f = time(v.finishedAt, "finishedAt", nowMs);
    if (!f.ok) return f;
    if (Date.parse(f.value) < Date.parse(out.startedAt)) return { ok: false, error: "finishedAt is before startedAt." };
    if (out.status === "queued" || out.status === "running") return { ok: false, error: "A queued or running run has no finishedAt." };
    out.finishedAt = f.value;
  }
  if (v.workflowId != null) {
    if (typeof v.workflowId !== "string" || !WORKFLOW_ID.test(v.workflowId)) return { ok: false, error: "workflowId must be 1–120 letters, digits or . _ : / -" };
    out.workflowId = v.workflowId;
  }
  for (const [k, max] of [["model", 120], ["resultSummary", 2000], ["error", 2000]] as const) {
    const x = v[k];
    if (x == null) continue;
    if (typeof x !== "string" || CONTROL.test(x)) return { ok: false, error: `${k} must be plain text.` };
    if (x.trim()) out[k] = clip(x.trim(), max);
  }
  for (const k of ["inputTokens", "outputTokens"] as const) {
    const x = v[k];
    if (x == null) continue;
    if (!(Number.isInteger(x) && (x as number) >= 0 && (x as number) < 2 ** 31)) return { ok: false, error: `${k} must be a whole number from 0.` };
    out[k] = x as number;
  }
  if (v.costUsd != null) {
    if (!(typeof v.costUsd === "number" && Number.isFinite(v.costUsd) && v.costUsd >= 0 && v.costUsd < 1_000_000)) return { ok: false, error: "costUsd must be a number from 0." };
    out.costUsd = v.costUsd;
  }
  return provenanceOf(v, out);
}

function provenanceOf(v: Record<string, unknown>, out: AgentRunRecord): Checked<AgentRunRecord> {
  const pick = (k: (typeof PROVENANCE_KEYS)[number], ok: (x: string) => boolean, error: string): string | null => {
    const x = v[k];
    if (x == null) return null;
    if (typeof x !== "string" || !ok(x)) throw new Error(error);
    return x;
  };
  try {
    const trigger = pick("triggerType", (x) => (TRIGGER_TYPES as readonly string[]).includes(x), `triggerType must be one of: ${TRIGGER_TYPES.join(", ")}.`);
    if (trigger) out.triggerType = trigger as TriggerType;
    const version = pick("workflowVersion", (x) => VERSION.test(x), "workflowVersion must be 1–80 letters, digits or . _ : / -");
    if (version) out.workflowVersion = version;
    const dept = pick("departmentId", (x) => DEPARTMENT_ID.test(x), "departmentId must be a department id (lower-case letters, digits and dashes).");
    if (dept) out.departmentId = dept;
    const parent = pick("parentRunId", (x) => UUID.test(x), "parentRunId must be an Atlas run id (uuid).");
    if (parent) out.parentRunId = parent.toLowerCase();
    const corr = pick("correlationId", (x) => EXTERNAL_ID.test(x), "correlationId must be 1–120 letters, digits or . _ : -");
    if (corr) out.correlationId = corr;
    const mission = pick("missionId", (x) => UUID.test(x), "missionId must be an Atlas mission id (uuid).");
    if (mission) out.missionId = mission.toLowerCase();
    const ref = pick("outputRef", (x) => x.length <= 500 && !CONTROL.test(x) && x.trim().length > 0, "outputRef must be a link or key of at most 500 characters.");
    if (ref) out.outputRef = ref.trim();
    const cls = pick("errorClass", (x) => ERROR_CLASS.test(x), "errorClass must be a short lower-case class such as timeout or rate-limit.");
    if (cls) out.errorClass = cls;
    const basis = pick("costBasis", (x) => (COST_BASES as readonly string[]).includes(x), `costBasis must be one of: ${COST_BASES.join(", ")}.`);
    if (basis) {
      if (out.costUsd == null) throw new Error("costBasis needs costUsd.");
      out.costBasis = basis as CostBasis;
    }
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  return { ok: true, value: out };
}

/** The run's idempotency key: the same run always gets the same key (8–128 characters). */
export async function runKeyOf(r: Pick<AgentRunRecord, "source" | "externalId" | "catalogId">): Promise<string> {
  const plain = `run:${r.source}:${r.externalId}:${r.catalogId}`;
  if (plain.length <= 128) return plain;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(plain));
  return `run:${r.source}:${[...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 48)}`;
}

/** The agent keys whose own runs count for a catalog entry (task-writer -> atlas-task-writer), and the entry itself. */
const aliasesOf = (catalogId: string) => [catalogId, ...Object.entries(AGENT_POLICIES).filter(([, p]) => p.catalogId === catalogId).map(([k]) => k)].join(",");

/** Where a recorded run can be opened, from what is stored (no link column needed). */
export function runLinkOf(r: { source: string; workflowId?: string | null; externalId?: string | null }): string | null {
  if (!r.externalId) return null;
  if (r.source === "n8n" && r.workflowId) return `https://khancam15.app.n8n.cloud/workflow/${encodeURIComponent(r.workflowId)}/executions/${encodeURIComponent(r.externalId)}`;
  if (r.source === "github" && r.workflowId) {
    const [owner, repo] = r.workflowId.split("/");
    if (owner && repo) return `https://github.com/${owner}/${repo}/actions/runs/${encodeURIComponent(r.externalId)}`;
  }
  return null;
}

/**
 * Records runs in one statement (the site has a 5-second statement limit and talks to the database
 * through Hyperdrive, so one round trip, not one per run). Invalid runs are refused one by one and the
 * rest are kept. Runs inside the caller's transaction when given one.
 */
export async function recordAgentRuns(db: Db, input: readonly unknown[], opts: RecordOptions): Promise<RecordResult> {
  const result: RecordResult = { recorded: 0, updated: 0, unchanged: 0, alreadyRecorded: 0, refused: [], runIds: input.map(() => null), provenanceDropped: 0 };
  const prov = !!opts.provenanceReady;
  const byKey = new Map<string, { index: number[]; r: AgentRunRecord }>();
  for (const [index, raw] of input.entries()) {
    const c = parseRunRecord(raw, opts.nowMs);
    if (!c.ok) {
      result.refused.push({ index, reason: c.error });
      continue;
    }
    if (!prov && hasProvenance(c.value)) result.provenanceDropped++;
    const key = await runKeyOf(c.value);
    const seen = byKey.get(key);
    // The same run twice in one call: the later copy wins (one row can't be written twice in one statement).
    byKey.set(key, { index: [...(seen?.index ?? []), index], r: c.value });
  }
  if (!byKey.size) return result;
  const rows = [...byKey.entries()].map(([key, { r }]) => ({
    idempotency_key: key, agent_id: r.catalogId, aliases: aliasesOf(r.catalogId), source: r.source, workflow_id: r.workflowId ?? null, external_run_id: r.externalId,
    status: r.status, started_at: r.startedAt, finished_at: r.finishedAt ?? null, model: r.model ?? null, input_tokens: r.inputTokens ?? null,
    output_tokens: r.outputTokens ?? null, cost_usd: r.costUsd ?? null, result_summary: r.resultSummary ?? null, error: r.error ?? null,
    trigger_type: r.triggerType ?? null, workflow_version: r.workflowVersion ?? null, department_id: r.departmentId ?? null, parent_run_id: r.parentRunId ?? null,
    correlation_id: r.correlationId ?? null, mission_id: r.missionId ?? null, output_ref: r.outputRef ?? null, error_class: r.errorClass ?? null, cost_basis: r.costBasis ?? null,
  }));
  // Provenance columns (0008). A parent run or mission that doesn't exist is dropped, not refused.
  const P = prov
    ? {
        cols: ", trigger_type text, workflow_version text, department_id text, parent_run_id uuid, correlation_id text, mission_id uuid, output_ref text, error_class text, cost_basis text",
        set: `, source = coalesce(r.source, x.source), trigger_type = coalesce(x.trigger_type, r.trigger_type), workflow_version = coalesce(x.workflow_version, r.workflow_version),
              department_id = coalesce(x.department_id, r.department_id), parent_run_id = coalesce(NULLIF(x.parent_run_id, r.id), r.parent_run_id),
              correlation_id = coalesce(x.correlation_id, r.correlation_id), mission_id = coalesce(x.mission_id, r.mission_id), output_ref = coalesce(x.output_ref, r.output_ref),
              error_class = coalesce(x.error_class, r.error_class), cost_basis = CASE WHEN x.cost_usd IS NOT NULL THEN x.cost_basis ELSE r.cost_basis END`,
        changed: ` OR r.source IS NULL
            OR (x.trigger_type IS NOT NULL AND r.trigger_type IS DISTINCT FROM x.trigger_type) OR (x.workflow_version IS NOT NULL AND r.workflow_version IS DISTINCT FROM x.workflow_version)
            OR (x.department_id IS NOT NULL AND r.department_id IS DISTINCT FROM x.department_id) OR (x.parent_run_id IS NOT NULL AND x.parent_run_id <> r.id AND r.parent_run_id IS DISTINCT FROM x.parent_run_id)
            OR (x.correlation_id IS NOT NULL AND r.correlation_id IS DISTINCT FROM x.correlation_id) OR (x.mission_id IS NOT NULL AND r.mission_id IS DISTINCT FROM x.mission_id)
            OR (x.output_ref IS NOT NULL AND r.output_ref IS DISTINCT FROM x.output_ref) OR (x.error_class IS NOT NULL AND r.error_class IS DISTINCT FROM x.error_class)
            OR (x.cost_usd IS NOT NULL AND r.cost_basis IS DISTINCT FROM x.cost_basis)`,
        insCols: ", source, trigger_type, workflow_version, department_id, parent_run_id, correlation_id, mission_id, output_ref, error_class, cost_basis",
        insVals: ", x.source, x.trigger_type, x.workflow_version, x.department_id, x.parent_run_id, x.correlation_id, x.mission_id, x.output_ref, x.error_class, x.cost_basis",
        // Keep only references that exist (the foreign keys would otherwise fail the whole call).
        xSelect: `SELECT t.idempotency_key, t.agent_id, t.aliases, t.source, t.workflow_id, t.external_run_id, t.status, t.started_at, t.finished_at, t.model, t.input_tokens,
                t.output_tokens, t.cost_usd, t.result_summary, t.error, t.trigger_type, t.workflow_version, t.department_id,
                (SELECT p.id FROM atlas.agent_runs p WHERE p.id = t.parent_run_id) AS parent_run_id, t.correlation_id,
                (SELECT m.id FROM atlas.missions m WHERE m.id = t.mission_id) AS mission_id, t.output_ref, t.error_class, t.cost_basis`,
      }
    : { cols: "", set: "", changed: "", insCols: "", insVals: "", xSelect: "SELECT *" };
  const final = `(${FINAL_RUN_STATUSES.map((s) => `'${s}'`).join(", ")})`;
  // A finished run stays finished; anything else takes the newer status.
  const nextStatus = `CASE WHEN r.status IN ${final} AND x.status NOT IN ${final} THEN r.status ELSE x.status END`;
  const heartbeat = opts.memoryReady ? ", heartbeat_at = CASE WHEN x.status IN ('queued', 'running') THEN now() ELSE r.heartbeat_at END, lease_until = CASE WHEN x.status IN ('queued', 'running') THEN r.lease_until ELSE NULL END" : "";
  const answered = await db.query<{ key: string; id: string | null; outcome: string }>(
    `WITH x AS (
       ${P.xSelect} FROM jsonb_to_recordset($1::jsonb) AS t(idempotency_key text, agent_id text, aliases text, source text, workflow_id text, external_run_id text, status text,
         started_at timestamptz, finished_at timestamptz, model text, input_tokens integer, output_tokens integer, cost_usd numeric, result_summary text, error text${P.cols})
     ),
     own AS (
       -- Runs an agent key recorded itself: same external run id under the catalog entry or one of its keys, another key.
       SELECT x.idempotency_key FROM x WHERE EXISTS (
         SELECT 1 FROM atlas.agent_runs r WHERE r.external_run_id = x.external_run_id AND r.agent_id = ANY(string_to_array(x.aliases, ','))
           AND r.idempotency_key <> x.idempotency_key AND (r.workflow_id IS NULL OR x.workflow_id IS NULL OR r.workflow_id = x.workflow_id))
     ),
     upd AS (
       UPDATE atlas.agent_runs r SET status = ${nextStatus},
              finished_at = CASE WHEN ${nextStatus} IN ${final} THEN coalesce(x.finished_at, r.finished_at) ELSE r.finished_at END,
              workflow_id = coalesce(x.workflow_id, r.workflow_id), model = coalesce(x.model, r.model),
              input_tokens = coalesce(x.input_tokens, r.input_tokens), output_tokens = coalesce(x.output_tokens, r.output_tokens), cost_usd = coalesce(x.cost_usd, r.cost_usd),
              result_summary = coalesce(x.result_summary, r.result_summary), error = coalesce(x.error, r.error),
              version = r.version + 1, updated_at = now()${heartbeat}${P.set}
         FROM x
        WHERE r.idempotency_key = x.idempotency_key AND r.agent_id = x.agent_id
          AND (r.status IS DISTINCT FROM ${nextStatus}
            OR (${nextStatus} IN ${final} AND x.finished_at IS NOT NULL AND r.finished_at IS DISTINCT FROM x.finished_at)
            OR (x.workflow_id IS NOT NULL AND r.workflow_id IS DISTINCT FROM x.workflow_id) OR (x.model IS NOT NULL AND r.model IS DISTINCT FROM x.model)
            OR (x.input_tokens IS NOT NULL AND r.input_tokens IS DISTINCT FROM x.input_tokens) OR (x.output_tokens IS NOT NULL AND r.output_tokens IS DISTINCT FROM x.output_tokens)
            OR (x.cost_usd IS NOT NULL AND r.cost_usd IS DISTINCT FROM x.cost_usd)
            OR (x.result_summary IS NOT NULL AND r.result_summary IS DISTINCT FROM x.result_summary) OR (x.error IS NOT NULL AND r.error IS DISTINCT FROM x.error)${P.changed})
       RETURNING r.idempotency_key AS key, r.id
     ),
     ins AS (
       INSERT INTO atlas.agent_runs (idempotency_key, agent_id, workflow_id, external_run_id, status, started_at, finished_at, model, input_tokens, output_tokens, cost_usd, result_summary, error${opts.memoryReady ? ", heartbeat_at" : ""}${P.insCols})
       SELECT x.idempotency_key, x.agent_id, x.workflow_id, x.external_run_id, x.status, x.started_at, x.finished_at, x.model, x.input_tokens, x.output_tokens, x.cost_usd, x.result_summary, x.error${opts.memoryReady ? ", CASE WHEN x.status IN ('queued', 'running') THEN now() END" : ""}${P.insVals}
         FROM x WHERE x.idempotency_key NOT IN (SELECT idempotency_key FROM own)
          AND NOT EXISTS (SELECT 1 FROM atlas.agent_runs r WHERE r.idempotency_key = x.idempotency_key)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING idempotency_key AS key, id
     )
     SELECT key, id::text, 'recorded' AS outcome FROM ins
     UNION ALL SELECT key, id::text, 'updated' FROM upd
     UNION ALL SELECT idempotency_key, NULL, 'own' FROM own WHERE idempotency_key NOT IN (SELECT key FROM upd)
     UNION ALL SELECT x.idempotency_key, r.id::text, CASE WHEN r.agent_id = x.agent_id THEN 'unchanged' ELSE 'clash' END
       FROM x JOIN atlas.agent_runs r ON r.idempotency_key = x.idempotency_key
      WHERE x.idempotency_key NOT IN (SELECT key FROM upd) AND x.idempotency_key NOT IN (SELECT idempotency_key FROM own)`,
    [JSON.stringify(rows)],
  );
  for (const a of answered) {
    const entry = byKey.get(a.key);
    if (!entry) continue;
    if (a.outcome === "clash") {
      for (const i of entry.index) result.refused.push({ index: i, reason: "This run id is already recorded under another agent." });
      continue;
    }
    if (a.outcome === "recorded") result.recorded++;
    else if (a.outcome === "updated") result.updated++;
    else if (a.outcome === "unchanged") result.unchanged++;
    else result.alreadyRecorded++;
    for (const i of entry.index) result.runIds[i] = a.id;
  }
  result.refused.sort((a, b) => a.index - b.index);
  if (prov) await widenCoverage(db, answered.filter((a) => a.outcome !== "clash").map((a) => ({ r: byKey.get(a.key)?.r, recorded: a.outcome === "recorded" })));
  return result;
}

export interface RecordOptions {
  /** Migration 0003 applied (heartbeats). */
  memoryReady: boolean;
  /** Migration 0008 applied (provenance and source coverage). */
  provenanceReady?: boolean;
  nowMs?: number;
}

/**
 * Widens atlas.run_source_coverage for the runs just accepted: per source as a whole (workflow_id '')
 * and per workflow. covered_from only moves earlier, last_run_at only later; runs_seen counts new rows.
 */
async function widenCoverage(db: Db, accepted: { r: AgentRunRecord | undefined; recorded: boolean }[]): Promise<void> {
  const groups = new Map<string, { source: string; workflow_id: string; from: string; last: string; seen: number }>();
  for (const { r, recorded } of accepted) {
    if (!r) continue;
    for (const workflow of ["", r.workflowId ?? null]) {
      if (workflow == null) continue;
      const k = `${r.source} ${workflow}`;
      const g = groups.get(k) ?? { source: r.source, workflow_id: workflow, from: r.startedAt, last: r.startedAt, seen: 0 };
      if (r.startedAt < g.from) g.from = r.startedAt;
      if (r.startedAt > g.last) g.last = r.startedAt;
      if (recorded) g.seen++;
      groups.set(k, g);
    }
  }
  if (!groups.size) return;
  await db.query(
    `INSERT INTO atlas.run_source_coverage AS c (source, workflow_id, covered_from, last_run_at, runs_seen)
     SELECT source, workflow_id, "from", last, seen FROM jsonb_to_recordset($1::jsonb) AS t(source text, workflow_id text, "from" timestamptz, last timestamptz, seen integer)
     ON CONFLICT (source, workflow_id) DO UPDATE SET covered_from = least(c.covered_from, excluded.covered_from), last_run_at = greatest(c.last_run_at, excluded.last_run_at),
       runs_seen = c.runs_seen + excluded.runs_seen, last_synced_at = now()`,
    [JSON.stringify([...groups.values()])],
  );
}

/** One run, for server code such as the on-demand Run button. Throws when the run is refused. */
export async function recordAgentRun(db: Db, run: AgentRunRecord, opts: RecordOptions): Promise<{ runId: string | null; outcome: "recorded" | "updated" | "unchanged" | "alreadyRecorded" }> {
  const r = await recordAgentRuns(db, [run], opts);
  if (r.refused.length) throw new Error(`Run not recorded: ${r.refused[0].reason}`);
  const outcome = r.recorded ? "recorded" : r.updated ? "updated" : r.unchanged ? "unchanged" : "alreadyRecorded";
  return { runId: r.runIds[0], outcome };
}
