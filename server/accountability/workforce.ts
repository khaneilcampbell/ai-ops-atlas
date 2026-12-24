// GET /api/missions/accountability/workforce (owner only): the ATLAS-AUTO-002 workforce mission scorecard,
// computed from production mission records on every read (src/accountability/workforceScorecard.ts). Read only:
// nothing is stored, granted or changed, and a configured autonomy level is only compared, never raised.

import type { Db } from "../data/db";
import { ESSENTIAL_ROLES } from "../../src/catalog/essentialRoles";
import { professionalProfile } from "../../src/organization/brief";
import { workforceScorecard, type ScorecardRecords } from "../../src/accountability/workforceScorecard";

export async function workforceRecords(db: Db): Promise<ScorecardRecords> {
  const [missions, tasks, events, deliverables, reviews, memory, runs] = await Promise.all([
    db.query<{ id: string; mode: "live" | "dry_run"; state: string }>("SELECT id, mode, state FROM atlas.missions"),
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
    db.query<{ agent_id: string; verified: boolean }>("SELECT agent_id, verification = 'verified' AS verified FROM atlas.memory_items WHERE agent_id IS NOT NULL"),
    db.query<{ agent_id: string; ok: number; failed: number }>(
      `SELECT agent_id, count(*) FILTER (WHERE status = 'succeeded')::int AS ok, count(*) FILTER (WHERE status = 'failed')::int AS failed
       FROM atlas.agent_runs WHERE started_at > now() - interval '30 days' GROUP BY agent_id`,
    ),
  ]);
  return {
    missions,
    tasks: tasks.map((t) => ({ id: t.id, missionId: t.mission_id, agentId: t.agent_id, kind: t.kind, state: t.state, attempts: t.attempts, revisions: t.revisions, costUsd: Number(t.cost_usd) || 0 })),
    events: events.map((e) => ({ missionId: e.mission_id, taskId: e.task_id, kind: e.kind, actor: e.actor })),
    deliverables: deliverables.map((d) => ({ missionId: d.mission_id, taskId: d.task_id, key: d.deliverable_key, version: d.version, verified: d.verified, dryRun: d.dry_run, createdBy: d.created_by })),
    reviews,
    memory: memory.map((m) => ({ agentId: m.agent_id, verified: m.verified })),
    runs: runs.map((r) => ({ agentId: r.agent_id, ok: r.ok, failed: r.failed })),
  };
}

/** The professional agents (the essential roles' members: no skills, automations or retired entries), each with its configured autonomy. */
export function workforceRoster(): { id: string; name: string; configuredAutonomy: number | null }[] {
  return ESSENTIAL_ROLES.flatMap((r) => r.agents).map((id) => {
    const p = professionalProfile(id);
    return { id, name: p?.name ?? id, configuredAutonomy: p?.autonomy ?? null };
  });
}

export async function workforceReport(db: Db) {
  return { method: "atlas-auto002@1", note: "Mission records only. Reports, catalog status and configured autonomy are not evidence.", ...workforceScorecard(workforceRoster(), await workforceRecords(db)) };
}
