import type { Db } from "../data/db";
import { WORKER_OFFLINE_MS } from "../runtime/queue";

// ATLAS-CONT-001 daily executive brief. Built only from records that prove something happened:
// accepted missions, reviewed deliverables, reported cloud jobs, graded exams, Stripe payments verified
// by Khaneil, reviewed knowledge. Scheduled work, proposed missions, plans and dry runs are listed as
// what they are and never counted as results. A section whose records can't be read says so instead of
// showing zero. No model call: the brief is counts and links, written by code.

const DAY = 86_400_000;

export interface BriefSection<T> {
  /** null when the records couldn't be read (the brief says so instead of showing zero). */
  value: T | null;
  source: string;
}

async function read<T>(source: string, fn: () => Promise<T>): Promise<BriefSection<T>> {
  try {
    return { value: await fn(), source };
  } catch {
    return { value: null, source };
  }
}

const num = (v: unknown) => Number(v) || 0;

export async function dailyBrief(db: Db, now: number, hours = 24) {
  const since = new Date(now - hours * 3_600_000).toISOString();
  // The engine writes owner moves as "mission.<event>" (engine.ts moveMission), so an acceptance is
  // "mission.owner.accepted". Until Dec 25 this read "owner.accepted" and never counted one (UX-005A).
  const missionsCompleted = await read("atlas.mission_events mission.owner.accepted, atlas.missions (live only)", async () =>
    db.query<{ code: string; title: string; template: string | null; correlation_id: string; spent_usd: string }>(
      `SELECT m.code, m.title, m.template, m.correlation_id, m.spent_usd FROM atlas.mission_events e JOIN atlas.missions m ON m.id = e.mission_id
        WHERE e.kind = 'mission.owner.accepted' AND e.created_at > $1 AND m.mode = 'live' ORDER BY e.created_at`,
      [since],
    ),
  );
  const missionStates = await read("atlas.missions", async () =>
    db.query<{ state: string; mode: string; n: number }>(
      "SELECT state, mode, count(*)::int AS n FROM atlas.missions WHERE state NOT IN ('COMPLETED', 'CANCELLED') OR updated_at > $1 GROUP BY 1, 2",
      [since],
    ),
  );
  const failed = await read("atlas.missions FAILED/BLOCKED", async () =>
    db.query<{ code: string; state: string; state_reason: string | null }>(
      "SELECT code, state, state_reason FROM atlas.missions WHERE state IN ('FAILED', 'BLOCKED', 'PAUSED') AND updated_at > $1 ORDER BY updated_at DESC LIMIT 10",
      [new Date(now - 7 * DAY).toISOString()],
    ),
  );
  const deliverables = await read("atlas.mission_deliverables verified, not dry run", async () => {
    const [r] = await db.query<{ verified: number; unverified: number }>(
      "SELECT count(*) FILTER (WHERE verified)::int AS verified, count(*) FILTER (WHERE NOT verified)::int AS unverified FROM atlas.mission_deliverables WHERE created_at > $1 AND NOT dry_run",
      [since],
    );
    return r;
  });
  const reviews = await read("atlas.deliverable_reviews (test rows left out)", async () => {
    const [r] = await db.query<{ passed: number; failed: number }>(
      "SELECT count(*) FILTER (WHERE checks_passed)::int AS passed, count(*) FILTER (WHERE NOT checks_passed)::int AS failed FROM atlas.deliverable_reviews WHERE created_at > $1 AND NOT test",
      [since],
    );
    return r;
  });
  const cloud = await read("atlas.runtime_jobs, atlas.runtime_workers", async () => {
    const jobs = await db.query<{ state: string; n: number }>("SELECT state, count(*)::int AS n FROM atlas.runtime_jobs WHERE created_at > $1 GROUP BY 1", [since]);
    const workers = await db.query<{ worker_id: string; state: string; last_heartbeat_at: string | Date; metrics: Record<string, unknown> | null }>(
      "SELECT worker_id, state, last_heartbeat_at, metrics FROM atlas.runtime_workers ORDER BY last_heartbeat_at DESC LIMIT 5",
    );
    return {
      jobs: Object.fromEntries(jobs.map((j) => [j.state, j.n])),
      workers: workers.map((w) => {
        const seen = new Date(w.last_heartbeat_at).getTime();
        return {
          id: w.worker_id,
          online: w.state === "running" && now - seen < WORKER_OFFLINE_MS,
          lastHeartbeat: new Date(seen).toISOString(),
          uptimeHours: Math.round(num(w.metrics?.uptime_s) / 360) / 10,
          memUsedMb: num(w.metrics?.mem_used_mb),
          memTotalMb: num(w.metrics?.mem_total_mb),
          crewRuntime: num(w.metrics?.crew_runtime) === 1,
        };
      }),
    };
  });
  const academy = await read("atlas.academy_assessments", async () =>
    db.query<{ agent_id: string; graded: number; passed: number; avg: string | null }>(
      "SELECT agent_id, count(*)::int AS graded, count(*) FILTER (WHERE pass)::int AS passed, round(avg(score), 3)::text AS avg FROM atlas.academy_assessments WHERE created_at > $1 AND mode <> 'fixture' GROUP BY 1 ORDER BY 1",
      [since],
    ),
  );
  const knowledge = await read("atlas.knowledge_candidates, atlas.memory_items verified", async () => {
    const [k] = await db.query<{ accepted: number; pending: number }>(
      "SELECT count(*) FILTER (WHERE status = 'accepted' AND decided_at > $1)::int AS accepted, count(*) FILTER (WHERE status = 'pending')::int AS pending FROM atlas.knowledge_candidates",
      [since],
    );
    const [m] = await db.query<{ verified: number }>("SELECT count(*)::int AS verified FROM atlas.memory_items WHERE verified_at > $1 AND retired_at IS NULL", [since]);
    return { acceptedCandidates: k.accepted, pendingCandidates: k.pending, newlyVerifiedMemory: m.verified };
  });
  const revenue = await read("atlas.commerce_payments (live mode, verified by Khaneil)", async () => {
    const [r] = await db.query<{ n: number; net: number }>(
      "SELECT count(*)::int AS n, coalesce(sum(gross_cents - refund_cents - fee_cents), 0)::int AS net FROM atlas.commerce_payments WHERE livemode AND verified_at IS NOT NULL AND created_at > $1",
      [since],
    );
    return { payments: r.n, netUsd: r.net / 100 };
  });
  const runs = await read("atlas.agent_runs", async () => {
    const [r] = await db.query<{ total: number; failed: number; cost: string }>(
      "SELECT count(*)::int AS total, count(*) FILTER (WHERE status = 'failed')::int AS failed, coalesce(sum(cost_usd), 0)::text AS cost FROM atlas.agent_runs WHERE started_at > $1",
      [since],
    );
    return { total: r.total, failed: r.failed, recordedCostUsd: Math.round(num(r.cost) * 100) / 100 };
  });
  const approvals = await read("atlas.approvals pending", async () =>
    db.query<{ kind: string; proposed_action: string; created_at: string | Date }>(
      "SELECT kind, proposed_action, created_at FROM atlas.approvals WHERE status = 'pending' ORDER BY created_at LIMIT 10",
    ),
  );
  const proposed = await read("atlas.mission_events program.proposed (not results)", async () =>
    db.query<{ code: string; detail: string }>(
      "SELECT m.code, e.detail FROM atlas.mission_events e JOIN atlas.missions m ON m.id = e.mission_id WHERE e.kind = 'program.proposed' AND e.created_at > $1 ORDER BY e.created_at",
      [since],
    ),
  );
  const risks: string[] = [];
  if (cloud.value && !cloud.value.workers.some((w) => w.online)) risks.push("No cloud worker has sent a heartbeat in the last 30 minutes; cloud missions wait.");
  if (failed.value?.length) risks.push(`${failed.value.length} mission(s) failed, blocked or paused in the last 7 days.`);
  if (runs.value && runs.value.failed) risks.push(`${runs.value.failed} agent run(s) failed in the window.`);
  for (const [name, s] of Object.entries({ missionsCompleted, deliverables, reviews, cloud, academy, knowledge, revenue, runs, approvals }))
    if (s.value === null) risks.push(`The ${name} records couldn't be read, so that part of the brief is unknown, not zero.`);
  return {
    window: { from: since, to: new Date(now).toISOString(), hours },
    rule: "Results count only accepted live missions, reviewed deliverables, reported cloud jobs, graded exams, reviewed knowledge and verified Stripe payments. Proposed, scheduled and dry-run work is listed separately and never counted.",
    results: { missionsCompleted, deliverables, reviews, cloud, academy, knowledge, revenue },
    activity: { runs, missionStates, proposed },
    attention: { approvals, failed, risks },
  };
}

export type DailyBrief = Awaited<ReturnType<typeof dailyBrief>>;
