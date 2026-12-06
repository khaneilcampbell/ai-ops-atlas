// POST /api/hooks/strategy-report (Life Strategy Phase 5): an n8n schedule asks Atlas to build the
// daily brief, weekly review or monthly report from the database and keep it as a private document.
//
//   body {contract: "ATLAS_LIFE_STRATEGY_REPORT", version: 1, kind: "daily" | "weekly" | "monthly"}
//   key  N8N_BRIDGE_CALLBACK_TOKEN (the existing "Atlas bridge (callback)" credential in n8n)
//
// Read and summarise only: it never changes a goal, sends a message or calls a model. One document
// per kind and period (atlas.documents, report, area life, private), so a retried or repeated
// schedule updates the same document instead of adding another. No agent key reads private life
// documents (server/data/policy.ts). The workflows are drafts in ops/n8n until Khaneil publishes them.

import { buildReport, periodOf, reportText, REPORT_KINDS, type ReportKind, type StrategyReport } from "../../src/strategy/reports";
import { LIFE_STRATEGY_SEEDS } from "../../src/strategy/seeds";
import { measurementsOf, withStoredGoals } from "../../src/strategy/stored";
import { bearerOk } from "../live";
import { withDb, type Db, type DbEnv } from "./db";
import { strategySnapshot } from "./strategy";

export interface StrategyReportEnv extends DbEnv {
  N8N_BRIDGE_CALLBACK_TOKEN?: string;
}

const reply = (status: number, body: unknown) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
export const CONTRACT = "ATLAS_LIFE_STRATEGY_REPORT";

export async function buildStoredReport(db: Db, kind: ReportKind, now: Date): Promise<StrategyReport | null> {
  const snap = await strategySnapshot(db);
  if (!snap) return null;
  const since = periodOf(kind, now).start.toISOString();
  const [w] = await db.query<{ open: number; completed: number; failed: number; unaligned: number }>(
    `SELECT count(*) FILTER (WHERE status IN ('queued', 'running', 'blocked', 'awaiting_approval'))::int AS open,
            count(*) FILTER (WHERE status = 'completed' AND updated_at >= $1)::int AS completed,
            count(*) FILTER (WHERE status = 'failed' AND updated_at >= $1)::int AS failed,
            count(*) FILTER (WHERE status IN ('queued', 'running', 'blocked', 'awaiting_approval') AND goal_id IS NULL)::int AS unaligned
       FROM atlas.tasks`,
    [since],
  );
  return buildReport(kind, {
    seeds: withStoredGoals(LIFE_STRATEGY_SEEDS, snap.goals),
    measurements: measurementsOf(snap.measurements),
    approvals: snap.approvals ?? [],
    decisions: snap.decisions ?? null,
    work: w ?? { open: 0, completed: 0, failed: 0, unaligned: 0 },
    now,
    objectives: snap.objectives ?? [],
    missions: await missionStates(db),
  });
}

/** Keeps the report as one private document per kind and period; a repeat updates it. */
export async function keepReport(db: Db, r: StrategyReport): Promise<{ id: string; result: "created" | "updated" }> {
  const [existing] = await db.query<{ id: string }>("SELECT id FROM atlas.documents WHERE title = $1 AND doc_type = 'report' AND area = 'life' FOR UPDATE", [r.title]);
  if (existing) {
    await db.query("UPDATE atlas.documents SET summary = $2, updated_by = 'system' WHERE id = $1", [existing.id, reportText(r)]);
    return { id: existing.id, result: "updated" };
  }
  const [row] = await db.query<{ id: string }>(
    "INSERT INTO atlas.documents (title, doc_type, summary, doc_date, area, access_category, origin, created_by, updated_by) VALUES ($1, 'report', $2, $3, 'life', 'private', 'system', 'n8n:life-strategy', 'n8n:life-strategy') RETURNING id",
    [r.title, reportText(r), r.period],
  );
  return { id: row.id, result: "created" };
}

export async function forReportHook(req: Request, env: StrategyReportEnv, deps: { db?: Db; now?: Date } = {}): Promise<Response> {
  if (req.method !== "POST") return reply(405, { message: "Use POST." });
  if (!env.N8N_BRIDGE_CALLBACK_TOKEN) return reply(503, { message: "N8N_BRIDGE_CALLBACK_TOKEN isn't set on the site." });
  if (!bearerOk(req, env.N8N_BRIDGE_CALLBACK_TOKEN)) return reply(401, { message: "The key doesn't match the site's N8N_BRIDGE_CALLBACK_TOKEN." });
  const text = await req.text();
  if (text.length > 2_000) return reply(413, { message: "Payload too large." });
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return reply(400, { message: "Body isn't JSON." });
  }
  if (body?.contract !== CONTRACT || body.version !== 1) return reply(400, { message: `Send {"contract":"${CONTRACT}","version":1,"kind":...}.` });
  if (!(REPORT_KINDS as readonly unknown[]).includes(body.kind)) return reply(400, { message: `kind must be one of: ${REPORT_KINDS.join(", ")}.` });
  const kind = body.kind as ReportKind;
  const now = deps.now ?? new Date();
  const run = (db: Db) =>
    db.tx(async (t) => {
      const r = await buildStoredReport(t, kind, now);
      if (!r) return reply(503, { message: "The database needs migration 0007 (Atlas Compass) first." });
      const kept = await keepReport(t, r);
      return reply(200, { ...kept, title: r.title, facts: r.facts.length });
    });
  try {
    return deps.db ? await run(deps.db) : await withDb(env, run);
  } catch {
    return reply(503, { message: "Atlas couldn't build the report. n8n retries; nothing was changed." });
  }
}

/** Organizational missions by state and mode (Atlas Intelligence 2.0 Phase 2), or undefined before 0005. */
async function missionStates(db: Db): Promise<{ state: string; mode: string }[] | undefined> {
  const [t] = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'atlas' AND table_name = 'missions'");
  if (!t?.n) return undefined;
  return db.query<{ state: string; mode: string }>("SELECT state, mode FROM atlas.missions WHERE state <> 'CANCELLED' ORDER BY updated_at DESC LIMIT 500");
}
