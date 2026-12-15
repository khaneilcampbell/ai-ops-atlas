// Strategic foundation in the database (migration 0016; Khaneil 2026-12-11; owner-only routes).
//
//   GET  strategy/foundation            charter (public parts + latest private wording), programs with
//                                       their goal codes, and each goal's registry fields and gaps
//   POST strategy/charter               {mission, pillarDetails?} private charter wording for the
//                                       current charter file version (once per version; append-only)
//   POST strategy/<code>/registry       {rationale?, responsibleDepartment?, reviewCadence?, risks?}
//
// Agent keys and the Mac sync key can't reach these routes. Agents receive charter context only
// through Atlas's context rules (Phase 2), never by reading this table.

import { CHARTER_PILLAR_IDS, CHARTER_VERSION } from "../../src/strategy/charter";
import { parseCharterWording, parseRegistry, registryGaps } from "../../src/strategy/foundation";
import type { Db } from "./db";

type Answer = { status: number; body: unknown };
const ok = (body: unknown, status = 200): Answer => ({ status, body });
const no = (status: number, message: string): Answer => ({ status, body: { message } });

export const FOUNDATION_NOT_MIGRATED = no(503, "The database needs migration 0016 (strategic foundation) first.");

const migrated = async (db: Db) =>
  (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'atlas' AND table_name = 'charter_versions'"))[0]?.n === 1;

interface RegistryRow {
  code: string;
  level: string | null;
  domain: string | null;
  status: string;
  metric_unit: string | null;
  target_value: string | null;
  target_date: string | null;
  rationale: string | null;
  responsible_department: string | null;
  review_cadence: string | null;
  risks: unknown[];
  version: number;
}

export async function readFoundation(db: Db): Promise<Answer> {
  if (!(await migrated(db))) return FOUNDATION_NOT_MIGRATED;
  const [wording] = await db.query<{ version: string; mission: string; pillar_details: Record<string, string>; approved_at: string }>(
    "SELECT version, mission, pillar_details, approved_at FROM atlas.charter_versions ORDER BY approved_at DESC LIMIT 1",
  );
  const programs = await db.query<{ code: string; slug: string; name: string; pillar: string; desired_outcome: string | null; owner_agent_id: string | null; coordinator_agent_id: string; status: string; goals: string[] | null }>(
    `SELECT p.code, p.slug, p.name, p.pillar, p.desired_outcome, p.owner_agent_id, p.coordinator_agent_id, p.status,
            (SELECT array_agg(g.code ORDER BY pg.position) FROM atlas.program_goals pg JOIN atlas.goals g ON g.id = pg.goal_id WHERE pg.program_id = p.id) AS goals
       FROM atlas.programs p ORDER BY p.code`,
  );
  const goals = await db.query<RegistryRow>(
    `SELECT code, level, domain, status, metric_unit, target_value::text AS target_value, target_date::text AS target_date,
            rationale, responsible_department, review_cadence, risks, version
       FROM atlas.goals WHERE code IS NOT NULL AND archived_at IS NULL ORDER BY code`,
  );
  return ok({
    charter: {
      fileVersion: CHARTER_VERSION,
      pillars: CHARTER_PILLAR_IDS,
      // Wording for an older file version still shows, flagged, until Khaneil records it again.
      wording: wording ? { ...wording, current: wording.version === CHARTER_VERSION } : null,
    },
    programs: programs.map((p) => ({ ...p, goals: p.goals ?? [] })),
    goals: goals.map((g) => ({ ...g, needsInput: g.level === "annual" ? registryGaps(g) : [] })),
  });
}

export async function saveCharterWording(db: Db, body: unknown): Promise<Answer> {
  if (!(await migrated(db))) return FOUNDATION_NOT_MIGRATED;
  const input = parseCharterWording(body);
  if (!input.ok) return no(400, input.error);
  const rows = await db.query<{ version: string }>(
    "INSERT INTO atlas.charter_versions (version, mission, pillar_details) VALUES ($1, $2, $3::jsonb) ON CONFLICT (version) DO NOTHING RETURNING version",
    [CHARTER_VERSION, input.value.mission, JSON.stringify(input.value.pillarDetails)],
  );
  if (rows.length === 0) return no(409, `Charter ${CHARTER_VERSION} already has its wording. Change the charter file's version to record new wording.`);
  return ok({ version: CHARTER_VERSION }, 201);
}

const COLUMN: Record<string, string> = { rationale: "rationale", responsibleDepartment: "responsible_department", reviewCadence: "review_cadence", risks: "risks" };

export async function saveRegistry(db: Db, code: string, body: unknown): Promise<Answer> {
  if (!(await migrated(db))) return FOUNDATION_NOT_MIGRATED;
  const input = parseRegistry(body);
  if (!input.ok) return no(400, input.error);
  const entries = Object.entries(input.value);
  const sets = entries.map(([k], i) => `${COLUMN[k]} = $${i + 2}${k === "risks" ? "::jsonb" : ""}`).join(", ");
  const args = entries.map(([k, v]) => (k === "risks" ? JSON.stringify(v) : v));
  const [row] = await db.query<{ code: string; version: number }>(
    `UPDATE atlas.goals SET ${sets}, updated_by = 'owner' WHERE code = $1 AND archived_at IS NULL RETURNING code, version`,
    [code, ...args],
  );
  return row ? ok(row) : no(404, `No goal ${code.slice(0, 20)}.`);
}
