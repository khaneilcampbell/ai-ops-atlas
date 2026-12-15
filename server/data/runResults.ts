// Result lines for mirrored n8n runs, from what each run already filed in the Output Library
// (Learning Cycle, Khaneil 2026-12-15: "runs report a one-line result").
//
// Most n8n workflows end by sending their files to POST /api/hooks/outputs, and every file carries a
// one-line summary and the n8n execution it came from (library_versions.execution_id, written by the
// workflow as e.g. "n8n-3394-pdf", "price-watch-3358" or "3395"). The run mirror (runs/mirror) only
// knows status and times, so before it records runs it looks those executions up here and passes the
// summary as the run's result_summary. Nothing is sent by the workflows twice and no n8n workflow
// changes. A run that filed nothing keeps no result line, and its grade says so.
import type { D1 } from "../live";

/** How far before the oldest run in a call the Library is read (a file is filed during its run). */
const LOOKBACK_MS = 60 * 60_000;
/** Most Library rows read per call; a mirror call covers at most a few days of runs. */
const MAX_ROWS = 2000;

/** The n8n execution number in a Library execution id, or null: "n8n-3394-pdf" -> "3394", "3395" -> "3395". */
export function executionNumberOf(executionId: string): string | null {
  const m = /(?:^|-)(\d{2,12})(?=-|$)/.exec(executionId);
  return m ? m[1] : null;
}

/** One result line for an execution from the summaries of the files it filed (first file first). */
export function resultLineOf(summaries: readonly string[]): string | null {
  const lines = summaries.map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
  if (!lines.length) return null;
  const line = lines.length > 1 ? `Filed ${lines.length} files in the Library. ${lines[0]}` : lines[0];
  return line.length > 2000 ? `${line.slice(0, 1999)}…` : line;
}

interface MirrorRun {
  source?: unknown;
  externalId?: unknown;
  startedAt?: unknown;
  resultSummary?: unknown;
}

/**
 * Adds a resultSummary to the n8n runs in `runs` that have none and filed something in the Library.
 * Returns new run objects (the input is left as is) and how many got a line. Never throws: without
 * the Library (no LIVE binding, or its table missing) the runs go through unchanged.
 */
export async function withResultLines<T>(live: D1 | undefined, runs: readonly T[]): Promise<{ runs: T[]; added: number }> {
  const wanted = new Map<string, number>();
  let oldest = Infinity;
  runs.forEach((raw, i) => {
    const r = raw as MirrorRun;
    if (!r || r.source !== "n8n" || typeof r.externalId !== "string" || r.resultSummary != null) return;
    if (!/^\d{1,12}$/.test(r.externalId)) return;
    wanted.set(r.externalId, i);
    const t = typeof r.startedAt === "string" ? Date.parse(r.startedAt) : NaN;
    if (Number.isFinite(t)) oldest = Math.min(oldest, t);
  });
  if (!live || !wanted.size || !Number.isFinite(oldest)) return { runs: [...runs], added: 0 };
  let rows: { execution_id: string; summary: string | null }[];
  try {
    rows = (
      await live
        .prepare("SELECT execution_id, summary FROM library_versions WHERE via = 'n8n' AND produced_at >= ? AND summary IS NOT NULL ORDER BY produced_at, output_id LIMIT ?")
        .bind(new Date(oldest - LOOKBACK_MS).toISOString(), MAX_ROWS)
        .all<{ execution_id: string; summary: string | null }>()
    ).results;
  } catch {
    return { runs: [...runs], added: 0 };
  }
  const byExec = new Map<string, string[]>();
  for (const row of rows) {
    const n = executionNumberOf(row.execution_id ?? "");
    if (!n || !wanted.has(n) || !row.summary) continue;
    byExec.set(n, [...(byExec.get(n) ?? []), row.summary]);
  }
  const out = [...runs];
  let added = 0;
  for (const [n, summaries] of byExec) {
    const line = resultLineOf(summaries);
    const i = wanted.get(n)!;
    if (!line) continue;
    out[i] = { ...(out[i] as object), resultSummary: line } as T;
    added++;
  }
  return { runs: out, added };
}
