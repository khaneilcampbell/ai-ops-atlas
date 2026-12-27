// Atlas rechecks a model-free report from its own cloud worker (Khaneil 2026-12-22, Mission Receipts:
// "Recheck the numbers"). The operational readiness review is fixed rules over records the site chose
// (api.ts context). The site keeps those exact records on the job (0027 served_context), and when the report
// comes back it runs the same rules itself, from the same file the worker runs, and compares the findings.
// Only the record-based findings are compared: host measurements (memory, disk) are the worker's own, so the
// one rule that reads them is left out of the comparison and the receipt says so.

import type { Db } from "../data/db";
import { review } from "../../ops/oracle-runtime/worker/jobs/operations-review.mjs";
import type { Recheck } from "../missions/engine";

export const RECHECKED_WORK = "operations.cloud_review";
/** The one finding that comes from the worker's own host measurements, which the site can't see. */
const HOST_ONLY = /^Worker disk is over 80% full/;

/** Keeps the records served for a job, so its report can be rechecked. False before 0027 is applied. */
export async function keepServedContext(db: Db, jobId: string, ctx: unknown): Promise<boolean> {
  try {
    await db.query("UPDATE atlas.runtime_jobs SET served_context = $2::jsonb WHERE id = $1", [jobId, JSON.stringify(ctx)]);
    return true;
  } catch {
    return false;
  }
}

async function servedContext(db: Db, jobId: string): Promise<unknown | null> {
  try {
    const [r] = await db.query<{ c: unknown }>("SELECT served_context AS c FROM atlas.runtime_jobs WHERE id = $1", [jobId]);
    if (r?.c == null) return null;
    return typeof r.c === "string" ? JSON.parse(r.c) : r.c;
  } catch {
    return null;
  }
}

const statusOf = (summary: string) => /Operational readiness: (Blocked|Ready with gaps|Ready)\./.exec(summary)?.[1] ?? null;

/** Pure: compare the worker's findings and status with the site's own run of the same rules. */
export function compareReview(ctx: unknown, reported: { summary: string; findings: string[] }): Recheck {
  const mine = review(ctx, {}, { workerId: "site", executionId: "recheck", missionCode: "recheck" });
  // The site keeps at most 20 findings of 500 characters from a report (api.ts report), so compare the same way.
  const got = reported.findings.filter((f) => !HOST_ONLY.test(f));
  let want = mine.findings.map((f) => f.slice(0, 500)).filter((f) => !HOST_ONLY.test(f));
  // A full list was cut at 20 by the worker, maybe after a host-only line: compare the same length.
  if (reported.findings.length >= 20) want = want.slice(0, got.length);
  const wantStatus = statusOf(mine.summary);
  const gotStatus = statusOf(reported.summary);
  const missing = want.filter((f) => !got.includes(f));
  const extra = got.filter((f) => !want.includes(f));
  if (wantStatus === gotStatus && !missing.length && !extra.length)
    return { matched: true, detail: `status ${wantStatus} and all ${want.length} record-based findings match (host measurements are the worker's own).` };
  const parts = [
    wantStatus !== gotStatus ? `status ${gotStatus ?? "missing"}, expected ${wantStatus}` : "",
    missing.length ? `${missing.length} finding(s) missing, e.g. "${missing[0].slice(0, 120)}"` : "",
    extra.length ? `${extra.length} finding(s) not in the records, e.g. "${extra[0].slice(0, 120)}"` : "",
  ].filter(Boolean);
  return { matched: false, detail: `${parts.join("; ")}.` };
}

/** The recheck for one job's completed report, or undefined when this work isn't rechecked. */
export async function recheckReport(db: Db, job: { id: string; work: string }, reported: { summary: string; findings: string[] }): Promise<Recheck | undefined> {
  if (job.work !== RECHECKED_WORK) return undefined;
  const ctx = await servedContext(db, job.id);
  if (!ctx) return { matched: false, detail: "Atlas didn't keep the records it served for this job, so it couldn't rerun the rules." };
  return compareReview(ctx, reported);
}
