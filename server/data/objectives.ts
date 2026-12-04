// Benjaire's strategic objectives in the database (Khaneil only).
//
//   GET  objectives                 the stored BJR-... goal rows: status, target date, budget
//   POST objectives/<code>/activate {targetDate, budgetUsd}: store the objective as an active goal
//
// The row's target, unit, owner and wording come from the objective's definition
// (src/business/objectives.ts), never from the request. Activation is Khaneil's own decision, made on
// the signed-in web page; agent keys and the Mac app's read-only sync key can't reach these routes.
// Needs migration 0007 (atlas.goals code, level, target and budget columns).

import { activationGoalRow, parseActivation } from "../../src/business/objectiveActivation";
import type { ObjectiveGoalRow } from "../../src/data/records";
import { BENJAIRE_OBJECTIVES, objectiveById } from "../../src/business/objectives";
import type { Db } from "./db";

type Answer = { status: number; body: unknown };
const ok = (body: unknown, status = 200): Answer => ({ status, body });
const no = (status: number, message: string): Answer => ({ status, body: { message } });

// activated_on: the day Khaneil activated it, in his time zone; revenue counts from that day.
const COLUMNS = "id, code, status, target_date::text AS target_date, budget_limit_usd::text AS budget_limit_usd, (owner_confirmed_at AT TIME ZONE 'America/New_York')::date::text AS activated_on, owner_confirmed_at, version, updated_at";
export const OBJECTIVES_NOT_MIGRATED = no(503, "The database needs migration 0007 (Life Strategy) before objectives can be stored.");

const migrated = async (db: Db) =>
  (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema = 'atlas' AND table_name = 'goals' AND column_name IN ('code', 'budget_limit_usd')"))[0]?.n === 2;

/** Today in Khaneil's time zone (Atlas's default, src/lib/timezone.ts), YYYY-MM-DD. */
export const todayIn = (at = new Date(), timeZone = "America/New_York") => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);

/** The stored objectives, or null before migration 0007. */
export async function objectiveGoals(db: Db): Promise<ObjectiveGoalRow[] | null> {
  if (!(await migrated(db))) return null;
  return db.query<ObjectiveGoalRow>(`SELECT ${COLUMNS} FROM atlas.goals WHERE code LIKE 'BJR-%' AND archived_at IS NULL ORDER BY code`);
}

export async function listObjectiveGoals(db: Db): Promise<Answer> {
  const goals = await objectiveGoals(db);
  return goals ? ok({ goals }) : OBJECTIVES_NOT_MIGRATED;
}

export async function activateObjective(db: Db, code: string, body: unknown, today = todayIn()): Promise<Answer> {
  const o = objectiveById(code);
  if (!o) return no(404, "No such objective.");
  const input = parseActivation(body, today);
  if (!input.ok) return no(400, input.error);
  if (!(await migrated(db))) return OBJECTIVES_NOT_MIGRATED;

  const row = activationGoalRow(o, input.value);
  const [existing] = await db.query<{ id: string; status: string }>("SELECT id, status FROM atlas.goals WHERE code = $1 FOR UPDATE", [code]);
  if (existing && existing.status !== "proposed" && existing.status !== "paused") return no(409, `${code} is already ${existing.status}.`);

  // Filed under the Business domain of the Life Strategy Center once that row exists (LSD-002).
  const [parent] = await db.query<{ id: string }>("SELECT id FROM atlas.goals WHERE code = 'LSD-002' AND archived_at IS NULL");
  const values = { ...row, parent_id: parent?.id ?? null };
  const by = "owner";
  let goal: Record<string, unknown>;
  if (existing) {
    const cols = Object.keys(values);
    const sets = cols.map((k, i) => `${k} = $${i + 2}`);
    [goal] = await db.query(
      `UPDATE atlas.goals SET ${sets.join(", ")}, updated_by = $${cols.length + 2}, owner_confirmed_at = now() WHERE id = $1 RETURNING ${COLUMNS}`,
      [existing.id, ...cols.map((k) => values[k as keyof typeof values]), by],
    );
  } else {
    const cols = Object.keys(values);
    [goal] = await db.query(
      `INSERT INTO atlas.goals (${cols.join(", ")}, origin, created_by, updated_by, owner_confirmed_at)
       VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}, 'owner', $${cols.length + 1}, $${cols.length + 1}, now()) RETURNING ${COLUMNS}`,
      [...cols.map((k) => values[k as keyof typeof values]), by],
    );
  }

  // "Needs that one first", for objectives already stored. The rest link when they're activated.
  for (const dep of o.dependsOn) {
    const [d] = await db.query<{ id: string }>("SELECT id FROM atlas.goals WHERE code = $1", [dep]);
    if (d) await db.query("INSERT INTO atlas.goal_dependencies (goal_id, depends_on_id, created_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [goal.id, d.id, by]);
  }
  for (const later of objectivesNeeding(code)) {
    const [l] = await db.query<{ id: string }>("SELECT id FROM atlas.goals WHERE code = $1", [later]);
    if (l) await db.query("INSERT INTO atlas.goal_dependencies (goal_id, depends_on_id, created_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [l.id, goal.id, by]);
  }
  return ok({ result: existing ? "resumed" : "activated", goal }, existing ? 200 : 201);
}

const objectivesNeeding = (code: string) => BENJAIRE_OBJECTIVES.filter((x) => x.dependsOn.includes(code)).map((x) => x.id);
