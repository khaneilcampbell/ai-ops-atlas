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
// Attribution (mission contracts step 2, 2026-12-06): a run of an automation that exactly one contract
// play runs carries input_ref "play:<agent>/<play>", and goal_id when that play serves one goal that is
// a live row in atlas.goals (src/missions/playIndex.data.ts). Set once, never overwritten, never guessed.
// It records which goal the run worked for; it is not progress on that goal.
// Handoffs (2026-12-06, Khaneil "lets start a b d"): when a newly finished, succeeded run belongs to a play
// that hands its deliverable on (contract `hands_to`, src/missions/handoffIndex.data.ts), each next play is
// queued once as a Task Center task for its agent. One open task per next play (dedupe_key), so a busy
// feed never piles work up. A queued task is work waiting, never a result; nothing runs it by itself.

import { FINAL_RUN_STATUSES, type Checked } from "../../src/data/records";
import { HANDOFF_INDEX, type HandoffTarget } from "../../src/missions/handoffIndex.data";
import { PLAY_INDEX } from "../../src/missions/playIndex.data";
import type { Db } from "./db";
import { gradeUngradedRuns } from "./runGrader";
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
/** A run hands work on only when it finished this recently, so backfilling old runs queues nothing. */
export const HANDOFF_WINDOW_HOURS = 48;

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
  /** Task Center tasks queued for the next play (handoffs); 0 when one was already waiting. */
  handoffsQueued: number;
  /** Finished runs given an automatic grade in atlas.run_feedback by this call (server/data/runGrader.ts). */
  graded: number;
}

const CATALOG_ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
const EXTERNAL_ID = /^[A-Za-z0-9._:-]{1,120}$/;
const WORKFLOW_ID = /^[A-Za-z0-9._:/-]{1,120}$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const KEYS = ["catalogId", "source", "externalId", "status", "startedAt", "finishedAt", "workflowId", "model", "inputTokens", "outputTokens", "costUsd", "resultSummary", "error"];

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
export async function recordAgentRuns(db: Db, input: readonly unknown[], opts: { memoryReady: boolean; nowMs?: number }): Promise<RecordResult> {
  const result: RecordResult = { recorded: 0, updated: 0, unchanged: 0, alreadyRecorded: 0, refused: [], runIds: input.map(() => null), handoffsQueued: 0, graded: 0 };
  const byKey = new Map<string, { index: number[]; r: AgentRunRecord }>();
  for (const [index, raw] of input.entries()) {
    const c = parseRunRecord(raw, opts.nowMs);
    if (!c.ok) {
      result.refused.push({ index, reason: c.error });
      continue;
    }
    const key = await runKeyOf(c.value);
    const seen = byKey.get(key);
    // The same run twice in one call: the later copy wins (one row can't be written twice in one statement).
    byKey.set(key, { index: [...(seen?.index ?? []), index], r: c.value });
  }
  if (!byKey.size) return result;
  const goalIds = idsOf(await goalsByCode(db, [...byKey.values()].map(({ r }) => PLAY_INDEX[r.catalogId]?.goal ?? null)));
  const rows = [...byKey.entries()].map(([key, { r }]) => ({
    idempotency_key: key, agent_id: r.catalogId, aliases: aliasesOf(r.catalogId), source: r.source, workflow_id: r.workflowId ?? null, external_run_id: r.externalId,
    status: r.status, started_at: r.startedAt, finished_at: r.finishedAt ?? null, model: r.model ?? null, input_tokens: r.inputTokens ?? null,
    output_tokens: r.outputTokens ?? null, cost_usd: r.costUsd ?? null, result_summary: r.resultSummary ?? null, error: r.error ?? null,
    ...attributionOf(r.catalogId, goalIds),
  }));
  const final = `(${FINAL_RUN_STATUSES.map((s) => `'${s}'`).join(", ")})`;
  // A finished run stays finished; anything else takes the newer status.
  const nextStatus = `CASE WHEN r.status IN ${final} AND x.status NOT IN ${final} THEN r.status ELSE x.status END`;
  const heartbeat = opts.memoryReady ? ", heartbeat_at = CASE WHEN x.status IN ('queued', 'running') THEN now() ELSE r.heartbeat_at END, lease_until = CASE WHEN x.status IN ('queued', 'running') THEN r.lease_until ELSE NULL END" : "";
  const answered = await db.query<{ key: string; id: string | null; outcome: string }>(
    `WITH x AS (
       SELECT * FROM jsonb_to_recordset($1::jsonb) AS t(idempotency_key text, agent_id text, aliases text, source text, workflow_id text, external_run_id text, status text,
         started_at timestamptz, finished_at timestamptz, model text, input_tokens integer, output_tokens integer, cost_usd numeric, result_summary text, error text,
         input_ref text, goal_id uuid)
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
              input_ref = coalesce(r.input_ref, x.input_ref), goal_id = coalesce(r.goal_id, x.goal_id),
              version = r.version + 1, updated_at = now()${heartbeat}
         FROM x
        WHERE r.idempotency_key = x.idempotency_key AND r.agent_id = x.agent_id
          AND (r.status IS DISTINCT FROM ${nextStatus}
            OR (${nextStatus} IN ${final} AND x.finished_at IS NOT NULL AND r.finished_at IS DISTINCT FROM x.finished_at)
            OR (x.workflow_id IS NOT NULL AND r.workflow_id IS DISTINCT FROM x.workflow_id) OR (x.model IS NOT NULL AND r.model IS DISTINCT FROM x.model)
            OR (x.input_tokens IS NOT NULL AND r.input_tokens IS DISTINCT FROM x.input_tokens) OR (x.output_tokens IS NOT NULL AND r.output_tokens IS DISTINCT FROM x.output_tokens)
            OR (x.cost_usd IS NOT NULL AND r.cost_usd IS DISTINCT FROM x.cost_usd)
            OR (x.result_summary IS NOT NULL AND r.result_summary IS DISTINCT FROM x.result_summary) OR (x.error IS NOT NULL AND r.error IS DISTINCT FROM x.error)
            OR (r.input_ref IS NULL AND x.input_ref IS NOT NULL) OR (r.goal_id IS NULL AND x.goal_id IS NOT NULL))
       RETURNING r.idempotency_key AS key, r.id
     ),
     ins AS (
       INSERT INTO atlas.agent_runs (idempotency_key, agent_id, workflow_id, external_run_id, status, started_at, finished_at, model, input_tokens, output_tokens, cost_usd, result_summary, error, input_ref, goal_id${opts.memoryReady ? ", heartbeat_at" : ""})
       SELECT x.idempotency_key, x.agent_id, x.workflow_id, x.external_run_id, x.status, x.started_at, x.finished_at, x.model, x.input_tokens, x.output_tokens, x.cost_usd, x.result_summary, x.error, x.input_ref, x.goal_id${opts.memoryReady ? ", CASE WHEN x.status IN ('queued', 'running') THEN now() END" : ""}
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
  if (opts.memoryReady) {
    const fresh = answered.filter((a) => a.outcome === "recorded" || a.outcome === "updated").flatMap((a) => byKey.get(a.key)?.r ?? []);
    result.handoffsQueued = await queueHandoffs(db, handoffsDue(fresh, opts.nowMs ?? Date.now()));
    // Grade finished runs that have no grade yet, these and any older ones still waiting (fixed rules, no AI).
    result.graded = await gradeUngradedRuns(db);
  }
  return result;
}

export interface Handoff {
  from: { agentId: string; play: string; source: RunSource; externalId: string };
  to: HandoffTarget;
}

/** The next plays that these newly recorded runs hand work to: succeeded, finished within the window,
 *  attributed to one play that has `hands_to`. One per next play. */
export function handoffsDue(runs: readonly AgentRunRecord[], nowMs: number): Handoff[] {
  const out = new Map<string, Handoff>();
  for (const r of runs) {
    if (r.status !== "succeeded" || !r.finishedAt || Date.parse(r.finishedAt) < nowMs - HANDOFF_WINDOW_HOURS * 3_600_000) continue;
    const a = PLAY_INDEX[r.catalogId];
    if (!a) continue;
    for (const to of HANDOFF_INDEX[`${a.agentId}/${a.play}`] ?? [])
      out.set(handoffKeyOf(to), { from: { agentId: a.agentId, play: a.play, source: r.source, externalId: r.externalId }, to });
  }
  return [...out.values()];
}

/** The Task Center dedupe key: one open task per next play. */
export const handoffKeyOf = (to: Pick<HandoffTarget, "agentId" | "play">) => `handoff:${to.agentId}.${to.play}`;

/** Queues each handoff as a Task Center task unless one for that play is still open. Returns how many were added. */
async function queueHandoffs(db: Db, due: readonly Handoff[]): Promise<number> {
  if (!due.length) return 0;
  const goals = await goalsByCode(db, due.map((h) => h.to.goal));
  const rows = due.map((h) => {
    const g = h.to.goal ? goals.get(h.to.goal) : undefined;
    return {
      title: `${h.to.title} (handed over by ${h.from.agentId})`.slice(0, 200),
      description: `Handoff: ${h.from.agentId}/${h.from.play} finished (${h.from.source} run ${h.from.externalId}). Next play: ${h.to.agentId}/${h.to.play}. Queued work, not progress on a goal.`.slice(0, 4000),
      area: g?.area ?? "projects",
      goal_id: g?.id ?? null,
      created_by: h.from.agentId,
      dedupe_key: handoffKeyOf(h.to),
    };
  });
  const added = await db.query<{ id: string }>(
    `INSERT INTO atlas.tasks (title, description, area, status, priority, goal_id, source, origin, created_by, updated_by, dedupe_key)
     SELECT h.title, h.description, h.area, 'queued', 'medium', h.goal_id, 'agent', 'agent', h.created_by, h.created_by, h.dedupe_key
       FROM jsonb_to_recordset($1::jsonb) AS h(title text, description text, area text, goal_id uuid, created_by text, dedupe_key text)
      WHERE NOT EXISTS (SELECT 1 FROM atlas.tasks t WHERE t.dedupe_key = h.dedupe_key AND t.status IN ('queued', 'running', 'blocked', 'awaiting_approval'))
     ON CONFLICT DO NOTHING
     RETURNING id::text`,
    [JSON.stringify(rows)],
  );
  return added.length;
}

const idsOf = (goals: ReadonlyMap<string, { id: string }>) => new Map([...goals].map(([code, g]) => [code, g.id]));

/** The live atlas.goals rows for these goal codes. Before migration 0007 there are no goal codes, so none. */
async function goalsByCode(db: Db, codes: readonly (string | null)[]): Promise<Map<string, { id: string; area: string }>> {
  const wanted = [...new Set(codes.filter((c): c is string => !!c))];
  if (!wanted.length) return new Map();
  const [has] = await db.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema = 'atlas' AND table_name = 'goals' AND column_name IN ('code', 'archived_at')",
  );
  if (has?.n !== 2) return new Map();
  // The codes go as JSON text, never as a JS array: the site's postgres.js client runs with fetch_types
  // off, so it can't encode array parameters and sends ["LS-003"] as the text LS-003, which Postgres
  // refuses as a malformed array literal (22P02). That refused every run mirror call from Dec 7 to the
  // fix (docs/operations/incidents/2026-12-07-run-recorder.md). PGlite accepts JS arrays, so unit tests
  // didn't see it; server/data/runRecorder.pg.test.ts runs this through the real driver.
  const found = await db.query<{ code: string; id: string; area: string }>(
    "SELECT code, id::text, area FROM atlas.goals WHERE code IN (SELECT jsonb_array_elements_text($1::jsonb)) AND archived_at IS NULL",
    [JSON.stringify(wanted)],
  );
  return new Map(found.map((g) => [g.code, { id: g.id, area: g.area }]));
}

/** input_ref and goal_id for a run of this catalog entry, from the contract play that runs it. */
export function attributionOf(catalogId: string, goalIds: ReadonlyMap<string, string>): { input_ref: string | null; goal_id: string | null } {
  const a = PLAY_INDEX[catalogId];
  if (!a) return { input_ref: null, goal_id: null };
  return { input_ref: `play:${a.agentId}/${a.play}`, goal_id: (a.goal && goalIds.get(a.goal)) || null };
}

/** One run, for server code such as the on-demand Run button. Throws when the run is refused. */
export async function recordAgentRun(db: Db, run: AgentRunRecord, opts: { memoryReady: boolean; nowMs?: number }): Promise<{ runId: string | null; outcome: "recorded" | "updated" | "unchanged" | "alreadyRecorded" }> {
  const r = await recordAgentRuns(db, [run], opts);
  if (r.refused.length) throw new Error(`Run not recorded: ${r.refused[0].reason}`);
  const outcome = r.recorded ? "recorded" : r.updated ? "updated" : r.unchanged ? "unchanged" : "alreadyRecorded";
  return { runId: r.runIds[0], outcome };
}
