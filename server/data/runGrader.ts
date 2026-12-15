// Automatic run grades: every finished run in atlas.agent_runs gets one row in atlas.run_feedback,
// worked out from fixed rules, with no AI and no cost (Atlas Learning Cycle step 1, Khaneil 2026-12-15).
//
// The rules only use what the run record holds, so the grade says what Atlas can prove, nothing more:
//   finished       the run succeeded (failed, timed out and cancelled runs don't)
//   no error       no error text was recorded
//   reported       the run said what it did: its result_summary (for n8n runs, the summary of what it
//                  filed in the Output Library, server/data/runResults.ts), or for a GitHub Actions
//                  run the conclusion GitHub recorded on the run page
//   usual time     it took no more than 3x the agent's usual time (median of its last 30 days of
//                  succeeded runs, when there are at least 5), plus a minute of slack
// Verdicts: failed or timed out -> failed; cancelled -> unverified; succeeded -> passed when every
// check passed, unverified when the only miss is "reported" (it ran, but Atlas can't see what it
// produced), partial otherwise. A succeeded run is never graded failed, so the memory "skip" rule
// (server/memory/service.ts judge) behaves as before.
//
// The grade is written as created_by 'atlas-rules'. run_feedback is insert-only for the app role (one
// row per run, never edited), so the rules wait GRADE_DELAY_MINUTES after a run finishes: an agent
// that sends its own feedback (POST feedback) does so first, and the rules never replace it.
import type { Db } from "./db";
import type { Check } from "../../src/data/memory";

export const RULES_GRADER = "atlas-rules";
/** How far back each pass looks for finished runs without a grade (also the backfill window). */
export const GRADE_WINDOW_DAYS = 14;
/** Most runs graded per pass, so one mirror call stays well inside the 5-second statement limit. */
export const GRADE_BATCH = 300;
/** Head start for the run's own agent to send feedback before the rules grade it. */
export const GRADE_DELAY_MINUTES = 60;
/** A success with no result line yet waits longer: its Library summary can arrive with a later mirror call. */
export const SILENT_DELAY_HOURS = 24;
const MIN_RUNS_FOR_USUAL_TIME = 5;
const SLACK_MS = 60_000;

export type RunVerdict = "passed" | "partial" | "failed" | "unverified";

export interface GradableRun {
  status: string;
  resultSummary: string | null;
  error: string | null;
  /** A GitHub Actions run: GitHub's own conclusion is its result. */
  github?: boolean;
  durationMs: number | null;
  /** Median duration of the agent's recent succeeded runs, or null when there are too few. */
  usualMs: number | null;
}

export interface RuleGrade {
  verdict: RunVerdict;
  checks: Check[];
  qualityScore: number | null;
  errorClass: string | null;
  retryable: boolean | null;
  note: string;
}

const ERROR_RULES: readonly [RegExp, string, boolean | null][] = [
  [/time(d)?[ -]?out|timeout|deadline|took too long/i, "timeout", true],
  [/\b429\b|rate[ -]?limit|too many requests|quota|spend limit|credit/i, "rate-limit", true],
  [/\b40[13]\b|unauthori[sz]ed|forbidden|api key|token|credential|permission/i, "auth", false],
  [/\b404\b|not found|no such/i, "not-found", false],
  [/econn|enotfound|network|socket|fetch failed|\b50[234]\b|unavailable/i, "network", true],
  [/refused|invalid|malformed|validation|\b400\b|\b422\b/i, "invalid-input", false],
  [/json|parse|did not return|empty response|model/i, "model-output", true],
];

/** The error class and whether a retry could help, from the error text alone. */
export function classifyError(status: string, error: string | null): { errorClass: string; retryable: boolean | null } {
  if (status === "timed_out") return { errorClass: "timeout", retryable: true };
  if (error) for (const [re, errorClass, retryable] of ERROR_RULES) if (re.test(error)) return { errorClass, retryable };
  return { errorClass: error ? "other" : "unknown", retryable: null };
}

/** The grade for one finished run. Pure, so every rule is tested directly. */
export function ruleGradeOf(r: GradableRun): RuleGrade {
  const summary = r.resultSummary?.trim() ?? "";
  if (r.status === "failed" || r.status === "timed_out") {
    const { errorClass, retryable } = classifyError(r.status, r.error);
    return {
      verdict: "failed",
      checks: [{ name: "finished", passed: false, detail: r.status === "timed_out" ? "Timed out." : "Failed." }],
      qualityScore: 0,
      errorClass,
      retryable,
      note: `Graded by fixed rules (no AI): the run ${r.status === "timed_out" ? "timed out" : "failed"}.`,
    };
  }
  if (r.status === "cancelled") {
    return { verdict: "unverified", checks: [{ name: "finished", passed: false, detail: "Cancelled before it finished." }], qualityScore: null, errorClass: null, retryable: null, note: "Graded by fixed rules (no AI): cancelled, so there is nothing to grade." };
  }
  const checks: Check[] = [
    { name: "finished", passed: true },
    { name: "no error", passed: !r.error, ...(r.error ? { detail: r.error.slice(0, 200) } : {}) },
    { name: "reported", passed: !!summary || !!r.github, detail: summary ? summary.slice(0, 200) : r.github ? "GitHub Actions recorded the outcome on the run page." : "The run didn't say what it did." },
  ];
  if (r.durationMs != null && r.usualMs != null) {
    const limit = r.usualMs * 3 + SLACK_MS;
    checks.push({ name: "usual time", passed: r.durationMs <= limit, detail: `${seconds(r.durationMs)} (usual ${seconds(r.usualMs)}).` });
  }
  const missed = checks.filter((c) => !c.passed).map((c) => c.name);
  const verdict: RunVerdict = !missed.length ? "passed" : missed.length === 1 && missed[0] === "reported" ? "unverified" : "partial";
  return {
    verdict,
    checks,
    qualityScore: Math.round((100 * (checks.length - missed.length)) / checks.length),
    errorClass: null,
    retryable: null,
    note: `Graded by fixed rules (no AI): ${missed.length ? `missed ${missed.join(", ")}` : "every check passed"}.`,
  };
}

const seconds = (ms: number) => (ms < 90_000 ? `${Math.round(ms / 1000)}s` : `${Math.round(ms / 60_000)} min`);

/**
 * Grades finished runs from the last GRADE_WINDOW_DAYS that have no feedback yet, oldest first, at
 * most GRADE_BATCH per call, once they finished more than GRADE_DELAY_MINUTES ago. Safe to repeat: a run that already has feedback is never touched.
 * Needs migration 0003 (atlas.run_feedback). Returns how many runs it graded.
 */
export async function gradeUngradedRuns(db: Db, opts: { limit?: number; windowDays?: number } = {}): Promise<number> {
  const limit = Math.max(1, Math.min(opts.limit ?? GRADE_BATCH, GRADE_BATCH));
  const days = Math.max(1, Math.min(opts.windowDays ?? GRADE_WINDOW_DAYS, 90));
  const runs = await db.query<Record<string, unknown>>(
    `WITH todo AS (
       SELECT r.id, r.agent_id, r.task_key, r.status, r.result_summary, r.error, r.idempotency_key LIKE 'run:github:%' AS github,
              extract(epoch FROM (r.finished_at - r.started_at)) * 1000 AS ms
         FROM atlas.agent_runs r
        WHERE r.status IN ('succeeded', 'failed', 'timed_out', 'cancelled') AND r.finished_at IS NOT NULL
          AND r.finished_at < now() - make_interval(mins => ${GRADE_DELAY_MINUTES})
          AND (r.status <> 'succeeded' OR coalesce(r.result_summary, '') <> '' OR r.idempotency_key LIKE 'run:github:%'
               OR r.finished_at < now() - make_interval(hours => ${SILENT_DELAY_HOURS}))
          AND r.started_at > now() - make_interval(days => $1::int)
          AND NOT EXISTS (SELECT 1 FROM atlas.run_feedback f WHERE f.run_id = r.id)
        ORDER BY r.started_at
        LIMIT $2::int
     ),
     usual AS (
       SELECT r.agent_id, percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM (r.finished_at - r.started_at)) * 1000) AS ms, count(*) AS n
         FROM atlas.agent_runs r
        WHERE r.status = 'succeeded' AND r.finished_at IS NOT NULL AND r.started_at > now() - interval '30 days'
          AND r.agent_id IN (SELECT agent_id FROM todo)
        GROUP BY r.agent_id
     )
     SELECT t.id::text AS id, t.agent_id, t.task_key, t.status, t.result_summary, t.error, t.github, t.ms,
            CASE WHEN u.n >= ${MIN_RUNS_FOR_USUAL_TIME} THEN u.ms END AS usual_ms
       FROM todo t LEFT JOIN usual u ON u.agent_id = t.agent_id`,
    [days, limit],
  );
  if (!runs.length) return 0;
  const rows = runs.map((r) => {
    const ms = r.ms == null ? null : Math.max(0, Math.round(Number(r.ms)));
    const g = ruleGradeOf({
      status: r.status as string,
      resultSummary: (r.result_summary as string | null) ?? null,
      error: (r.error as string | null) ?? null,
      github: r.github === true || r.github === "t",
      durationMs: ms,
      usualMs: r.usual_ms == null ? null : Math.round(Number(r.usual_ms)),
    });
    return { run_id: r.id, agent_id: r.agent_id, task_key: r.task_key ?? null, verdict: g.verdict, checks: g.checks, quality_score: g.qualityScore, error_class: g.errorClass, retryable: g.retryable, duration_ms: ms, note: g.note };
  });
  // Rows go as one JSON text parameter (never a JS array: the site's driver can't encode arrays).
  const added = await db.query<{ id: string }>(
    `INSERT INTO atlas.run_feedback (run_id, agent_id, task_key, verdict, checks, quality_score, error_class, retryable, duration_ms, note, created_by)
     SELECT g.run_id, g.agent_id, g.task_key, g.verdict, coalesce(g.checks, '[]'::jsonb), g.quality_score, g.error_class, g.retryable, g.duration_ms, g.note, '${RULES_GRADER}'
       FROM jsonb_to_recordset($1::text::jsonb) AS g(run_id uuid, agent_id text, task_key text, verdict text, checks jsonb, quality_score smallint, error_class text, retryable boolean, duration_ms integer, note text)
     ON CONFLICT (run_id) DO NOTHING
     RETURNING id::text`,
    [JSON.stringify(rows)],
  );
  return added.length;
}
