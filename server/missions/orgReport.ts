/**
 * Files the organization mission report (src/missions/orgReport.ts) in the Intelligence Library: one output per
 * mission (key mission:<code>:org-report), a new version each time the mission settles or Khaneil accepts it.
 * Read-only on the mission tables; the Library write goes through the same ingest as every other report.
 */
import type { Db } from "../data/db";
import { ingestOutputs, type OutputsEnv } from "../outputs";
import { buildOrgReport, type OrgInputs } from "../../src/missions/orgReport";
import { MISSION_COORDINATOR } from "../../src/missions/types";
import { missionReceiptOf } from "./engine";

const MAX_EVENTS = 600;

const iso = (v: unknown): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : String(v));
const arr = <T>(v: unknown): T[] => {
  if (Array.isArray(v)) return v as T[];
  if (typeof v === "string") {
    try {
      const p = JSON.parse(v);
      return Array.isArray(p) ? (p as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
};

/** Every record the report reads, or null when there is no such mission. */
export async function loadOrgInputs(db: Db, missionId: string): Promise<OrgInputs | null> {
  const [m] = await db.query<Record<string, unknown>>(
    "SELECT code, title, objective, state, mode, budget_usd, spent_usd, created_at, completed_at, state_reason FROM atlas.missions WHERE id = $1",
    [missionId],
  );
  if (!m) return null;
  const tasks = await db.query<Record<string, unknown>>(
    "SELECT id, plan_key, title, kind, department, work, agent_id, state, attempts, revisions, cost_usd, started_at, finished_at, external_execution_id, error, reviews FROM atlas.mission_tasks WHERE mission_id = $1",
    [missionId],
  );
  const events = await db.query<Record<string, unknown>>(
    `SELECT created_at, kind, actor, detail, task_id FROM atlas.mission_events WHERE mission_id = $1 ORDER BY created_at, id LIMIT ${MAX_EVENTS}`,
    [missionId],
  );
  const deliverables = await db.query<Record<string, unknown>>(
    `SELECT DISTINCT ON (deliverable_key) deliverable_key, title, version, task_id, summary, verified, verification, evidence
       FROM atlas.mission_deliverables WHERE mission_id = $1 AND (dry_run = false OR $2) ORDER BY deliverable_key, version DESC`,
    [missionId, m.mode !== "live"],
  );
  const reviews = await db
    .query<Record<string, unknown>>(
      "SELECT d.deliverable_key, r.reviewer, r.verdict, r.checks, r.created_at FROM atlas.deliverable_reviews r JOIN atlas.mission_deliverables d ON d.id = r.deliverable_id WHERE r.mission_id = $1 AND NOT r.test ORDER BY r.created_at",
      [missionId],
    )
    // Reviews come from 0022; a database without it still gets the rest of the report.
    .catch(() => []);
  // The outcome comes from the Mission Receipt (src/missions/receipt.ts), the one place Atlas decides it.
  const receipt = await missionReceiptOf(db, missionId)
    .then((r) => ({ outcomeLabel: r.outcomeLabel, reasons: r.reasons }))
    .catch(() => undefined);
  const verification = (v: unknown): { reason?: string } => (v && typeof v === "object" ? (v as { reason?: string }) : typeof v === "string" ? JSON.parse(v || "{}") : {});
  return {
    mission: {
      code: String(m.code),
      title: String(m.title),
      objective: String(m.objective ?? ""),
      state: String(m.state),
      mode: String(m.mode),
      budget_usd: Number(m.budget_usd) || 0,
      spent_usd: Number(m.spent_usd) || 0,
      created_at: iso(m.created_at) ?? "",
      completed_at: iso(m.completed_at),
      state_reason: m.state_reason == null ? null : String(m.state_reason),
    },
    tasks: tasks.map((t) => ({
      id: String(t.id),
      plan_key: String(t.plan_key),
      title: String(t.title),
      kind: String(t.kind),
      department: String(t.department),
      work: String(t.work),
      agent_id: String(t.agent_id),
      state: String(t.state),
      attempts: Number(t.attempts) || 0,
      revisions: Number(t.revisions) || 0,
      cost_usd: Number(t.cost_usd) || 0,
      started_at: iso(t.started_at),
      finished_at: iso(t.finished_at),
      external_execution_id: t.external_execution_id == null ? null : String(t.external_execution_id),
      error: t.error == null ? null : String(t.error),
      reviews: t.reviews == null ? null : String(t.reviews),
    })),
    events: events.map((e) => ({
      created_at: iso(e.created_at) ?? "",
      kind: String(e.kind),
      actor: String(e.actor ?? ""),
      detail: typeof e.detail === "string" ? e.detail : JSON.stringify(e.detail ?? ""),
      task_id: e.task_id == null ? null : String(e.task_id),
    })),
    deliverables: deliverables.map((d) => ({
      deliverable_key: String(d.deliverable_key),
      title: String(d.title),
      version: Number(d.version) || 1,
      task_id: d.task_id == null ? null : String(d.task_id),
      summary: String(d.summary ?? ""),
      verified: d.verified === true,
      reason: verification(d.verification).reason ?? null,
      evidence: arr<{ kind: string; ref: string; title?: string }>(d.evidence),
    })),
    reviews: reviews.map((r) => ({
      deliverable_key: String(r.deliverable_key),
      reviewer: String(r.reviewer),
      verdict: String(r.verdict),
      checks: arr<{ id: string; status: string; detail: string }>(r.checks),
      created_at: iso(r.created_at) ?? "",
    })),
    ...(receipt ? { receipt } : {}),
  };
}

/** Builds the report and files it in the Library. Returns the output id, or null when nothing was filed. */
export async function fileOrgReport(env: OutputsEnv, db: Db, missionId: string, now = Date.now()): Promise<string | null> {
  if (!env.LIVE) return null;
  const inputs = await loadOrgInputs(db, missionId);
  if (!inputs) return null;
  const at = new Date(now).toISOString();
  const markdown = buildOrgReport(inputs, at);
  const code = inputs.mission.code;
  const [r] = await ingestOutputs(env, {
    source: { agent: MISSION_COORDINATOR, execution: `org-report-${code}-${now}`, workflow: "atlas-missions", task: "org-report", via: "mission_engine", producedAt: at },
    artifacts: [
      {
        id: `${code}-org-report`.replace(/[^\w.:-]/g, "-"),
        title: `${code}: Organization mission report`,
        mime: "text/markdown",
        kind: "report",
        text: markdown,
        summary: `${inputs.mission.title}: every agent, step, handoff, check, decision and event (${inputs.mission.state}).`.slice(0, 300),
        outputKey: `mission:${code}:org-report`,
      },
    ],
  });
  return r?.outputId ?? null;
}
