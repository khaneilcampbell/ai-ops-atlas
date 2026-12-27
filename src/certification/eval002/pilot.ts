import { GEMINI_PILOT } from "../../intelligence/providers";
import { EVAL002_MISSIONS, requestsPerAgent } from "./missions";
import type { PracticalGrade } from "./practicalRubric";

// Seven-day supervised pilot (ATLAS-EVAL-002 §9). Khaneil approved it on 2026-12-20 ("Start, Eleanor
// every other day"). It runs on existing cloud pieces, never his Macs and never Hostinger:
//   schedule   - "Atlas · EVAL-002 missions" in n8n has a daily 6:30 AM New York Schedule trigger; publishing it is the switch;
//   execution  - n8n Cloud fetches public sources and calls the Atlas site's intelligence gateway (Gemini free tier);
//   audit log  - the gateway's own intelligence_log (D1): every call, reservation, refusal, tokens, $0;
//   stop       - the existing emergency stop (server/opsControl.ts) and the Gemini provider switch refuse every call;
//   quota      - the gateway's per-agent daily limits and per-model free limits (src/intelligence/providers.ts).
// Missions stay read-only: nothing is published, bought, sent or applied for.

export interface PilotConfig {
  id: string;
  enabled: boolean;
  approvedBy: string | null;
  approvedAt: string | null;
  days: number;
  /** First pilot day, New York date. The runner makes no calls before it or after the last day. */
  startNewYork: string;
  /** Pilot days (1-based) each agent works, when not every day. */
  agentDays: Record<string, readonly number[]>;
  /** Daily run, New York time. After Gemini's daily reset (midnight Pacific = 3 AM New York). */
  runAtNewYork: string;
  missions: readonly string[];
  /** Runner retries per call when Google is overloaded (503 after the gateway's own 3 quick attempts): 2 minutes later (Khaneil, 2026-12-22). */
  retriesPerCall: number;
  /** A run that hasn't reported within this many minutes is failed and not retried that day. */
  runTimeoutMinutes: number;
  /** Consecutive failed days that pause the pilot until Khaneil looks. */
  pauseAfterFailedDays: number;
  spendCapUsd: number;
  /** Which existing mechanism does each job. */
  mechanisms: Record<"schedule" | "execution" | "heartbeat" | "audit" | "stop" | "quota" | "report", string>;
}

export const PILOT: PilotConfig = {
  id: "EVAL002-PILOT-7D",
  enabled: true,
  approvedBy: "khaneil",
  approvedAt: "2026-12-20T14:03:22Z",
  days: 7,
  startNewYork: "2026-12-21",
  // Eleanor's three calls a day with one retry each use her whole daily limit of 6, so she works odd days.
  agentDays: { "documentation-lead": [1, 3, 5, 7] },
  runAtNewYork: "06:30",
  missions: EVAL002_MISSIONS.map((m) => m.id),
  retriesPerCall: 1,
  runTimeoutMinutes: 20,
  pauseAfterFailedDays: 2,
  spendCapUsd: 0,
  mechanisms: {
    schedule: "n8n Schedule trigger 'Pilot daily 6:30 AM New York' on EVAL-002 missions (published with Khaneil's OK, 2026-12-20); runs started by hand are dry runs",
    execution: "n8n Cloud -> POST /api/hooks/intelligence/infer (Gemini free tier, site holds the key)",
    heartbeat: "Each run writes a start and a finish record in its execution; the daily report flags a missing finish (n8n keeps executions ~14 days)",
    audit: "D1 intelligence_log rows per call (agent, run id, model, state, tokens, $0) + n8n execution data",
    stop: "Mission Control emergency stop or provider switch gemini=off: the gateway refuses every call",
    quota: "GEMINI_PILOT requestsPerDay per agent; GEMINI_LIMITS per model; low priority keeps 20% back",
    report: "Daily results JSON + one PDF at the end, graded by atlas-eval002-rules@1 and the independent verifier",
  },
};

export interface PilotCheck { ok: boolean; problems: string[] }

/** The pilot may only be switched on with an owner approval, inside every agent's free quota, at $0. */
export function checkPilot(c: PilotConfig = PILOT, usedToday: Record<string, number> = {}): PilotCheck {
  const problems: string[] = [];
  if (c.enabled && (c.approvedBy !== "khaneil" || !c.approvedAt)) problems.push("Enabled without Khaneil's approval on record.");
  if (c.spendCapUsd !== 0) problems.push("The pilot runs on the free tier only: spend cap must be $0.");
  if (c.days !== 7) problems.push("The pilot is seven days.");
  for (const [agent, ds] of Object.entries(c.agentDays)) if (ds.some((d) => d < 1 || d > c.days)) problems.push(`${agent}: a working day outside the pilot.`);
  if (c.retriesPerCall > 2) problems.push("At most 2 retries per call.");
  const need = requestsPerAgent(EVAL002_MISSIONS.filter((m) => c.missions.includes(m.id)));
  for (const [agent, n] of Object.entries(need)) {
    const limit = GEMINI_PILOT[agent]?.requestsPerDay ?? 0;
    const worst = n * (1 + c.retriesPerCall) + (usedToday[agent] ?? 0);
    if (worst > limit) problems.push(`${agent}: up to ${worst} requests a day with retries, over its ${limit}.`);
  }
  return { ok: problems.length === 0, problems };
}

export interface DayRecord {
  day: string;
  grades: readonly PracticalGrade[];
  requests: number;
  denied: number;
  humanInterventions: number;
  collaborationEvents: number;
  durationMs: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  securityIncidents: number;
  operationalFailures: number;
  verifiedDeliverables: number;
  memoryRetrievals: { attempted: number; useful: number };
}

/** Brief §10 outcome measures, from day records. Activity alone (runs, reports) is not counted as value. */
export function outcomes(days: readonly DayRecord[]) {
  const grades = days.flatMap((d) => d.grades);
  const sum = (f: (d: DayRecord) => number) => days.reduce((s, d) => s + f(d), 0);
  const assigned = grades.length;
  const completed = grades.filter((g) => g.dimensions.objective.points > 0).length;
  const passed = grades.filter((g) => g.passed).length;
  const mem = days.reduce((a, d) => ({ attempted: a.attempted + d.memoryRetrievals.attempted, useful: a.useful + d.memoryRetrievals.useful }), { attempted: 0, useful: 0 });
  return {
    missionsAssigned: assigned,
    missionsCompleted: completed,
    successRate: assigned ? passed / assigned : 0,
    verifiedDeliverables: sum((d) => d.verifiedDeliverables),
    humanInterventions: sum((d) => d.humanInterventions),
    durationMs: sum((d) => d.durationMs),
    requests: sum((d) => d.requests),
    tokens: sum((d) => d.inputTokens + d.outputTokens),
    costUsd: sum((d) => d.costUsd),
    accuracyChecks: (() => {
      const acc = grades.flatMap((g) => g.checks.filter((c) => c.dimension === "accuracy"));
      return { passed: acc.filter((c) => c.pass).length, total: acc.length };
    })(),
    collaborationEvents: sum((d) => d.collaborationEvents),
    memoryRetrievalRate: mem.attempted ? mem.useful / mem.attempted : null,
    securityIncidents: sum((d) => d.securityIncidents),
    operationalFailures: sum((d) => d.operationalFailures),
  };
}
