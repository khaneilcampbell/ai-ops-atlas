// The Life Strategy Center in the database (Khaneil only; Phase 3, docs/life-strategy/plan.md).
//
//   GET  strategy                          stored LSV/LSD/LS goal rows and their measurements
//   POST strategy/<code>/confirm           {targetDate?, targetValue?, baselineValue?, budgetUsd?}
//                                          store a draft as an active goal (vision and domain rows too)
//   POST strategy/<code>/wording           {title, description?} reword a goal already confirmed
//   POST strategy/<code>/status            {status: active|paused|achieved|dropped|archived}
//   POST strategy/<code>/measurements      {value, measuredAt, source, evidenceUrl?} a verified value
//   POST strategy/decisions                {goalCode?, decision, options[], chosenOption, ...} journal entry
//   POST strategy/decisions/<id>/outcome   {outcome, lessons?} what happened, at the review date
//   POST strategy/objectives               a Mission Control objective saved as a proposed OBJ-### goal
//                                          (Atlas Intelligence 2.0 Phase 1b, src/objectives/persist.ts)
//
// GET strategy also returns the decision queue's database half (pending approvals, decided through
// the existing approvals/<id>/decision route) and the journal (needs migration 0010).
//
// The goal's unit, domain, sensitivity and owner come from the draft (src/strategy/seeds.ts), never
// from the request. Its wording is Khaneil's: what he types, else what's already stored here. The
// drafts in source are public placeholders (2026-12-08) and never overwrite stored wording. Personal figures Khaneil types (income, debt, savings) are stored here and
// nowhere in source. Agent keys and the Mac app's read-only sync key can't reach these routes; the
// rows sit in the life, finance, career and business areas, so agents only ever see the standard
// career and business goals through the existing area scoping, and never a health goal.
// Needs migration 0007.

import { confirmedGoalRow, parseConfirm, parseMeasurement, parseStatus, parseWording, statusProblem, strategySeed, structureRow, type StoredGoalRow, type StoredMeasurementRow, type StoredWording } from "../../src/strategy/stored";
import { parseDecision, parseOutcome, type PendingApprovalRow, type StoredDecisionRow } from "../../src/strategy/decisions";
import { DOMAIN_AREA } from "../../src/strategy/types";
import { seedByCode, type StrategySeed } from "../../src/strategy/seeds";
import { fingerprintInDescription, nextObjectiveCode, OBJECTIVE_CODE, objectiveGoalRow, parseObjectiveSave } from "../../src/objectives/persist";
import type { Db } from "./db";

type Answer = { status: number; body: unknown };
const ok = (body: unknown, status = 200): Answer => ({ status, body });
const no = (status: number, message: string): Answer => ({ status, body: { message } });

const COLUMNS = "id, code, title, description, success_criteria, status, target_date::text AS target_date, target_value::text AS target_value, baseline_value::text AS baseline_value, budget_limit_usd::text AS budget_limit_usd, owner_confirmed_at, archived_at, version, updated_at";
const CODES = "(code LIKE 'LS-%' OR code LIKE 'LSD-%' OR code LIKE 'LSV-%')";
/** Today in Khaneil's time zone (Atlas's default, src/lib/timezone.ts), YYYY-MM-DD. */
const todayIn = (at = new Date(), timeZone = "America/New_York") => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);

export const STRATEGY_NOT_MIGRATED = no(503, "The database needs migration 0007 (Atlas Compass) before objectives can be stored.");

const migrated = async (db: Db) =>
  (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'atlas' AND table_name = 'goal_measurements'"))[0]?.n === 1;

export interface StrategySnapshot {
  goals: StoredGoalRow[];
  measurements: StoredMeasurementRow[];
  /** Pending approvals, newest first (at most 50). */
  approvals?: PendingApprovalRow[];
  /** Strategic decisions (with options), newest first; null before migration 0010. */
  decisions?: StoredDecisionRow[] | null;
  /** Objectives saved from Mission Control (OBJ-###), newest first; kept apart from the Compass goals. */
  objectives?: StoredGoalRow[];
}

const journalReady = async (db: Db) =>
  (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema = 'atlas' AND table_name = 'decisions' AND column_name = 'options'"))[0]?.n === 1;

/** Stored Life Strategy goals and their measurements (newest 500), or null before migration 0007. */
export async function strategySnapshot(db: Db): Promise<StrategySnapshot | null> {
  if (!(await migrated(db))) return null;
  const goals = await db.query<StoredGoalRow>(`SELECT ${COLUMNS} FROM atlas.goals WHERE ${CODES} ORDER BY code`);
  const measurements = await db.query<StoredMeasurementRow>(
    `SELECT g.code AS goal_code, m.value::text AS value, m.unit, m.measured_at, m.source, m.evidence_url, m.origin, m.owner_verified_at
       FROM atlas.goal_measurements m JOIN atlas.goals g ON g.id = m.goal_id
      WHERE ${CODES.replaceAll("code", "g.code")} ORDER BY m.measured_at DESC LIMIT 500`,
  );
  const approvals = await db.query<PendingApprovalRow>(
    `SELECT a.id, a.kind, a.proposed_action, a.context, a.area, a.requested_by, g.code AS goal_code, a.created_at, a.expires_at
       FROM atlas.approvals a LEFT JOIN atlas.goals g ON g.id = a.goal_id
      WHERE a.status = 'pending' ORDER BY a.created_at DESC LIMIT 50`,
  );
  const decisions = (await journalReady(db))
    ? await db.query<StoredDecisionRow>(
        `SELECT d.id, d.decision, d.rationale, d.area, d.decided_on::text AS decided_on, g.code AS goal_code, d.options, d.chosen_option, d.recommendation,
                d.expected_outcome, d.review_on::text AS review_on, d.outcome, d.lessons, d.outcome_recorded_at
           FROM atlas.decisions d LEFT JOIN atlas.goals g ON g.id = d.goal_id
          WHERE d.options IS NOT NULL ORDER BY d.decided_on DESC, d.created_at DESC LIMIT 100`,
      )
    : null;
  const objectives = await db.query<StoredGoalRow>(`SELECT ${COLUMNS} FROM atlas.goals WHERE code LIKE 'OBJ-%' AND archived_at IS NULL ORDER BY updated_at DESC LIMIT 100`);
  return { goals, measurements, approvals, decisions, objectives };
}

export async function readStrategy(db: Db): Promise<Answer> {
  const s = await strategySnapshot(db);
  return s ? ok(s) : STRATEGY_NOT_MIGRATED;
}

const by = "owner";

async function upsert(db: Db, values: Record<string, string | number | boolean | null>, parentId: string | null): Promise<StoredGoalRow> {
  const v = { ...values, parent_id: parentId };
  const cols = Object.keys(v);
  const args = cols.map((k) => v[k as keyof typeof v]);
  const [existing] = await db.query<{ id: string }>("SELECT id FROM atlas.goals WHERE code = $1 FOR UPDATE", [values.code]);
  if (existing) {
    const sets = cols.map((k, i) => `${k} = $${i + 2}`).join(", ");
    const [row] = await db.query<StoredGoalRow>(
      `UPDATE atlas.goals SET ${sets}, updated_by = $${cols.length + 2}, owner_confirmed_at = coalesce(owner_confirmed_at, now()), archived_at = NULL WHERE id = $1 RETURNING ${COLUMNS}`,
      [existing.id, ...args, by],
    );
    return row;
  }
  const [row] = await db.query<StoredGoalRow>(
    `INSERT INTO atlas.goals (${cols.join(", ")}, origin, created_by, updated_by, owner_confirmed_at)
     VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}, 'owner', $${cols.length + 1}, $${cols.length + 1}, now()) RETURNING ${COLUMNS}`,
    [...args, by],
  );
  return row;
}

/** The vision and domain rows above a goal, stored top-down; returns the goal's parent id. */
async function ensureParents(db: Db, seed: StrategySeed): Promise<string | null> {
  const chain: StrategySeed[] = [];
  for (let p = seed.parent ? seedByCode(seed.parent) : undefined; p; p = p.parent ? seedByCode(p.parent) : undefined) chain.unshift(p);
  let parentId: string | null = null;
  for (const p of chain) {
    const [row] = await db.query<StoredWording & { id: string; owner_confirmed_at: string | null; archived_at: string | null }>("SELECT id, title, description, success_criteria, owner_confirmed_at, archived_at FROM atlas.goals WHERE code = $1", [p.code]);
    parentId = row && row.owner_confirmed_at && !row.archived_at ? row.id : (await upsert(db, structureRow(p, undefined, row), parentId)).id;
  }
  return parentId;
}

export async function confirmGoal(db: Db, code: string, body: unknown, today = todayIn()): Promise<Answer> {
  if (OBJECTIVE_CODE.test(code)) return confirmObjective(db, code);
  const seed = strategySeed(code);
  if (!seed) return no(404, "No such Atlas Compass goal.");
  const input = parseConfirm(body, seed, today);
  if (!input.ok) return no(400, input.error);
  if (!(await migrated(db))) return STRATEGY_NOT_MIGRATED;
  const [existing] = await db.query<StoredWording & { status: string; archived_at: string | null; owner_confirmed_at: string | null }>("SELECT title, description, success_criteria, status, archived_at, owner_confirmed_at FROM atlas.goals WHERE code = $1 FOR UPDATE", [code]);
  // The vision and domain rows are stored as soon as anything under them is, so confirming them again
  // just saves Khaneil's wording.
  const structure = seed.level === "vision" || seed.level === "domain";
  if (!structure && existing && existing.owner_confirmed_at && !existing.archived_at && existing.status !== "proposed") return no(409, `${code} is already confirmed (${existing.status}). Change its status instead.`);
  const parentId = await ensureParents(db, seed);
  const goal = await upsert(db, structure ? structureRow(seed, input.value, existing) : confirmedGoalRow(seed, input.value, existing), parentId);
  // "Needs that one first", for goals already stored. The rest link when they're confirmed.
  for (const dep of seed.dependsOn) {
    const [d] = await db.query<{ id: string }>("SELECT id FROM atlas.goals WHERE code = $1", [dep]);
    if (d) await db.query("INSERT INTO atlas.goal_dependencies (goal_id, depends_on_id, created_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [goal.id, d.id, by]);
  }
  return ok({ result: "confirmed", goal }, existing ? 200 : 201);
}

/** Rewords a goal Khaneil already confirmed (title and description only; targets stay as stored). */
export async function rewordGoal(db: Db, code: string, body: unknown): Promise<Answer> {
  if (!strategySeed(code)) return no(404, "No such Atlas Compass goal.");
  const input = parseWording(body);
  if (!input.ok) return no(400, input.error);
  if (!(await migrated(db))) return STRATEGY_NOT_MIGRATED;
  const [g] = await db.query<{ id: string; archived_at: string | null; owner_confirmed_at: string | null }>("SELECT id, archived_at, owner_confirmed_at FROM atlas.goals WHERE code = $1 FOR UPDATE", [code]);
  if (!g || !g.owner_confirmed_at) return no(409, "Confirm the draft first.");
  if (g.archived_at) return no(409, "This goal is archived.");
  const [goal] = await db.query<StoredGoalRow>(`UPDATE atlas.goals SET title = $2, description = $3, updated_by = 'owner' WHERE id = $1 RETURNING ${COLUMNS}`, [g.id, input.value.title, input.value.description]);
  return ok({ result: "reworded", goal });
}

export async function setGoalStatus(db: Db, code: string, body: unknown): Promise<Answer> {
  if (!strategySeed(code) && !OBJECTIVE_CODE.test(code)) return no(404, "No such Atlas Compass goal.");
  const to = parseStatus(body);
  if (!to.ok) return no(400, to.error);
  if (!(await migrated(db))) return STRATEGY_NOT_MIGRATED;
  const [g] = await db.query<{ id: string; status: string; archived_at: string | null; owner_confirmed_at: string | null }>("SELECT id, status, archived_at, owner_confirmed_at FROM atlas.goals WHERE code = $1 FOR UPDATE", [code]);
  if (!g || !g.owner_confirmed_at) return no(409, "Confirm the draft first.");
  const problem = statusProblem(g.status, to.value, g.archived_at !== null);
  if (problem) return no(409, problem);
  const set = to.value === "archived" ? "archived_at = now()" : "status = $2";
  const [goal] = await db.query<StoredGoalRow>(`UPDATE atlas.goals SET ${set}, updated_by = 'owner' WHERE id = $1 RETURNING ${COLUMNS}`, to.value === "archived" ? [g.id] : [g.id, to.value]);
  return ok({ result: to.value, goal });
}

export async function recordMeasurement(db: Db, code: string, body: unknown, now = new Date()): Promise<Answer> {
  const seed = strategySeed(code);
  if (!seed) return no(404, "No such Atlas Compass goal.");
  if (!seed.metricUnit) return no(409, `${code} isn't measured in numbers.`);
  const m = parseMeasurement(body, now);
  if (!m.ok) return no(400, m.error);
  if (!(await migrated(db))) return STRATEGY_NOT_MIGRATED;
  const [g] = await db.query<{ id: string; owner_confirmed_at: string | null; archived_at: string | null }>("SELECT id, owner_confirmed_at, archived_at FROM atlas.goals WHERE code = $1", [code]);
  if (!g || !g.owner_confirmed_at || g.archived_at) return no(409, "Confirm the draft before recording measurements.");
  // Khaneil types it himself, so it counts as verified the moment it's stored.
  await db.query(
    "INSERT INTO atlas.goal_measurements (goal_id, value, unit, measured_at, source, evidence_url, origin, created_by, owner_verified_at) VALUES ($1, $2, $3, $4, $5, $6, 'owner', $7, now())",
    [g.id, m.value.value, seed.metricUnit, m.value.measuredAt, m.value.source, m.value.evidenceUrl, by],
  );
  return ok({ result: "recorded" }, 201);
}

export const JOURNAL_NOT_MIGRATED = no(503, "The database needs migration 0010 (decision journal) before decisions can be recorded.");

export async function recordDecision(db: Db, body: unknown, today = todayIn()): Promise<Answer> {
  const d = parseDecision(body, today);
  if (!d.ok) return no(400, d.error);
  if (!(await migrated(db)) || !(await journalReady(db))) return JOURNAL_NOT_MIGRATED;
  const seed = d.value.goalCode ? strategySeed(d.value.goalCode) : undefined;
  if (d.value.goalCode && !seed) return no(404, "No such Atlas Compass goal.");
  const [goal] = seed ? await db.query<{ id: string }>("SELECT id FROM atlas.goals WHERE code = $1 AND archived_at IS NULL", [seed.code]) : [];
  // A decision is filed in its goal's area; one with no goal is personal, under life.
  const area = seed?.domain ? DOMAIN_AREA[seed.domain] : "life";
  const options = d.value.options.map((o) => ({ label: o.label, cost_usd: o.costUsd, risk: o.risk, evidence: o.evidence }));
  const [row] = await db.query<{ id: string }>(
    `INSERT INTO atlas.decisions (decision, rationale, area, goal_id, options, chosen_option, recommendation, expected_outcome, review_on, origin, created_by, updated_by, owner_confirmed_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, 'owner', 'owner', 'owner', now()) RETURNING id`,
    [d.value.decision, d.value.rationale, area, goal?.id ?? null, JSON.stringify(options), d.value.chosenOption, d.value.recommendation, d.value.expectedOutcome, d.value.reviewOn],
  );
  return ok({ result: "recorded", id: row.id }, 201);
}

export async function recordOutcome(db: Db, id: string, body: unknown): Promise<Answer> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return no(404, "No such decision.");
  const o = parseOutcome(body);
  if (!o.ok) return no(400, o.error);
  if (!(await journalReady(db))) return JOURNAL_NOT_MIGRATED;
  const [d] = await db.query<{ id: string; outcome: string | null; options: unknown }>("SELECT id, outcome, options FROM atlas.decisions WHERE id = $1 FOR UPDATE", [id]);
  if (!d || d.options === null) return no(404, "No such decision.");
  if (d.outcome) return no(409, "The outcome is already recorded.");
  await db.query("UPDATE atlas.decisions SET outcome = $2, lessons = $3, outcome_recorded_at = now(), updated_by = 'owner' WHERE id = $1", [id, o.value.outcome, o.value.lessons]);
  return ok({ result: "recorded" });
}

/**
 * Save a Mission Control objective as a proposed goal (Phase 1b). The same plan (fingerprint) is
 * saved once: saving it again answers with the stored row. Nothing runs because of it; Khaneil
 * confirms it later like any other goal.
 */
export async function saveObjective(db: Db, body: unknown, today = todayIn()): Promise<Answer> {
  if (!(await migrated(db))) return STRATEGY_NOT_MIGRATED;
  const parsed = parseObjectiveSave(body, today);
  if (!parsed.ok) return no(400, parsed.problem);
  await db.query("LOCK TABLE atlas.goals IN SHARE ROW EXCLUSIVE MODE");
  const rows = await db.query<{ code: string; description: string | null }>("SELECT code, description FROM atlas.goals WHERE code LIKE 'OBJ-%'");
  const same = rows.find((x) => fingerprintInDescription(x.description) === parsed.value.fingerprint);
  if (same) {
    const [row] = await db.query<StoredGoalRow>(`SELECT ${COLUMNS} FROM atlas.goals WHERE code = $1`, [same.code]);
    return ok({ objective: row, alreadySaved: true });
  }
  const code = nextObjectiveCode(rows.map((x) => x.code));
  if (!code) return no(409, "All 999 objective codes are used. Archive old objectives first.");
  const v = objectiveGoalRow(parsed.value, code);
  const cols = Object.keys(v);
  const [row] = await db.query<StoredGoalRow>(
    `INSERT INTO atlas.goals (${cols.join(", ")}, origin, created_by, updated_by)
     VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}, 'owner', $${cols.length + 1}, $${cols.length + 1}) RETURNING ${COLUMNS}`,
    [...cols.map((k) => v[k]), by],
  );
  return ok({ objective: row, alreadySaved: false }, 201);
}

/** Confirm a saved Mission Control objective: proposed becomes active, with Khaneil's confirmation. */
async function confirmObjective(db: Db, code: string): Promise<Answer> {
  if (!(await migrated(db))) return STRATEGY_NOT_MIGRATED;
  const [g] = await db.query<{ id: string; status: string; archived_at: string | null }>("SELECT id, status, archived_at FROM atlas.goals WHERE code = $1 FOR UPDATE", [code]);
  if (!g || g.archived_at) return no(404, "No such saved objective.");
  if (g.status !== "proposed") return no(409, "This objective is already confirmed.");
  const [goal] = await db.query<StoredGoalRow>(`UPDATE atlas.goals SET status = 'active', owner_confirmed_at = now(), updated_by = 'owner' WHERE id = $1 RETURNING ${COLUMNS}`, [g.id]);
  return ok({ result: "confirmed", goal });
}
