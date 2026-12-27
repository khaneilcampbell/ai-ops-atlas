// Workforce mission scorecard (ATLAS-AUTO-002, Khaneil 2026-12-24). Scores every agent on the brief's eight
// weighted competencies and its autonomy readiness (L0-L4) from mission records only: tasks, events,
// deliverables and independent reviews. A report, a completion message, a catalog status or a configured
// autonomy level counts for nothing on its own. Dry runs are counted apart and never as execution. A
// competency with no evidence is null ("unverified"), never zero and never guessed; the overall score is
// weighed over the evidenced competencies only, and is withheld when they cover under half the weight.
// Pure: no database, no clock. The server reads the rows (server/accountability/workforce.ts).

export const AUTO002_WEIGHTS = {
  mission_execution: 25,
  reasoning: 15,
  autonomy: 15,
  tools: 10,
  collaboration: 10,
  memory: 10,
  reliability: 10,
  business_value: 5,
} as const;
export type Competency = keyof typeof AUTO002_WEIGHTS;

export const AUTO002_EVIDENCE: Record<Competency, string> = {
  mission_execution: "Live mission tasks completed (half) and their deliverables verified (half)",
  reasoning: "Graded exam answers (EVAL-001/002 certify score), supplied from the certification records",
  autonomy: "Live tasks finished with no hands-on move by Khaneil",
  tools: "Messages Atlas accepted, of completion reports plus refused messages",
  collaboration: "Independent reviews the agent gave or received that passed",
  memory: "The agent's lessons and memories that Khaneil verified",
  reliability: "Runs that finished OK, of OK plus failed (supplied run counts, else live tasks without an error)",
  business_value: "Measured outcomes attributed to the agent's verified work",
};

/** The owner, as mission records name the actor of a hands-on move. */
export const isOwnerActor = (actor: string): boolean => /khaneil/i.test(actor);

export interface ScoreMission { id: string; mode: "live" | "dry_run"; state: string }
export interface ScoreTask { id: string; missionId: string; agentId: string; kind: string; state: string; attempts: number; revisions: number; costUsd: number }
export interface ScoreEvent { missionId: string; taskId: string | null; kind: string; actor: string }
export interface ScoreDeliverable { missionId: string; taskId?: string | null; key: string; version: number; verified: boolean; dryRun: boolean; createdBy: string }
export interface ScoreReview { reviewer: string; author: string; verdict: string }

export interface ScorecardRecords {
  missions: readonly ScoreMission[];
  tasks: readonly ScoreTask[];
  events: readonly ScoreEvent[];
  deliverables: readonly ScoreDeliverable[];
  reviews?: readonly ScoreReview[];
  memory?: readonly { agentId: string; verified: boolean }[];
  runs?: readonly { agentId: string; ok: number; failed: number }[];
  /** Graded exam score 0..1 per agent, from certification records (never from a self-report). */
  exams?: readonly { agentId: string; score: number }[];
  outcomes?: readonly { agentId: string; count: number }[];
}

export interface AgentMissionFacts {
  agentId: string;
  liveTasks: number;
  liveCompleted: number;
  firstPass: number;
  /** Live tasks that hit a block, a failure notice or a retry. */
  troubled: number;
  /** Of those, the ones that still completed. */
  recovered: number;
  /** Live tasks Khaneil moved by hand. */
  ownerTouched: number;
  liveMissions: number;
  dryRunTasks: number;
  deliverables: number;
  deliverablesVerified: number;
  reports: number;
  refused: number;
  reviewsPassed: number;
  reviewsTotal: number;
  costUsd: number;
}

// Approval gates are Khaneil's, and a "report" task is Atlas's code consolidating the other steps
// (engine mission.report): neither is an agent's work, and a consolidation can't be verified on its own.
const NOT_AGENT_WORK = new Set(["approval_gate", "report"]);

/** Deliverables of agent work only: drops what a consolidation (report) task filed. */
function agentDeliverables(rec: ScorecardRecords): ScoreDeliverable[] {
  const report = new Set(rec.tasks.filter((t) => t.kind === "report").map((t) => t.id));
  return latestDeliverables(rec.deliverables).filter((d) => !d.taskId || !report.has(d.taskId));
}

/** The latest version of every deliverable (mission + key), so a fixed v2 replaces a failed v1. */
function latestDeliverables(ds: readonly ScoreDeliverable[]): ScoreDeliverable[] {
  const m = new Map<string, ScoreDeliverable>();
  for (const d of ds) {
    const k = `${d.missionId}|${d.key}`;
    const cur = m.get(k);
    if (!cur || d.version > cur.version) m.set(k, d);
  }
  return [...m.values()];
}

export function agentMissionFacts(agentId: string, rec: ScorecardRecords): AgentMissionFacts {
  const mode = new Map(rec.missions.map((m) => [m.id, m.mode]));
  const mine = rec.tasks.filter((t) => t.agentId === agentId && !NOT_AGENT_WORK.has(t.kind));
  const live = mine.filter((t) => mode.get(t.missionId) === "live");
  const ids = new Set(live.map((t) => t.id));
  const evOf = new Map<string, ScoreEvent[]>();
  for (const e of rec.events) if (e.taskId && ids.has(e.taskId)) (evOf.get(e.taskId) ?? evOf.set(e.taskId, []).get(e.taskId)!).push(e);
  const troubledTask = (t: ScoreTask) =>
    t.attempts > 1 || (evOf.get(t.id) ?? []).some((e) => /task\.blocked|failure_notification|task\.recovered/.test(e.kind));
  const troubled = live.filter(troubledTask);
  const mineDeliv = agentDeliverables(rec).filter((d) => d.createdBy === agentId && !d.dryRun && mode.get(d.missionId) === "live");
  const msgs = rec.events.filter((e) => e.actor === agentId && mode.get(e.missionId) === "live");
  const reviews = (rec.reviews ?? []).filter((r) => r.reviewer === agentId || r.author === agentId);
  return {
    agentId,
    liveTasks: live.length,
    liveCompleted: live.filter((t) => t.state === "completed").length,
    firstPass: live.filter((t) => t.state === "completed" && t.attempts <= 1 && t.revisions === 0 && !troubledTask(t)).length,
    troubled: troubled.length,
    recovered: troubled.filter((t) => t.state === "completed").length,
    ownerTouched: live.filter((t) => (evOf.get(t.id) ?? []).some((e) => isOwnerActor(e.actor))).length,
    liveMissions: new Set(live.map((t) => t.missionId)).size,
    dryRunTasks: mine.length - live.length,
    deliverables: mineDeliv.length,
    deliverablesVerified: mineDeliv.filter((d) => d.verified).length,
    reports: msgs.filter((e) => e.kind === "message.completion_report").length,
    refused: msgs.filter((e) => e.kind === "message.refused").length,
    reviewsPassed: reviews.filter((r) => r.verdict === "passed").length,
    reviewsTotal: reviews.filter((r) => r.verdict !== "assigned").length,
    costUsd: live.reduce((n, t) => n + (Number(t.costUsd) || 0), 0),
  };
}

const share = (n: number, d: number) => (d ? n / d : 0);
const pct = (x: number) => Math.round(x * 1000) / 10;

export type CompetencyScores = Record<Competency, number | null>;

export function competencyScores(f: AgentMissionFacts, rec: ScorecardRecords): CompetencyScores {
  const mem = (rec.memory ?? []).filter((m) => m.agentId === f.agentId);
  const run = (rec.runs ?? []).filter((r) => r.agentId === f.agentId).reduce((a, r) => ({ ok: a.ok + r.ok, failed: a.failed + r.failed }), { ok: 0, failed: 0 });
  const exam = (rec.exams ?? []).find((x) => x.agentId === f.agentId);
  const outcomes = (rec.outcomes ?? []).filter((o) => o.agentId === f.agentId).reduce((n, o) => n + o.count, 0);
  const reliability = run.ok + run.failed ? share(run.ok, run.ok + run.failed) : f.liveTasks ? share(f.liveTasks - f.troubled + f.recovered, f.liveTasks) : null;
  return {
    mission_execution: f.liveTasks ? pct(0.5 * share(f.liveCompleted, f.liveTasks) + 0.5 * share(f.deliverablesVerified, f.deliverables)) : null,
    reasoning: exam ? pct(Math.max(0, Math.min(1, exam.score))) : null,
    autonomy: f.liveTasks ? pct(1 - share(f.ownerTouched, f.liveTasks)) : null,
    tools: f.reports + f.refused ? pct(share(f.reports, f.reports + f.refused)) : null,
    collaboration: f.reviewsTotal ? pct(share(f.reviewsPassed, f.reviewsTotal)) : null,
    memory: mem.length ? pct(share(mem.filter((m) => m.verified).length, mem.length)) : null,
    reliability: reliability === null ? null : pct(reliability),
    business_value: f.deliverablesVerified && outcomes ? 100 : null,
  };
}

export interface WeightedScore { score: number | null; coverage: number }

/** Weighted over evidenced competencies; withheld (null) when they cover under half the weight. */
export function weightedScore(s: CompetencyScores): WeightedScore {
  let w = 0;
  let sum = 0;
  for (const [k, v] of Object.entries(s) as [Competency, number | null][]) if (v !== null) { w += AUTO002_WEIGHTS[k]; sum += v * AUTO002_WEIGHTS[k]; }
  return { score: w >= 50 ? Math.round((sum / w) * 10) / 10 : null, coverage: w };
}

export type AutonomyLevel = 0 | 1 | 2 | 3 | 4;
export const AUTONOMY_LABEL: Record<AutonomyLevel, string> = {
  0: "L0 Advisory only",
  1: "L1 Human-directed execution",
  2: "L2 Supervised mission execution",
  3: "L3 Bounded autonomous execution",
  4: "L4 Coordinated multi-agent execution",
};

export interface AutonomyReadiness { level: AutonomyLevel; label: string; next: string; configured: number | null; aboveEvidence: boolean }

/** The highest level the records prove. Each gate names what is missing for the next one. */
export function autonomyReadiness(f: AgentMissionFacts, verifiedTeamMissions: number, configured: number | null = null): AutonomyReadiness {
  const verifiedShare = share(f.deliverablesVerified, f.deliverables);
  const gates: [AutonomyLevel, boolean, string][] = [
    [1, f.liveCompleted >= 1, "complete one live mission task"],
    [2, f.deliverablesVerified >= 1 && share(f.refused, f.reports + f.refused) < 0.25, "get one live deliverable verified, with under a quarter of its messages refused"],
    [3, f.liveMissions >= 3 && verifiedShare >= 0.8 && share(f.firstPass, f.liveTasks) >= 0.8 && share(f.ownerTouched, f.liveTasks) <= 0.2, "3 live missions with 80% of deliverables verified, 80% first-pass tasks and at most 20% moved by hand"],
    [4, verifiedTeamMissions >= 2, "2 verified missions shared with other agents"],
  ];
  let level: AutonomyLevel = 0;
  let next = "";
  for (const [l, ok, need] of gates) {
    if (!ok) { next = `For ${AUTONOMY_LABEL[l]}: ${need}.`; break; }
    level = l;
  }
  return { level, label: AUTONOMY_LABEL[level], next: next || "Highest level reached.", configured, aboveEvidence: configured !== null && configured > level };
}

export interface WorkforceMetrics {
  liveMissionsFinished: number;
  verifiedMissions: number;
  verifiedCompletionRate: number | null;
  humanInterventionRate: number | null;
  firstPassRate: number | null;
  recoveryRate: number | null;
  liveCostUsd: number;
  dryRunMissions: number;
}

/** A live mission is verified only when Khaneil accepted it and every latest live deliverable of agent work is verified. */
export function missionVerified(m: ScoreMission, rec: ScorecardRecords): boolean {
  if (m.mode !== "live" || m.state !== "COMPLETED") return false;
  const ds = agentDeliverables(rec).filter((d) => d.missionId === m.id && !d.dryRun);
  return ds.length > 0 && ds.every((d) => d.verified);
}

export interface AgentScorecard { name: string; facts: AgentMissionFacts; scores: CompetencyScores; overall: WeightedScore; autonomy: AutonomyReadiness }

export function workforceScorecard(agents: readonly { id: string; name: string; configuredAutonomy?: number | null }[], rec: ScorecardRecords): { metrics: WorkforceMetrics; agents: AgentScorecard[] } {
  const finished = rec.missions.filter((m) => m.mode === "live" && ["COMPLETED", "FAILED"].includes(m.state));
  const verified = finished.filter((m) => missionVerified(m, rec));
  const teamOf = (id: string) => new Set(rec.tasks.filter((t) => t.missionId === id && t.agentId !== "owner").map((t) => t.agentId));
  const cards = agents.map((a) => {
    const facts = agentMissionFacts(a.id, rec);
    const scores = competencyScores(facts, rec);
    const team = verified.filter((m) => teamOf(m.id).has(a.id) && teamOf(m.id).size >= 2).length;
    return { name: a.name, facts, scores, overall: weightedScore(scores), autonomy: autonomyReadiness(facts, team, a.configuredAutonomy ?? null) };
  });
  const sum = (k: keyof AgentMissionFacts) => cards.reduce((n, c) => n + (c.facts[k] as number), 0);
  const liveTasks = sum("liveTasks");
  return {
    metrics: {
      liveMissionsFinished: finished.length,
      verifiedMissions: verified.length,
      verifiedCompletionRate: finished.length ? pct(share(verified.length, finished.length)) : null,
      humanInterventionRate: liveTasks ? pct(share(sum("ownerTouched"), liveTasks)) : null,
      firstPassRate: liveTasks ? pct(share(sum("firstPass"), liveTasks)) : null,
      recoveryRate: sum("troubled") ? pct(share(sum("recovered"), sum("troubled"))) : null,
      liveCostUsd: Math.round(sum("costUsd") * 100) / 100,
      dryRunMissions: rec.missions.filter((m) => m.mode === "dry_run").length,
    },
    agents: cards,
  };
}
