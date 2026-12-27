// GET /api/missions/accountability/workforce (owner only): the ATLAS-AUTO-002 workforce mission scorecard,
// computed from production mission records on every read (src/accountability/workforceScorecard.ts). Read only:
// nothing is stored, granted or changed, and a configured autonomy level is only compared, never raised.
// Runs of an automation count for the agent that owns it (catalog `owned_by`, read from main); exam
// answers come from Academy assessments graded by someone other than the agent (0019, rejected ones left
// out); business value from measured, non-test outcome measurements attributed to the agent (0022).

import type { Db } from "../data/db";
import { ESSENTIAL_ROLES } from "../../src/catalog/essentialRoles";
import { professionalProfile } from "../../src/organization/brief";
import type { RosterAgent } from "../../src/executive/control/select";
import { workforceScorecard, type ScorecardRecords } from "../../src/accountability/workforceScorecard";

/** Automation id -> owning agent, from the roster on main. */
export const ownersOf = (roster: readonly RosterAgent[]): Map<string, string> => new Map(roster.filter((a) => a.ownedBy).map((a) => [a.id, a.ownedBy!]));

export async function workforceRecords(db: Db, owners: ReadonlyMap<string, string> = new Map()): Promise<ScorecardRecords> {
  const [missions, tasks, events, deliverables, reviews, memory, runs, exams, outcomes] = await Promise.all([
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
    db.query<{ agent_id: string; score: string | number }>(
      `SELECT agent_id, avg(score) AS score FROM atlas.academy_assessments
       WHERE grader <> agent_id AND owner_verdict IS DISTINCT FROM 'reject' GROUP BY agent_id`,
    ),
    db.query<{ agent_id: string; count: number }>(
      `SELECT k AS agent_id, count(*)::int AS count FROM atlas.outcome_measurements o, jsonb_object_keys(o.attribution) AS k
       WHERE o.value_status = 'measured' AND NOT o.test GROUP BY k`,
    ),
  ]);
  return {
    missions,
    tasks: tasks.map((t) => ({ id: t.id, missionId: t.mission_id, agentId: t.agent_id, kind: t.kind, state: t.state, attempts: t.attempts, revisions: t.revisions, costUsd: Number(t.cost_usd) || 0 })),
    events: events.map((e) => ({ missionId: e.mission_id, taskId: e.task_id, kind: e.kind, actor: e.actor })),
    deliverables: deliverables.map((d) => ({ missionId: d.mission_id, taskId: d.task_id, key: d.deliverable_key, version: d.version, verified: d.verified, dryRun: d.dry_run, createdBy: d.created_by })),
    reviews,
    memory: memory.map((m) => ({ agentId: m.agent_id, verified: m.verified })),
    runs: runs.map((r) => ({ agentId: owners.get(r.agent_id) ?? r.agent_id, ok: r.ok, failed: r.failed })),
    exams: exams.map((x) => ({ agentId: x.agent_id, score: Number(x.score) || 0 })),
    outcomes: outcomes.map((o) => ({ agentId: o.agent_id, count: o.count })),
  };
}

/** The professional agents (the essential roles' members: no skills, automations or retired entries), each with its configured autonomy. */
export function workforceRoster(): { id: string; name: string; configuredAutonomy: number | null }[] {
  return ESSENTIAL_ROLES.flatMap((r) => r.agents).map((id) => {
    const p = professionalProfile(id);
    return { id, name: p?.name ?? id, configuredAutonomy: p?.autonomy ?? null };
  });
}

export async function workforceReport(db: Db, roster?: () => Promise<RosterAgent[]>) {
  // Without the catalog, owned automation runs can't be credited: say so instead of guessing.
  let owners = new Map<string, string>();
  const limitations: string[] = [];
  try {
    if (roster) owners = ownersOf(await roster());
    else limitations.push("Owned automation runs not counted: no catalog roster.");
  } catch {
    limitations.push("Owned automation runs not counted: the catalog on main couldn't be read.");
  }
  return {
    method: "atlas-auto002@2",
    note: "Mission records only. Reports, catalog status and configured autonomy are not evidence.",
    limitations,
    ...workforceScorecard(workforceRoster(), await workforceRecords(db, owners)),
  };
}
