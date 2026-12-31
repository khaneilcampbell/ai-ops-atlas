// GET /api/missions/evolve/baseline (owner only): the ATLAS-EVOLVE-001 baseline, computed from production
// records on every read (src/evolve/baseline.ts). Read only: nothing is stored, granted, scheduled or
// called. Eight batched queries per read and no polling: the page reads it when Khaneil opens it.

import type { Db } from "../data/db";
import { evolveBaseline, type BaselineRecords } from "../../src/evolve/baseline";

const iso = (v: unknown): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : String(v));
const num = (v: unknown): number | null => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

export async function baselineRecords(db: Db): Promise<BaselineRecords> {
  const [missions, tasks, events, deliverables, reviews, goals, knowledge, academy] = await Promise.all([
    db.query<{ id: string; mode: "live" | "dry_run"; state: string; goal_id: string | null; created_at: unknown; completed_at: unknown }>(
      "SELECT id, mode, state, goal_id, created_at, completed_at FROM atlas.missions",
    ),
    db.query<{ id: string; mission_id: string; agent_id: string; kind: string; state: string; attempts: number; revisions: number; cost_usd: string | number | null }>(
      "SELECT id, mission_id, agent_id, kind, state, attempts, revisions, cost_usd FROM atlas.mission_tasks",
    ),
    db.query<{ mission_id: string; task_id: string | null; kind: string; actor: string }>("SELECT mission_id, task_id, kind, actor FROM atlas.mission_events"),
    db.query<{ mission_id: string; task_id: string | null; deliverable_key: string; version: number; verified: boolean; dry_run: boolean; created_by: string }>(
      "SELECT mission_id, task_id, deliverable_key, version, verified, dry_run, created_by FROM atlas.mission_deliverables",
    ),
    db.query<{ reviewer: string; author: string; verdict: string }>(
      "SELECT r.reviewer, d.created_by AS author, r.verdict FROM atlas.deliverable_reviews r JOIN atlas.mission_deliverables d ON d.id = r.deliverable_id",
    ),
    // Live goals with the latest measurement Khaneil verified (none when he verified none).
    db.query<{ id: string; target_value: string | number | null; latest: string | number | null }>(
      `SELECT g.id, g.target_value,
              (SELECT m.value FROM atlas.goal_measurements m WHERE m.goal_id = g.id AND m.owner_verified_at IS NOT NULL
               ORDER BY m.measured_at DESC LIMIT 1) AS latest
       FROM atlas.goals g WHERE g.archived_at IS NULL`,
    ),
    db.query<{ kind: string; verified: boolean; use_count: number | null }>(
      "SELECT kind, verification = 'verified' AS verified, use_count FROM atlas.memory_items WHERE retired_at IS NULL",
    ),
    db.query<{ agent_id: string; competency_id: string; score: string | number; pass: boolean }>(
      `SELECT DISTINCT ON (agent_id, competency_id) agent_id, competency_id, score, pass FROM atlas.academy_assessments
       WHERE grader <> agent_id AND owner_verdict IS DISTINCT FROM 'reject' ORDER BY agent_id, competency_id, created_at DESC`,
    ),
  ]);
  return {
    missions: missions.map((m) => ({ id: m.id, mode: m.mode, state: m.state, goalId: m.goal_id, createdAt: iso(m.created_at) ?? "", completedAt: iso(m.completed_at) })),
    tasks: tasks.map((t) => ({ id: t.id, missionId: t.mission_id, agentId: t.agent_id, kind: t.kind, state: t.state, attempts: t.attempts, revisions: t.revisions, costUsd: Number(t.cost_usd) || 0 })),
    events: events.map((e) => ({ missionId: e.mission_id, taskId: e.task_id, kind: e.kind, actor: e.actor })),
    deliverables: deliverables.map((d) => ({ missionId: d.mission_id, taskId: d.task_id, key: d.deliverable_key, version: d.version, verified: d.verified, dryRun: d.dry_run, createdBy: d.created_by })),
    reviews,
    goals: goals.map((g) => ({ id: g.id, target: num(g.target_value), latestVerified: num(g.latest) })),
    knowledge: knowledge.map((k) => ({ kind: k.kind, verified: k.verified === true, useCount: Number(k.use_count) || 0 })),
    academy: academy.map((x) => ({ agentId: x.agent_id, competencyId: x.competency_id, score: Number(x.score) || 0, pass: x.pass === true })),
  };
}

export async function evolveBaselineReport(db: Db) {
  return evolveBaseline(await baselineRecords(db));
}
