import { SET_ASIDE, setAsideCandidates, setAsideReason, type BlockedMission } from "../../src/missions/setAside";
import { recordMissionEvent, setAsideMission, type Deps } from "./engine";

// VELOCITY-001 Phase 2b on the mission heartbeat: set aside missions blocked for a day with nothing happening,
// under Khaneil's Tier A standing approval (card 2027-01-02 03:49Z). One batched read per beat; each set-aside
// is one state move plus one decided approval row, so it is traceable like any approval Khaneil makes.

export type SetAsideOutcome = { setAside: string[]; reason?: string };

export async function runSetAside(d: Deps, now: number): Promise<SetAsideOutcome> {
  // Fails closed: with the stop on, or unreadable, nothing moves.
  const stop = await d.stop().catch(() => "The emergency stop state can't be read.");
  if (stop) return { setAside: [], reason: `Emergency stop: ${stop}` };
  const rows = await d.db.query<{ id: string; code: string; state: string; last_at: string; waiting: boolean; done_today: number }>(
    `SELECT m.id, m.code, m.state,
            greatest(m.updated_at, coalesce((SELECT max(e.created_at) FROM atlas.mission_events e WHERE e.mission_id = m.id), m.updated_at)) AS last_at,
            EXISTS (SELECT 1 FROM atlas.mission_tasks t WHERE t.mission_id = m.id
                     AND (t.state = 'awaiting_approval' OR (t.state = 'ready' AND t.lease_until > now()))) AS waiting,
            (SELECT count(*)::int FROM atlas.mission_events e WHERE e.kind = 'mission.standing.set_aside' AND e.created_at > $1) AS done_today
       FROM atlas.missions m WHERE m.state = 'BLOCKED'`,
    [new Date(now - 86_400_000).toISOString()],
  );
  if (!rows.length) return { setAside: [] };
  const blocked: BlockedMission[] = rows.map((r) => ({ id: r.id, code: r.code, state: r.state, lastActivityAt: new Date(r.last_at).getTime(), waiting: !!r.waiting }));
  const picks = setAsideCandidates(blocked, now, Number(rows[0].done_today) || 0);
  const done: string[] = [];
  for (const m of picks) {
    const reason = setAsideReason(m, now);
    if (!(await setAsideMission(d, m.id, SET_ASIDE.actor, reason))) continue;
    await d.db.query(
      `INSERT INTO atlas.approvals (kind, proposed_action, context, area, payload, status, requested_by, reviewer, decision_note, decided_at)
       VALUES ('other', $1, $2, 'projects', $3::jsonb, 'approved', $4, $5, 'Tier A routine action: set aside a blocked mission.', now())`,
      [`Set aside ${m.code} to free its mission slot`, reason, JSON.stringify({ tier: "A", action: "mission.set_aside", mission_id: m.id, mission_code: m.code }), SET_ASIDE.actor, SET_ASIDE.reviewer],
    );
    await recordMissionEvent(d.db, m.id, "standing.approved", SET_ASIDE.actor, `Set aside under Khaneil's Tier A standing approval (card 2027-01-02 03:49Z).`);
    done.push(m.code);
  }
  return { setAside: done };
}
