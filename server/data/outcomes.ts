// Outcome intelligence in the database (Phase 1, docs/outcomes/phase-1-outcome-intelligence.md).
//
//   GET  outcomes                          each mission's latest check, its definition and history
//   POST outcomes/evaluate                 {mission?, at?} check one mission (or all) for the window
//                                          holding `at` (default now), store it, answer it
//
// Khaneil and Priya's "outcome-evaluator" key may run checks; only Khaneil and keys with outcome
// read access may read them, and an agent key only ever sees missions whose goal is "standard".
// Evidence is read as counts (runs, tasks, deliverables) plus the goal's own measurements: never a
// record's content, so nothing personal crosses into the evaluation. The rules are fixed code
// (src/outcomes/ladder.ts), no model call. Needs migration 0012; mission tables (0005) are optional.

import { evaluateOutcome, windowFor, type MeasuredValue, type OutcomeEvaluation, type OutcomeEvidence, type OutcomeMission } from "../../src/outcomes/ladder";
import { missionRunIds, OUTCOME_MISSIONS, outcomeMission } from "../../src/outcomes/missions";
import type { MetricUnit } from "../../src/strategy/types";
import { missionsReady } from "./agentReports";
import type { Db } from "./db";
import type { Actor } from "./policy";

type Answer = { status: number; body: unknown };
const ok = (body: unknown, status = 200): Answer => ({ status, body });
const no = (status: number, message: string): Answer => ({ status, body: { message } });

export const OUTCOMES_NOT_MIGRATED: Answer = no(503, "Outcome checks need database migration 0012 (outcome_evaluations).");

export async function outcomesReady(db: Db): Promise<boolean> {
  const [row] = await db.query<{ ok: boolean }>("SELECT to_regclass('atlas.outcome_evaluations') IS NOT NULL AS ok");
  return !!row?.ok;
}

export const canReadOutcomes = (a: Actor) => a.kind === "owner" || a.policy.outcomes === "read" || a.policy.outcomes === "evaluate";
export const canEvaluateOutcomes = (a: Actor) => a.kind === "owner" || a.policy.outcomes === "evaluate";
/** Agent keys see only missions on standard goals; personal and health goals stay Khaneil's. */
const visibleTo = (a: Actor, m: OutcomeMission) => a.kind === "owner" || m.sensitivity === "standard";

const num = (v: unknown) => (v == null ? 0 : Number(v));
const iso = (v: unknown) => (v == null ? null : new Date(v as string).toISOString());

/** Reads one mission's evidence for one window: counts and the goal's measurements only. */
export async function gatherEvidence(db: Db, m: OutcomeMission, window: { start: string; end: string }, now: Date): Promise<{ goalId: string | null; evidence: OutcomeEvidence }> {
  const agents = missionRunIds(m).join(",");
  const [goal] = await db.query<{ id: string; code: string; status: string; owner_confirmed_at: unknown; metric_unit: MetricUnit | null }>(
    "SELECT id, code, status, owner_confirmed_at, metric_unit FROM atlas.goals WHERE code = $1 AND archived_at IS NULL",
    [m.goalCode],
  );
  const goalId = goal?.id ?? null;
  const [runs] = await db.query<{ succeeded: unknown; failed: unknown; attributed: unknown; costed: unknown; cost: unknown; tokens: unknown; agents: string | null }>(
    `SELECT count(*) FILTER (WHERE status = 'succeeded') AS succeeded,
            count(*) FILTER (WHERE status = 'failed') AS failed,
            count(*) FILTER (WHERE status IN ('succeeded', 'failed') AND goal_id = $4::uuid) AS attributed,
            count(*) FILTER (WHERE status IN ('succeeded', 'failed') AND cost_usd IS NOT NULL) AS costed,
            coalesce(sum(cost_usd), 0) AS cost,
            coalesce(sum(coalesce(input_tokens, 0) + coalesce(output_tokens, 0)), 0) AS tokens,
            string_agg(DISTINCT agent_id, ',') AS agents
       FROM atlas.agent_runs
      WHERE (agent_id = ANY(string_to_array($1::text, ',')) OR goal_id = $4::uuid) AND started_at >= $2::timestamptz AND started_at < $3::timestamptz`,
    [agents, window.start, window.end, goalId],
  );
  let tasks = { completed: 0, failed: 0 };
  let deliverables = { produced: 0, verified: 0 };
  let measurements: MeasuredValue[] = [];
  if (goalId) {
    const [t] = await db.query<{ completed: unknown; failed: unknown }>(
      `SELECT count(*) FILTER (WHERE status = 'completed') AS completed, count(*) FILTER (WHERE status = 'failed') AS failed
         FROM atlas.tasks WHERE goal_id = $1 AND updated_at >= $2::timestamptz AND updated_at < $3::timestamptz`,
      [goalId, window.start, window.end],
    );
    tasks = { completed: num(t?.completed), failed: num(t?.failed) };
    if (await missionsReady(db)) {
      // Live missions only: a dry run proves the flow, never the work.
      const [mt] = await db.query<{ completed: unknown; failed: unknown }>(
        `SELECT count(*) FILTER (WHERE t.state = 'completed') AS completed, count(*) FILTER (WHERE t.state = 'failed') AS failed
           FROM atlas.mission_tasks t JOIN atlas.missions ms ON ms.id = t.mission_id
          WHERE ms.goal_id = $1 AND ms.mode = 'live' AND t.kind <> 'approval_gate' AND t.finished_at >= $2::timestamptz AND t.finished_at < $3::timestamptz`,
        [goalId, window.start, window.end],
      );
      tasks = { completed: tasks.completed + num(mt?.completed), failed: tasks.failed + num(mt?.failed) };
      // mission_deliverables.verified only says the maker's own report passed the engine's checks.
      // "Checked by someone other than its maker" needs more: Khaneil accepted the mission, or a review
      // step by a different agent passed the task that made it.
      const [d] = await db.query<{ produced: unknown; verified: unknown }>(
        `SELECT count(*) AS produced,
                count(*) FILTER (WHERE d.verified AND (ms.state = 'COMPLETED' OR EXISTS (
                  SELECT 1 FROM atlas.mission_tasks mk JOIN atlas.mission_tasks rv ON rv.mission_id = mk.mission_id AND rv.reviews = mk.plan_key
                   WHERE mk.id = d.task_id AND rv.kind = 'review' AND rv.state = 'completed' AND rv.outcome = 'passed' AND rv.agent_id <> mk.agent_id))) AS verified
           FROM atlas.mission_deliverables d JOIN atlas.missions ms ON ms.id = d.mission_id
          WHERE ms.goal_id = $1 AND NOT d.dry_run AND d.created_at >= $2::timestamptz AND d.created_at < $3::timestamptz`,
        [goalId, window.start, window.end],
      );
      deliverables = { produced: num(d?.produced), verified: num(d?.verified) };
    }
    const rows = await db.query<{ value: unknown; unit: MetricUnit; measured_at: unknown; source: string; evidence_url: string | null; origin: MeasuredValue["origin"]; owner_verified_at: unknown }>(
      `SELECT value, unit, measured_at, source, evidence_url, origin, owner_verified_at FROM atlas.goal_measurements
        WHERE goal_id = $1 AND measured_at >= $2::timestamptz AND measured_at < $3::timestamptz ORDER BY measured_at`,
      [goalId, window.start, window.end],
    );
    measurements = rows.map((r) => ({ value: Number(r.value), unit: r.unit, measuredAt: iso(r.measured_at)!, source: r.source, evidenceUrl: r.evidence_url, origin: r.origin, ownerVerifiedAt: iso(r.owner_verified_at) }));
  }
  return {
    goalId,
    evidence: {
      windowStart: window.start,
      windowEnd: window.end,
      now: now.toISOString(),
      goal: goal ? { code: goal.code, status: goal.status, ownerConfirmedAt: iso(goal.owner_confirmed_at), metricUnit: goal.metric_unit } : null,
      runs: { succeeded: num(runs?.succeeded), failed: num(runs?.failed), attributed: num(runs?.attributed), costedRuns: num(runs?.costed), costUsd: num(runs?.cost), tokens: num(runs?.tokens), agents: runs?.agents ? runs.agents.split(",").sort() : [] },
      tasks,
      deliverables,
      measurements,
    },
  };
}

/** Same mission, window, rules and evidence: the same key. Time of the check is left out on purpose. */
export async function evaluationKey(e: OutcomeEvaluation, evidence: OutcomeEvidence): Promise<string> {
  const stable = { ...evidence, now: evidence.now < evidence.windowEnd ? "open" : "closed" };
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify({ stable, v: e.rulesVersion })));
  const hash = [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
  return `outcome:${e.missionKey}:${e.windowEnd.slice(0, 10)}:${hash}`;
}

export interface StoredEvaluation extends OutcomeEvaluation {
  id: string;
  evaluator: string;
  createdAt: string;
  /** False when the same evidence had already been checked (nothing new was written). */
  fresh: boolean;
}

async function evaluateOne(db: Db, actor: Actor, m: OutcomeMission, at: Date, now: Date, correlationId: string): Promise<StoredEvaluation> {
  const window = windowFor(m, at);
  const { goalId, evidence } = await gatherEvidence(db, m, window, now);
  const e = evaluateOutcome(m, evidence);
  const key = await evaluationKey(e, evidence);
  const evaluator = actor.kind === "agent" && actor.policy.catalogId ? actor.policy.catalogId : m.verifier;
  // The stored evidence is counts and measurement figures only (no record text).
  const stored = { ...evidence, measurements: evidence.measurements.map(({ source: _s, ...rest }) => rest) };
  const [row] = await db.query<{ id: string; created_at: unknown }>(
    `INSERT INTO atlas.outcome_evaluations
       (mission_key, goal_id, goal_code, window_start, window_end, highest_level, outcome, baseline, target, actual, confidence,
        levels, evidence, resources, next_action, feedback, evaluator, rules_version, idempotency_key, correlation_id, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14::jsonb, $15, $16::jsonb, $17, $18, $19, $20, $21)
     ON CONFLICT (idempotency_key) DO NOTHING RETURNING id, created_at`,
    [m.key, goalId, m.goalCode, e.windowStart, e.windowEnd, e.highest, e.outcome, e.baseline, e.target, e.actual, e.confidence,
     JSON.stringify(e.levels), JSON.stringify(stored), JSON.stringify(e.resources), e.nextAction, JSON.stringify(e.feedback), evaluator, e.rulesVersion, key, correlationId, actor.name.slice(0, 120)],
  );
  if (row) return { ...e, id: row.id, evaluator, createdAt: iso(row.created_at)!, fresh: true };
  const [prev] = await db.query<{ id: string; evaluator: string; created_at: unknown }>("SELECT id, evaluator, created_at FROM atlas.outcome_evaluations WHERE idempotency_key = $1", [key]);
  return { ...e, id: prev.id, evaluator: prev.evaluator, createdAt: iso(prev.created_at)!, fresh: false };
}

const ISO = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2}))?$/;

/** POST outcomes/evaluate. A check never writes anything but its own row. */
export async function evaluateRoute(db: Db, actor: Actor, body: unknown, now = new Date()): Promise<Answer> {
  if (!canEvaluateOutcomes(actor)) return no(403, "This key can't run outcome checks.");
  if (!(await outcomesReady(db))) return OUTCOMES_NOT_MIGRATED;
  const b = (body ?? {}) as { mission?: unknown; at?: unknown; correlationId?: unknown };
  if (b.mission !== undefined && typeof b.mission !== "string") return no(400, "mission must be a mission key.");
  const missions = b.mission ? [outcomeMission(b.mission as string)].filter((m): m is OutcomeMission => !!m) : OUTCOME_MISSIONS.filter((m) => visibleTo(actor, m));
  if (b.mission && (!missions.length || !visibleTo(actor, missions[0]))) return no(404, "No such mission, or this key can't see it.");
  if (b.at !== undefined && (typeof b.at !== "string" || !ISO.test(b.at) || Number.isNaN(Date.parse(b.at)))) return no(400, "at must be an ISO date.");
  const at = b.at ? new Date(b.at as string) : now;
  if (at.getTime() > now.getTime()) return no(400, "at can't be in the future.");
  const correlationId = typeof b.correlationId === "string" && /^[A-Za-z0-9._:-]{8,120}$/.test(b.correlationId) ? b.correlationId : `outcome-check:${now.toISOString()}`;
  const evaluations: StoredEvaluation[] = [];
  for (const m of missions) evaluations.push(await evaluateOne(db, actor, m, at, now, correlationId));
  return ok({ evaluations });
}

/** GET outcomes: every visible mission, its latest check and its last eight. */
export async function readOutcomes(db: Db, actor: Actor): Promise<Answer> {
  if (!canReadOutcomes(actor)) return no(403, "This key can't read outcome checks.");
  if (!(await outcomesReady(db))) return OUTCOMES_NOT_MIGRATED;
  const missions = OUTCOME_MISSIONS.filter((m) => visibleTo(actor, m));
  const out = [];
  for (const m of missions) {
    const rows = await db.query<Record<string, unknown>>(
      `SELECT DISTINCT ON (window_end) id, window_start, window_end, highest_level, outcome, baseline, target, actual, confidence, levels, resources, next_action, feedback, evaluator, rules_version, created_at
         FROM atlas.outcome_evaluations WHERE mission_key = $1 ORDER BY window_end DESC, created_at DESC LIMIT 8`,
      [m.key],
    );
    const history = rows.map((r) => ({
      id: r.id,
      windowStart: iso(r.window_start),
      windowEnd: iso(r.window_end),
      highest: r.highest_level,
      outcome: r.outcome,
      baseline: r.baseline == null ? null : Number(r.baseline),
      target: Number(r.target),
      actual: r.actual == null ? null : Number(r.actual),
      confidence: r.confidence,
      levels: r.levels,
      resources: r.resources,
      nextAction: r.next_action,
      // An agent key sees the signal meant for planning, not Khaneil's own entries.
      feedback: r.feedback,
      evaluator: r.evaluator,
      rulesVersion: r.rules_version,
      createdAt: iso(r.created_at),
    }));
    out.push({ mission: m, latest: history[0] ?? null, history });
  }
  return ok({ missions: out });
}
