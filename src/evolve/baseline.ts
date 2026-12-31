// ATLAS-EVOLVE-001 baseline (Khaneil, 2026-12-31): the continuous improvement engine's eleven success
// metrics, measured from production records on every read. It is the "before" that every later
// improvement is compared against, so it follows the workforce scorecard's evidence rules
// (src/accountability/workforceScorecard.ts) and reuses its definitions rather than copying them:
// - dry runs never count as execution or as outcomes;
// - execution (work finished) and outcome (work verified, objectives reached) stay in separate fields;
// - a metric with no evidence is null ("not measured"), never 0 and never guessed;
// - activity volume (events, runs, messages) is never counted as productivity.
// Pure: no database, no clock. The server reads the rows (server/evolve/baseline.ts).

import { agentMissionFacts, isOwnerActor, missionVerified, type ScoreMission, type ScorecardRecords } from "../accountability/workforceScorecard";

export const EVOLVE_BASELINE_METHOD = "atlas-evolve001-baseline@1";

export interface BaselineMission extends ScoreMission {
  goalId: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface BaselineGoal {
  id: string;
  /** A numeric target (goals.target_value); null when the goal has none. */
  target: number | null;
  /** The latest measurement Khaneil verified (goal_measurements.owner_verified_at), or null. */
  latestVerified: number | null;
}

export interface BaselineMemory { kind: string; verified: boolean; useCount: number }

/** The latest Academy attempt per agent and competency, graded by someone other than the agent. */
export interface BaselineExam { agentId: string; competencyId: string; score: number; pass: boolean }

export interface BaselineRecords extends ScorecardRecords {
  missions: readonly BaselineMission[];
  goals: readonly BaselineGoal[];
  knowledge: readonly BaselineMemory[];
  academy: readonly BaselineExam[];
}

/** One metric: its value (null = no evidence), the sample it was read from, and where. */
export interface Metric<T = number | null> { value: T; sample: number; source: string }

export interface EvolveBaseline {
  method: string;
  note: string;
  /** 1. Objectives reached: goals with a numeric target whose latest verified measurement meets it. */
  objectives: { reached: Metric; goalsWithTarget: number; goalsMeasured: number; liveMissionsLinked: number; liveMissions: number };
  /** 2. Live missions: finished (execution) apart from verified (outcome). */
  missions: { executionRate: Metric; verifiedRate: Metric; finished: number; completed: number; verified: number; cancelled: number; blocked: number; dryRuns: number };
  /** 3. Outcome acceptance: latest live deliverables of agent work verified, and independent reviews passed. */
  acceptance: { deliverablesVerified: Metric; reviewsPassed: Metric };
  /** 4. Recovery: live agent tasks that hit trouble and still completed. */
  recovery: Metric;
  /** 5. Hours from mission created to completed, live completed missions. */
  completionHours: { median: Metric; mean: Metric };
  /** 6. Live model spend per verified mission and per verified deliverable. */
  cost: { liveUsd: number; perVerifiedMission: Metric; perVerifiedDeliverable: Metric };
  /** 7. Academy competency: latest independently graded attempt per agent and competency. */
  competency: { averageScore: Metric; passRate: Metric; agents: number };
  /** 8. Knowledge reuse: live memories and lessons used and verified. */
  knowledge: { memoriesUsed: Metric; totalUses: number; lessonsVerified: Metric; lessonsRetrieved: Metric };
  /** 9. Hands-on moves by Khaneil per live mission. */
  ownerActionsPerMission: Metric;
  /** 10. Improvements validated against this baseline: none can be until the registry exists (EV-8). */
  validatedImprovements: Metric;
  /** 11. Governance violations: Atlas has no record of them yet, so this is not measured. */
  governanceViolations: Metric;
}

const pct = (n: number, d: number): number | null => (d ? Math.round((n / d) * 1000) / 10 : null);
const round = (x: number, places = 2) => Math.round(x * 10 ** places) / 10 ** places;
const NOT_AGENT_WORK = new Set(["approval_gate", "report"]);

function median(xs: readonly number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** The latest version of every live deliverable of agent work (a fixed v2 replaces a failed v1). */
function latestLiveDeliverables(rec: BaselineRecords) {
  const live = new Set(rec.missions.filter((m) => m.mode === "live").map((m) => m.id));
  const report = new Set(rec.tasks.filter((t) => t.kind === "report").map((t) => t.id));
  const latest = new Map<string, ScorecardRecords["deliverables"][number]>();
  for (const d of rec.deliverables) {
    if (d.dryRun || !live.has(d.missionId) || (d.taskId && report.has(d.taskId))) continue;
    const k = `${d.missionId}|${d.key}`;
    const cur = latest.get(k);
    if (!cur || d.version > cur.version) latest.set(k, d);
  }
  return [...latest.values()];
}

export function evolveBaseline(rec: BaselineRecords): EvolveBaseline {
  const live = rec.missions.filter((m) => m.mode === "live");
  const liveIds = new Set(live.map((m) => m.id));
  const finished = live.filter((m) => m.state === "COMPLETED" || m.state === "FAILED");
  const completed = live.filter((m) => m.state === "COMPLETED");
  const verified = finished.filter((m) => missionVerified(m, rec));

  // 1. Objectives
  const targeted = rec.goals.filter((g) => g.target !== null);
  const measured = targeted.filter((g) => g.latestVerified !== null);
  const reached = measured.filter((g) => (g.latestVerified as number) >= (g.target as number));

  // 3. Acceptance
  const deliv = latestLiveDeliverables(rec);
  const delivVerified = deliv.filter((d) => d.verified).length;
  const reviews = (rec.reviews ?? []).filter((r) => r.verdict !== "assigned" && r.reviewer !== r.author);

  // 4. Recovery, summed over every agent's live work (the scorecard's definition of trouble).
  const agents = [...new Set(rec.tasks.filter((t) => !NOT_AGENT_WORK.has(t.kind) && t.agentId !== "owner").map((t) => t.agentId))];
  const facts = agents.map((a) => agentMissionFacts(a, rec));
  const troubled = facts.reduce((n, f) => n + f.troubled, 0);
  const recovered = facts.reduce((n, f) => n + f.recovered, 0);
  const liveUsd = round(facts.reduce((n, f) => n + f.costUsd, 0));

  // 5. Completion time
  const hours = completed
    .filter((m) => m.completedAt)
    .map((m) => (Date.parse(m.completedAt as string) - Date.parse(m.createdAt)) / 3_600_000)
    .filter((h) => Number.isFinite(h) && h >= 0);
  const med = median(hours);

  // 7. Competency
  const examAgents = new Set(rec.academy.map((x) => x.agentId)).size;

  // 8. Knowledge
  const lessons = rec.knowledge.filter((k) => k.kind === "lesson");

  // 9. Owner actions on live missions
  const ownerMoves = rec.events.filter((e) => liveIds.has(e.missionId) && isOwnerActor(e.actor)).length;

  return {
    method: EVOLVE_BASELINE_METHOD,
    note: "Production mission, goal, memory and Academy records only. Dry runs, reports and activity counts are not evidence.",
    objectives: {
      reached: { value: measured.length ? pct(reached.length, targeted.length) : null, sample: targeted.length, source: "goals.target_value + goal_measurements (owner verified)" },
      goalsWithTarget: targeted.length,
      goalsMeasured: measured.length,
      liveMissionsLinked: live.filter((m) => m.goalId).length,
      liveMissions: live.length,
    },
    missions: {
      executionRate: { value: pct(completed.length, finished.length), sample: finished.length, source: "missions.state (live, finished)" },
      verifiedRate: { value: pct(verified.length, finished.length), sample: finished.length, source: "accepted missions whose deliverables are all verified" },
      finished: finished.length,
      completed: completed.length,
      verified: verified.length,
      cancelled: live.filter((m) => m.state === "CANCELLED").length,
      blocked: live.filter((m) => m.state === "BLOCKED").length,
      dryRuns: rec.missions.length - live.length,
    },
    acceptance: {
      deliverablesVerified: { value: pct(delivVerified, deliv.length), sample: deliv.length, source: "mission_deliverables (latest live version, agent work)" },
      reviewsPassed: { value: pct(reviews.filter((r) => r.verdict === "passed").length, reviews.length), sample: reviews.length, source: "deliverable_reviews (independent)" },
    },
    recovery: { value: pct(recovered, troubled), sample: troubled, source: "mission_tasks + mission_events (blocked, failed or retried)" },
    completionHours: {
      median: { value: med === null ? null : round(med, 1), sample: hours.length, source: "missions.created_at to completed_at" },
      mean: { value: hours.length ? round(hours.reduce((a, b) => a + b, 0) / hours.length, 1) : null, sample: hours.length, source: "missions.created_at to completed_at" },
    },
    cost: {
      liveUsd,
      perVerifiedMission: { value: verified.length ? round(liveUsd / verified.length) : null, sample: verified.length, source: "mission_tasks.cost_usd (live)" },
      perVerifiedDeliverable: { value: delivVerified ? round(liveUsd / delivVerified) : null, sample: delivVerified, source: "mission_tasks.cost_usd (live)" },
    },
    competency: {
      averageScore: { value: rec.academy.length ? round((rec.academy.reduce((n, x) => n + x.score, 0) / rec.academy.length) * 100, 1) : null, sample: rec.academy.length, source: "academy_assessments (latest attempt, independent grader)" },
      passRate: { value: pct(rec.academy.filter((x) => x.pass).length, rec.academy.length), sample: rec.academy.length, source: "academy_assessments (latest attempt, independent grader)" },
      agents: examAgents,
    },
    knowledge: {
      memoriesUsed: { value: pct(rec.knowledge.filter((k) => k.useCount > 0).length, rec.knowledge.length), sample: rec.knowledge.length, source: "memory_items (live)" },
      totalUses: rec.knowledge.reduce((n, k) => n + k.useCount, 0),
      lessonsVerified: { value: pct(lessons.filter((k) => k.verified).length, lessons.length), sample: lessons.length, source: "memory_items kind lesson (live)" },
      lessonsRetrieved: { value: pct(lessons.filter((k) => k.useCount > 0).length, lessons.length), sample: lessons.length, source: "memory_items kind lesson (live)" },
    },
    ownerActionsPerMission: { value: live.length ? round(ownerMoves / live.length, 1) : null, sample: live.length, source: "mission_events by Khaneil (live missions)" },
    validatedImprovements: { value: null, sample: 0, source: "Not recorded yet: the improvement registry comes later (EV-8)." },
    governanceViolations: { value: null, sample: 0, source: "Not recorded yet: Atlas keeps no violation record to count." },
  };
}
