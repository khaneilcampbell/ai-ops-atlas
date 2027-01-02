// The accountability engine (Phase 2, docs/accountability/README.md). The only code that writes the
// 0022 tables. Every write is idempotent (a key per event), every verdict is checked here AND by the
// database trigger (no self-review, only assigned reviewers), and nothing here changes a grant,
// autonomy level, budget or mission plan.
//
// What it never does: mark work verified because a workflow succeeded, count a workflow run as an
// outcome, count revenue that isn't in the reconciled payments ledger, or link a mission to a goal
// without Khaneil.

import type { Db } from "../data/db";
import { mayReview, type Verdict as ReviewVerdict } from "../../src/accountability/lifecycle";
import { KIND_LENSES, assignReviewers, type Lens, type ReviewerContext } from "../../src/accountability/routing";
import { verify, type Check, type SubmittedDeliverable } from "../../src/accountability/verification";
import { checkMeasurement, type Measurement } from "../../src/accountability/attribution";
import { workClassOf } from "../../src/accountability/standard";
import { STAFF } from "../../src/organization/staff";
import { AGENT_GRANTS } from "../../src/intelligence/capabilities";
import { reportsTo } from "../../src/catalog/essentialRoles";

export const OWNER = "owner";
/** The deterministic gate's reviewer id: it can send work back, never pass it. */
export const RULES = "atlas-rules";

export class AccountabilityError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

/** The organization as recorded in the repository. `available` can be narrowed by the caller (paused agents). */
export function defaultReviewerContext(available?: ReadonlySet<string>): ReviewerContext {
  return { available: available ?? new Set(Object.keys(STAFF)), grants: AGENT_GRANTS, managerOf: reportsTo };
}

/** Deliverable keys whose kind is clear from the PASSION-001 template; everything else is a report. */
const KIND_OF_KEY: Record<string, string> = {
  "startup-cost-comparison": "financial_analysis",
  "unit-economics": "financial_analysis",
  "break-even-analysis": "financial_analysis",
  "revenue-scenarios": "financial_analysis",
  "financial-exposure": "financial_analysis",
  "market-research-pdf": "research_findings",
  "competitor-analysis-xlsx": "research_findings",
  "product-requirements": "product_specification",
  "platform-fulfillment-strategy": "operational_recommendation",
};
export const kindOf = (key: string, stored: string | null): string => stored ?? KIND_OF_KEY[key] ?? "report";

interface DeliverableRow {
  id: string;
  mission_id: string;
  task_id: string | null;
  deliverable_key: string;
  version: number;
  title: string;
  format: string;
  summary: string | null;
  evidence: Array<{ kind: string; ref: string }>;
  verification: SubmittedDeliverable["verification"];
  dry_run: boolean;
  created_by: string;
  kind: string | null;
  content_sha256: string | null;
  correlation_id: string;
  goal_id: string | null;
  promised: string[] | null;
  acceptance: string[] | null;
  work: string | null;
  work_class: string | null;
  /** The mission reads only Atlas's own records (see recordsOnly in loadDeliverable). */
  records_only?: boolean | null;
}

async function loadDeliverable(db: Db, id: string): Promise<DeliverableRow> {
  const [d] = await db.query<DeliverableRow>(
    `SELECT d.id, d.mission_id, d.task_id, d.deliverable_key, d.version, d.title, d.format, d.summary, d.evidence, d.verification,
            d.dry_run, d.created_by, d.kind, d.content_sha256, m.correlation_id, m.goal_id,
            t.deliverables AS promised, t.acceptance, t.work, t.work_class,
            -- Records-only work (Khaneil, 2027-01-02): an operations step, or the executive report of a
            -- mission whose every working step (not its own plan or report) is an operations step.
            (t.work LIKE 'operations.%' OR (t.work = 'mission.report' AND EXISTS (
               SELECT 1 FROM atlas.mission_tasks s WHERE s.mission_id = d.mission_id AND s.work LIKE 'operations.%') AND NOT EXISTS (
               SELECT 1 FROM atlas.mission_tasks s WHERE s.mission_id = d.mission_id AND s.work NOT LIKE 'mission.%' AND s.work NOT LIKE 'operations.%'))) AS records_only
       FROM atlas.mission_deliverables d
       JOIN atlas.missions m ON m.id = d.mission_id
       LEFT JOIN atlas.mission_tasks t ON t.id = d.task_id
      WHERE d.id = $1`,
    [id],
  );
  if (!d) throw new AccountabilityError("No such deliverable.", 404);
  return d;
}

/** Other keys of the same task whose latest version has exactly this content. */
async function twinsOf(db: Db, d: DeliverableRow): Promise<string[]> {
  if (!d.task_id) return [];
  const rows = await db.query<{ deliverable_key: string }>(
    `SELECT DISTINCT ON (deliverable_key) deliverable_key, summary FROM atlas.mission_deliverables
      WHERE task_id = $1 AND deliverable_key <> $2 ORDER BY deliverable_key, version DESC`,
    [d.task_id, d.deliverable_key],
  );
  return (rows as Array<{ deliverable_key: string; summary?: string | null }>).filter((r) => (r.summary ?? null) === d.summary).map((r) => r.deliverable_key);
}

/**
 * How many of a records-only deliverable's cited Atlas records resolve, with provenance (Khaneil,
 * 2027-01-02, "Records count as a source"). A label or an unknown id never counts:
 *   run  oracle:<worker>:<execution>  a cloud job for this same task, held or reported by that worker
 *                                     (execution ids are written when the job finishes, so a held job counts)
 *   task mission:<id>                 this deliverable's own mission, and only once one of its operations
 *                                     steps has a reported cloud job behind it
 * Library files (out_...) live outside this database and aren't counted. Without migration 0023 nothing resolves.
 */
export async function resolvedRecords(db: Db, d: Pick<DeliverableRow, "mission_id" | "task_id" | "evidence" | "records_only">): Promise<number> {
  if (!d.records_only || !d.task_id) return 0;
  const [ready] = await db.query<{ ok: boolean }>("SELECT to_regclass('atlas.runtime_jobs') IS NOT NULL AS ok");
  if (!ready?.ok) return 0;
  const [r] = await db.query<{ n: unknown }>(
    `SELECT count(*) AS n FROM jsonb_array_elements($3::jsonb) e
      WHERE (e->>'kind' = 'run' AND e->>'ref' ~ '^oracle:[a-z0-9][a-z0-9-]{0,79}:.+$' AND EXISTS (
               SELECT 1 FROM atlas.runtime_jobs j
                WHERE j.task_id = $2::uuid AND j.worker_id = split_part(e->>'ref', ':', 2)
                  AND (j.execution_id = substr(e->>'ref', char_length(split_part(e->>'ref', ':', 2)) + 9)
                       OR (j.execution_id IS NULL AND j.state = 'claimed'))))
         OR (e->>'kind' = 'task' AND e->>'ref' = 'mission:' || $1::text AND EXISTS (
               SELECT 1 FROM atlas.runtime_jobs j JOIN atlas.mission_tasks s ON s.id = j.task_id
                WHERE s.mission_id = $1::uuid AND s.work LIKE 'operations.%' AND j.state = 'reported'))`,
    [d.mission_id, d.task_id, JSON.stringify(Array.isArray(d.evidence) ? d.evidence : [])],
  );
  return Number(r?.n ?? 0);
}

/** The deterministic gate for a deliverable by id, read-only (what checkOnArrival and reviews apply). */
export async function gateFor(db: Db, deliverableId: string) {
  return gateOf(db, await loadDeliverable(db, deliverableId));
}

/** The deterministic gate for a loaded deliverable: its twins and resolved records read first. */
async function gateOf(db: Db, d: DeliverableRow) {
  return checksOf(d, await twinsOf(db, d), await resolvedRecords(db, d));
}

export function checksOf(d: DeliverableRow, identicalTo: string[] = [], recordsResolved = 0) {
  const workClass = (d.work_class as "strategic" | "maintenance" | null) ?? workClassOf(d.work ?? "");
  return verify(
    {
      key: d.deliverable_key,
      version: d.version,
      kind: kindOf(d.deliverable_key, d.kind),
      title: d.title,
      summary: d.summary ?? "",
      evidence: Array.isArray(d.evidence) ? d.evidence : [],
      createdBy: d.created_by,
      dryRun: d.dry_run,
      verification: d.verification,
      contentSha256: d.content_sha256,
    },
    { promised: d.promised ?? [], acceptance: d.acceptance ?? [], goalId: d.goal_id, workClass, identicalTo, recordsOnly: d.records_only === true, recordsResolved },
  );
}

/** What to do about each deterministic failure, in words the author can act on. */
const REMEDY: Record<string, string> = {
  "content-present": "Store the full deliverable, not a pointer or a one-liner.",
  "evidence-listed": "List the runs, records and sources the work rests on.",
  sources: "Cite at least one https source for every external figure (work that reads only Atlas's records cites the runs or records it read).",
  calculations: "Let Atlas compute the figures from stated inputs (price, fee rates, costs, volumes) so they can be rechecked.",
  "labelled-figures": "Label every figure [S1], [assumption], [estimate] or [verified].",
  "confidence-stated": "State confidence and limits.",
  recommendation: "End with a recommendation or the next step.",
  promised: "Submit only deliverables the task promised.",
  distinct: "Give each promised deliverable its own content; don't file one text under several names.",
  live: "Dry runs are never reviewed; run it live.",
  "no-secrets": "Remove the credential and tell Khaneil it was exposed.",
  "no-unauthorized-action": "Remove the claim, or escalate if the action really happened.",
};

/** A Task Center task for the author with the exact fixes. Same deliverable and lens: one open task. */
async function openRemediation(t: Db, d: DeliverableRow, reviewer: string, lens: string, verdict: string, findings: ReadonlyArray<{ finding: string; remediation?: string }>): Promise<string | null> {
  const fixes = findings.map((f, i) => `${i + 1}. ${f.finding}${f.remediation ? ` Fix: ${f.remediation}` : ""}`).join("\n");
  const [task] = await t.query<{ id: string }>(
    `INSERT INTO atlas.tasks (title, description, area, status, priority, source, origin, created_by, updated_by, dedupe_key, goal_id)
     VALUES ($1, $2, 'business', 'queued', 'high', 'system', 'system', 'accountability-engine', 'accountability-engine', $3, $4)
     ON CONFLICT DO NOTHING RETURNING id`,
    [`Remediate ${d.deliverable_key} v${d.version} (${d.created_by})`.slice(0, 200), `Returned by ${reviewer} (${lens}, ${verdict}). Submit version ${d.version + 1} that fixes:\n${fixes}`.slice(0, 4000),
      `remediate:${d.id.slice(0, 8)}:${lens}`, d.goal_id],
  );
  return task?.id ?? null;
}

async function emit(db: Db, kind: string, key: string, correlation: string, refs: { mission?: string; task?: string | null; deliverable?: string }, payload: Record<string, unknown> = {}) {
  await db.query(
    `INSERT INTO atlas.accountability_events (kind, mission_id, task_id, deliverable_id, payload, event_key, correlation_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (event_key) DO NOTHING`,
    [kind, refs.mission ?? null, refs.task ?? null, refs.deliverable ?? null, JSON.stringify(payload), key, correlation],
  );
}

/**
 * A submitted deliverable enters review: the deterministic checks run, and one reviewer per lens is
 * assigned. Calling it again for the same version changes nothing (idempotent).
 */
export async function requestReview(db: Db, deliverableId: string, ctx: ReviewerContext = defaultReviewerContext(), opts: { test?: boolean; upstreamAuthors?: string[] } = {}) {
  return db.tx(async (t) => {
    const d = await loadDeliverable(t, deliverableId);
    if (d.dry_run) throw new AccountabilityError("A dry run is a simulation: it is never reviewed into verified work.");
    const verdict = await gateOf(t, d);
    if (!verdict.readyForReview) {
      // The gate failed: back to the author with the exact failures, before any reviewer's time is spent.
      const findings = verdict.failures.map((f) => ({ finding: `${f.dimension}: ${f.detail}`, severity: "high" as const, remediation: REMEDY[f.id] ?? "Fix and submit a new version." }));
      const remediationTaskId = await openRemediation(t, d, RULES, "gate", "verification_failed", findings);
      await t.query(
        `INSERT INTO atlas.deliverable_reviews (deliverable_id, mission_id, lens, reviewer, verdict, checks, checks_passed, findings, method, basis, remediation_task_id, idempotency_key, correlation_id, test)
         VALUES ($1, $2, $3, $4, 'verification_failed', $5, false, $6, 'rules', 'deterministic gate', $7, $8, $9, $10) ON CONFLICT DO NOTHING`,
        [d.id, d.mission_id, (KIND_LENSES[kindOf(d.deliverable_key, d.kind)] ?? ["commercial"])[0], RULES, JSON.stringify(verdict.checks), JSON.stringify(findings), remediationTaskId, `gate:${d.id}`, d.correlation_id, opts.test ?? false],
      );
      await emit(t, "deliverable_submitted", `submitted:${d.id}`, d.correlation_id, { mission: d.mission_id, task: d.task_id, deliverable: d.id }, { key: d.deliverable_key, version: d.version });
      await emit(t, "revision_required", `gate:${d.id}`, d.correlation_id, { mission: d.mission_id, task: d.task_id, deliverable: d.id }, { by: RULES });
      return { deliverable: d.deliverable_key, version: d.version, assignments: [], checks: verdict, returned: true as const, remediationTaskId };
    }
    const lenses = (KIND_LENSES[kindOf(d.deliverable_key, d.kind)] ?? ["commercial"]) as readonly Lens[];
    const assignments = assignReviewers(d.created_by, lenses, ctx, opts.upstreamAuthors ?? []);
    for (const a of assignments) {
      await t.query(
        `INSERT INTO atlas.deliverable_reviews (deliverable_id, mission_id, lens, reviewer, verdict, checks, checks_passed, method, basis, limitations, idempotency_key, correlation_id, test)
         VALUES ($1, $2, $3, $4, 'assigned', $5, $6, 'rules', $7, $8, $9, $10, $11)
         ON CONFLICT DO NOTHING`,
        [d.id, d.mission_id, a.lens, a.reviewer, JSON.stringify(verdict.checks), verdict.readyForReview, a.basis,
          a.canRunLive ? null : "This reviewer has no live review grants: a person runs the review or Khaneil decides.",
          `assign:${d.id}:${a.lens}:${a.reviewer}`, d.correlation_id, opts.test ?? false],
      );
    }
    await emit(t, "deliverable_submitted", `submitted:${d.id}`, d.correlation_id, { mission: d.mission_id, task: d.task_id, deliverable: d.id }, { key: d.deliverable_key, version: d.version });
    await emit(t, "review_requested", `review:${d.id}`, d.correlation_id, { mission: d.mission_id, task: d.task_id, deliverable: d.id }, { reviewers: assignments.map((a) => `${a.lens}:${a.reviewer}`) });
    return { deliverable: d.deliverable_key, version: d.version, assignments, checks: verdict, returned: false as const, remediationTaskId: null };
  });
}

/**
 * The free rules check, run on every live deliverable as it is filed (Khaneil's pick, 2026-12-31: "Free
 * check and labels only"). Only the deterministic gate runs: no reviewer is assigned, no Task Center item
 * is opened, nothing is spent, and acceptance is not blocked. A failure is recorded as the atlas-rules
 * verdict, so the mission's receipt and outcome card show it; a pass records nothing (the gate can never
 * pass work). Same key as requestReview's gate verdict, so a later review by hand never repeats it.
 */
export async function checkOnArrival(db: Db, deliverableId: string, opts: { test?: boolean } = {}) {
  const d = await loadDeliverable(db, deliverableId);
  if (d.dry_run) return { checked: false as const, passed: false, failures: [] as string[] };
  const verdict = await gateOf(db, d);
  if (verdict.readyForReview) return { checked: true as const, passed: true, failures: [] as string[] };
  const findings = verdict.failures.map((f) => ({ finding: `${f.dimension}: ${f.detail}`, severity: "high" as const, remediation: REMEDY[f.id] ?? "Fix and submit a new version." }));
  await db.query(
    `INSERT INTO atlas.deliverable_reviews (deliverable_id, mission_id, lens, reviewer, verdict, checks, checks_passed, findings, method, basis, idempotency_key, correlation_id, test)
     VALUES ($1, $2, $3, $4, 'verification_failed', $5, false, $6, 'rules', 'deterministic gate on arrival', $7, $8, $9) ON CONFLICT DO NOTHING`,
    [d.id, d.mission_id, (KIND_LENSES[kindOf(d.deliverable_key, d.kind)] ?? ["commercial"])[0], RULES, JSON.stringify(verdict.checks), JSON.stringify(findings), `gate:${d.id}`, d.correlation_id, opts.test ?? false],
  );
  await emit(db, "deliverable_submitted", `submitted:${d.id}`, d.correlation_id, { mission: d.mission_id, task: d.task_id, deliverable: d.id }, { key: d.deliverable_key, version: d.version });
  return { checked: true as const, passed: false, failures: verdict.failures.map((f) => `${f.dimension}: ${f.detail}`) };
}

export interface VerdictInput {
  deliverableId: string;
  lens: Lens;
  reviewer: string;
  verdict: Exclude<ReviewVerdict, "assigned">;
  findings: Array<{ finding: string; severity: "low" | "medium" | "high"; remediation?: string }>;
  evidence: Array<{ kind: string; ref: string }>;
  method: "agent" | "owner";
  limitations?: string;
  idempotencyKey: string;
  test?: boolean;
}

/**
 * Records a reviewer's verdict. A pass needs the deterministic gate to hold NOW (it is re-run, not
 * trusted from the assignment), evidence the reviewer checked, and the reviewer to be independent.
 * A send-back opens a remediation task for the author in the Task Center.
 */
export async function recordVerdict(db: Db, v: VerdictInput) {
  if (v.idempotencyKey.length < 8 || v.idempotencyKey.length > 200) throw new AccountabilityError("An idempotency key is 8 to 200 characters.");
  return db.tx(async (t) => {
    const prior = await t.query<{ id: string }>(`SELECT id FROM atlas.deliverable_reviews WHERE idempotency_key = $1`, [v.idempotencyKey]);
    if (prior.length) return { duplicate: true as const, id: prior[0].id };
    const d = await loadDeliverable(t, v.deliverableId);
    const assigned = (await t.query<{ reviewer: string }>(`SELECT reviewer FROM atlas.deliverable_reviews WHERE deliverable_id = $1 AND lens = $2 AND verdict = 'assigned'`, [d.id, v.lens])).map((r) => r.reviewer);
    const ok = mayReview(v.reviewer, d.created_by, v.verdict, v.evidence.length, assigned);
    if (!ok.ok) throw new AccountabilityError(ok.reason, 403);
    if (v.method === "owner" && v.reviewer !== OWNER) throw new AccountabilityError("Only Khaneil records an owner review.", 403);
    const gate = await gateOf(t, d);
    if (v.verdict === "passed" && !gate.readyForReview)
      throw new AccountabilityError(`Can't pass: ${gate.failures.map((f: Check) => `${f.dimension} ${f.id}`).join(", ")} failed.`, 409);
    if (v.verdict !== "passed" && v.verdict !== "escalated" && !v.findings.length) throw new AccountabilityError("A send-back needs specific findings.");
    const remediationTaskId =
      v.verdict === "changes_required" || v.verdict === "verification_failed" || v.verdict === "rejected" ? await openRemediation(t, d, v.reviewer, v.lens, v.verdict, v.findings) : null;
    const [row] = await t.query<{ id: string }>(
      `INSERT INTO atlas.deliverable_reviews (deliverable_id, mission_id, lens, reviewer, verdict, checks, checks_passed, findings, evidence, method, limitations, remediation_task_id, idempotency_key, correlation_id, test)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING id`,
      [d.id, d.mission_id, v.lens, v.reviewer, v.verdict, JSON.stringify(gate.checks), gate.readyForReview, JSON.stringify(v.findings), JSON.stringify(v.evidence), v.method,
        v.limitations ?? (v.method === "agent" ? "Model-assisted review: judgment of a model, bounded by the deterministic checks." : null), remediationTaskId, v.idempotencyKey, d.correlation_id, v.test ?? false],
    );
    await emit(t, v.verdict === "passed" ? "verification_completed" : "revision_required", `verdict:${row.id}`, d.correlation_id, { mission: d.mission_id, task: d.task_id, deliverable: d.id }, { lens: v.lens, verdict: v.verdict });
    return { duplicate: false as const, id: row.id, remediationTaskId };
  });
}

/** The stage-relevant facts of each version of a mission's deliverables, for lifecycle.ts. */
export async function reviewsOf(db: Db, missionId: string) {
  return db.query<{ deliverable_key: string; version: number; created_by: string; dry_run: boolean; reviewer: string; lens: string; verdict: ReviewVerdict; checks_passed: boolean; method: string; test: boolean }>(
    `SELECT d.deliverable_key, d.version, d.created_by, d.dry_run, r.reviewer, r.lens, r.verdict, r.checks_passed, r.method, r.test
       FROM atlas.deliverable_reviews r JOIN atlas.mission_deliverables d ON d.id = r.deliverable_id
      WHERE r.mission_id = $1 ORDER BY r.created_at`,
    [missionId],
  );
}

// ── Goal links ───────────────────────────────────────────────────────────────

export async function proposeGoalLink(db: Db, missionId: string, goalId: string, proposedBy: string, rationale: string, evidence: Array<{ kind: string; ref: string }>) {
  const [m] = await db.query<{ goal_id: string | null }>(`SELECT goal_id FROM atlas.missions WHERE id = $1`, [missionId]);
  if (!m) throw new AccountabilityError("No such mission.", 404);
  if (m.goal_id) throw new AccountabilityError("This mission already has a goal.", 409);
  const rows = await db.query<{ id: string }>(
    `INSERT INTO atlas.goal_alignment_proposals (mission_id, goal_id, proposed_by, rationale, evidence) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT DO NOTHING RETURNING id`,
    [missionId, goalId, proposedBy, rationale, JSON.stringify(evidence)],
  );
  return rows[0] ?? (await db.query<{ id: string }>(`SELECT id FROM atlas.goal_alignment_proposals WHERE mission_id = $1 AND goal_id = $2 AND status = 'proposed'`, [missionId, goalId]))[0];
}

/** Only Khaneil decides; accepting sets missions.goal_id in the same transaction. */
export async function decideGoalLink(db: Db, proposalId: string, actor: string, accept: boolean, reason: string) {
  if (actor !== OWNER) throw new AccountabilityError("Only Khaneil links a mission to a goal.", 403);
  return db.tx(async (t) => {
    const [p] = await t.query<{ mission_id: string; goal_id: string; status: string }>(`SELECT mission_id, goal_id, status FROM atlas.goal_alignment_proposals WHERE id = $1 FOR UPDATE`, [proposalId]);
    if (!p) throw new AccountabilityError("No such proposal.", 404);
    if (p.status !== "proposed") return { status: p.status, changed: false };
    await t.query(`UPDATE atlas.goal_alignment_proposals SET status = $2, decided_by = 'owner', decided_at = now(), reason = $3 WHERE id = $1`, [proposalId, accept ? "accepted" : "rejected", reason.slice(0, 500)]);
    if (accept) await t.query(`UPDATE atlas.missions SET goal_id = $2, updated_at = now() WHERE id = $1 AND goal_id IS NULL`, [p.mission_id, p.goal_id]);
    return { status: accept ? "accepted" : "rejected", changed: true };
  });
}

// ── Outcomes ─────────────────────────────────────────────────────────────────

export async function recordMeasurement(db: Db, m: Measurement & { sourceId?: string; goalId?: string | null; missionId?: string | null; decisionId?: string | null; attribution?: Record<string, number>; deliverableIds?: string[]; measuredBy: string; idempotencyKey: string; test?: boolean }) {
  const problems = checkMeasurement(m);
  const share = Object.values(m.attribution ?? {}).reduce((a, b) => a + b, 0);
  if (m.attribution && Object.keys(m.attribution).length && Math.abs(share - 1) > 1e-6) problems.push("attribution shares must sum to 1");
  if (problems.length) throw new AccountabilityError(problems.join("; "));
  const rows = await db.query<{ id: string }>(
    `INSERT INTO atlas.outcome_measurements (category, metric, value, value_status, source, source_id, period_start, period_end, method, confidence, goal_id, mission_id, decision_id, attribution, deliverable_ids, measured_by, idempotency_key, test)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`,
    [m.category, m.metric, m.value, m.status, m.source, m.sourceId ?? null, m.periodStart, m.periodEnd, m.method, m.confidence, m.goalId ?? null, m.missionId ?? null, m.decisionId ?? null,
      JSON.stringify(m.attribution ?? {}), JSON.stringify(m.deliverableIds ?? []), m.measuredBy, m.idempotencyKey, m.test ?? false],
  );
  return { id: rows[0]?.id ?? null, duplicate: rows.length === 0 };
}

// ── Actionable views ─────────────────────────────────────────────────────────

/** The queues Khaneil and the managers act on. Every list reads the same rows the reports read. */
export async function accountabilityQueues(db: Db, includeTest = false) {
  const t = includeTest ? "" : "AND NOT r.test";
  const [awaitingReview, sentBack, missionsWithoutGoal, completedUnverified, decisionsAwaiting, pendingLinks, deadLetters] = await Promise.all([
    db.query(`SELECT d.deliverable_key, d.version, d.created_by, r.reviewer, r.lens, r.created_at FROM atlas.deliverable_reviews r JOIN atlas.mission_deliverables d ON d.id = r.deliverable_id
               WHERE r.verdict = 'assigned' ${t} AND NOT EXISTS (SELECT 1 FROM atlas.deliverable_reviews x WHERE x.deliverable_id = r.deliverable_id AND x.reviewer = r.reviewer AND x.lens = r.lens AND x.verdict <> 'assigned')
                 AND NOT EXISTS (SELECT 1 FROM atlas.mission_deliverables n WHERE n.mission_id = d.mission_id AND n.deliverable_key = d.deliverable_key AND n.version > d.version)
               ORDER BY r.created_at`),
    db.query(`SELECT d.deliverable_key, d.version, d.created_by, r.reviewer, r.verdict, r.findings, r.remediation_task_id FROM atlas.deliverable_reviews r JOIN atlas.mission_deliverables d ON d.id = r.deliverable_id
               WHERE r.verdict IN ('changes_required', 'rejected', 'verification_failed') ${t}
                 AND NOT EXISTS (SELECT 1 FROM atlas.mission_deliverables n WHERE n.mission_id = d.mission_id AND n.deliverable_key = d.deliverable_key AND n.version > d.version)`),
    db.query(`SELECT code, state FROM atlas.missions WHERE goal_id IS NULL AND mode = 'live' AND state NOT IN ('CANCELLED')`),
    db.query(`SELECT m.code, t.plan_key, t.agent_id FROM atlas.mission_tasks t JOIN atlas.missions m ON m.id = t.mission_id
               WHERE m.mode = 'live' AND t.state = 'completed' AND t.kind = 'work'
                 AND NOT EXISTS (SELECT 1 FROM atlas.mission_deliverables d JOIN atlas.deliverable_reviews r ON r.deliverable_id = d.id WHERE d.task_id = t.id AND r.verdict = 'passed' AND NOT r.test)`),
    db.query(`SELECT code, state, proposing_agent FROM atlas.decisions WHERE kind <> 'journal' AND state = 'awaiting_approval'`),
    db.query(`SELECT p.id, m.code, g.code AS goal, p.proposed_by, p.rationale FROM atlas.goal_alignment_proposals p JOIN atlas.missions m ON m.id = p.mission_id JOIN atlas.goals g ON g.id = p.goal_id WHERE p.status = 'proposed'`),
    db.query(`SELECT e.kind, e.event_key FROM atlas.accountability_events e WHERE EXISTS (SELECT 1 FROM atlas.accountability_deliveries x WHERE x.event_id = e.id AND x.status = 'dead_letter')`),
  ]);
  return { awaitingReview, sentBack, missionsWithoutGoal, completedUnverified, decisionsAwaiting, pendingLinks, deadLetters };
}
