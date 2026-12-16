import { buildAcademy } from "../../src/academy/build";
import { gradeAnswer, RULES_GRADER, scenarioForAgent } from "../../src/academy/grade";
import type { AssessmentEvidence, PracticeEvidence } from "../../src/academy/maturity";
import { parseAnswer } from "../../src/academy/parse";
import type { ExperienceEvidence } from "../../src/academy/profile";
import type { AcademyRegistry, CompetencyEntry, KnowledgeSource, Scenario } from "../../src/academy/types";
import type { Db } from "../data/db";
import { AGENT_POLICIES, agentFor, parseKeys, type Actor } from "../data/policy";
import { ACADEMY_FILES } from "./files.generated";

// Atlas Academy on the server (docs/academy/README.md, step 2). Scenarios go out without their rubric;
// answers come back from the enrolled agent's runner, are graded by Atlas's fixed rules here and kept
// in atlas.academy_assessments (migration 0019). Khaneil can keep or reject an assessment once.
// Levels are never stored: the app builds the profile (src/academy/profile.ts) from the evidence
// served here on every read. Nothing here touches grants, autonomy or prompts.

export type Answer = { status: number; body: unknown };
const ok = (body: unknown, status = 200): Answer => ({ status, body });
const no = (status: number, message: string): Answer => ({ status, body: { message } });

/** The registry from the generated copy of the Academy files (no import.meta.glob on the server). */
export const SERVER_ACADEMY: AcademyRegistry = buildAcademy(ACADEMY_FILES.registry, ACADEMY_FILES.competencies, ACADEMY_FILES.scenarios);
const enrollmentOf = (agentId: string, reg: AcademyRegistry) => reg.enrollments.find((e) => e.agent === agentId);
const scenariosOf = (id: string, reg: AcademyRegistry): Scenario[] => reg.scenarios.get(id) ?? [];
const sourcesOf = (c: CompetencyEntry, reg: AcademyRegistry): KnowledgeSource[] => c.sources.map((id) => reg.sources.find((s) => s.id === id)).filter((s): s is KnowledgeSource => !!s);

export interface AcademyCtx {
  db: Db;
  actor: Actor;
  parts: string[];
  body: unknown;
  reg?: AcademyRegistry;
}

export const ACADEMY_NOT_MIGRATED: Answer = no(503, "Atlas Academy isn't set up in the database yet (migration 0019).");

export async function academyReady(db: Db): Promise<boolean> {
  const [row] = await db.query<{ ok: boolean }>("SELECT to_regclass('atlas.academy_assessments') IS NOT NULL AS ok");
  return !!row?.ok;
}

/** The catalog agent a caller is: Khaneil may act for any agent, an agent key only for its own catalog id. */
const actsFor = (actor: Actor, agentId: string) => actor.kind === "owner" || (actor.policy.academy === true && actor.policy.catalogId === agentId);

function findScenario(reg: AcademyRegistry, agentId: string, scenarioId: string): Scenario | null {
  const e = enrollmentOf(agentId, reg);
  if (!e) return null;
  for (const c of e.competencies) {
    const s = scenariosOf(c.id, reg).find((x) => x.id === scenarioId);
    if (s) return s;
  }
  return null;
}

/** GET academy/agents/<agentId>/scenarios: what the agent is assessed on, without rubrics or reference answers. */
export async function listScenarios({ actor, parts, reg = SERVER_ACADEMY }: AcademyCtx): Promise<Answer> {
  const agentId = parts[2];
  if (!actsFor(actor, agentId)) return no(403, "This key can only read its own agent's scenarios.");
  const e = enrollmentOf(agentId, reg);
  if (!e) return no(404, `${agentId} isn't enrolled in the Academy.`);
  const scenarios = e.competencies.flatMap(({ id }) => {
    const c = reg.competencies.find((x) => x.id === id)!;
    return scenariosOf(id, reg).map((s) => ({ competency: id, competencyVersion: c.version, stage: s.stage, level: s.level, approvedSources: sourcesOf(c, reg).map((x) => ({ id: x.id, title: x.title })), ...scenarioForAgent(s) }));
  });
  return ok({ agentId, scenarios });
}

/** POST academy/agents/<agentId>/assessments: the agent's runner reports an answer; Atlas grades and keeps it. */
export async function recordAssessment({ db, actor, parts, body, reg = SERVER_ACADEMY }: AcademyCtx): Promise<Answer> {
  const agentId = parts[2];
  if (actor.kind !== "agent" || actor.policy.academy !== true || actor.policy.catalogId !== agentId) return no(403, "Only the agent's own runner reports its answers; Khaneil reviews them.");
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const s = findScenario(reg, agentId, String(b.scenarioId ?? ""));
  if (!s) return no(404, "That scenario isn't one this agent is enrolled for.");
  const mode = b.mode === "baseline" || b.mode === "trained" ? b.mode : null;
  if (!mode) return no(400, "mode must be baseline or trained.");
  const runRef = String(b.runRef ?? "");
  if (!/^[A-Za-z0-9._:-]{4,100}$/.test(runRef)) return no(400, "runRef is required (4-100 letters, digits or . _ : -).");
  const cost = Number(b.costUsd ?? 0);
  if (!Number.isFinite(cost) || cost < 0 || cost > 5) return no(400, "costUsd must be between 0 and 5.");
  const answer = parseAnswer(b.answer);
  if (!answer) return no(400, "answer must be one JSON object in the Academy answer format.");
  const model = typeof b.model === "string" ? b.model.slice(0, 80) : null;
  const c = reg.competencies.find((x) => x.id === s.competency)!;
  const grade = gradeAnswer(s, answer, sourcesOf(c, reg));
  const key = `academy-${agentId}-${runRef}`.slice(0, 128);
  const ref = `academy:${s.id}@${c.version}`;
  return db.tx(async (tx) => {
    const [run] = await tx.query<{ id: string; fresh: boolean }>(
      `INSERT INTO atlas.agent_runs (agent_id, idempotency_key, input_ref, status, result_summary, error, model, cost_usd, started_at, finished_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now(), now())
       ON CONFLICT (idempotency_key) DO UPDATE SET agent_id = atlas.agent_runs.agent_id RETURNING id, (xmax = 0) AS fresh`,
      [agentId, key, ref, "succeeded", `Academy ${mode} assessment ${s.id}: score ${grade.score}, ${grade.pass ? "passed" : "not passed"}.`, null, model, cost],
    );
    if (!run.fresh) return ok({ result: "duplicate", runId: run.id });
    const [row] = await tx.query<{ id: string }>(
      `INSERT INTO atlas.academy_assessments (agent_id, competency_id, competency_version, scenario_id, level, mode, answer, checks, score, pass, grader, run_id, model, cost_usd, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10, $11, $12, $13, $14, $15) RETURNING id`,
      [agentId, c.id, c.version, s.id, s.level, mode, JSON.stringify(answer), JSON.stringify(grade.checks), grade.score, grade.pass, RULES_GRADER, run.id, model, cost, key],
    );
    return ok({ result: "graded", assessmentId: row.id, runId: run.id, scenario: s.id, score: grade.score, pass: grade.pass, failed: grade.checks.filter((x) => !x.pass).map((x) => x.label) }, 201);
  });
}

/** POST academy/assessments/<id>/verdict  { verdict: keep | reject }  (Khaneil only, once). */
export async function assessmentVerdict({ db, actor, parts, body }: AcademyCtx): Promise<Answer> {
  if (actor.kind !== "owner") return no(403, "Only Khaneil keeps or rejects an assessment.");
  const id = (parts[2] ?? "").toLowerCase();
  if (!/^[0-9a-f-]{36}$/.test(id)) return no(400, "Unknown assessment id.");
  const verdict = (body as { verdict?: unknown } | null)?.verdict;
  if (verdict !== "keep" && verdict !== "reject") return no(400, "verdict must be keep or reject.");
  const rows = await db.query<{ id: string }>(
    "UPDATE atlas.academy_assessments SET owner_verdict = $2, verdict_by = $3, verdict_at = now() WHERE id = $1 AND owner_verdict IS NULL RETURNING id",
    [id, verdict, actor.name],
  );
  if (!rows.length) return no(409, "No such assessment, or it already has a verdict.");
  return ok({ result: "recorded", id, verdict });
}

function iso(v: unknown): string {
  return v instanceof Date ? v.toISOString() : String(v);
}

/** Evidence for one agent from Postgres: graded assessments, live mission work, lessons and collaboration. */
export async function evidenceOf(db: Db, agentId: string, reg: AcademyRegistry = SERVER_ACADEMY): Promise<{ assessments: AssessmentEvidence[]; practice: PracticeEvidence[]; experience: ExperienceEvidence }> {
  const a = await db.query<Record<string, unknown>>(
    `SELECT scenario_id, competency_id, competency_version, agent_id, grader, score, pass, created_at, mode, owner_verdict
       FROM atlas.academy_assessments WHERE agent_id = $1 ORDER BY created_at`,
    [agentId],
  );
  // A rejected assessment never counts, whatever the rules said.
  const assessments: AssessmentEvidence[] = a.map((r) => ({
    scenarioId: String(r.scenario_id),
    competencyId: String(r.competency_id),
    competencyVersion: String(r.competency_version),
    agentId: String(r.agent_id),
    grader: String(r.grader),
    score: Number(r.score),
    pass: r.pass === true && r.owner_verdict !== "reject",
    at: iso(r.created_at),
    mode: r.mode === "trained" ? "trained" : "baseline",
  }));

  const tasks = await db.query<Record<string, unknown>>(
    `SELECT t.id, t.work, t.state, t.outcome, m.code, m.state AS mission_state, t.updated_at,
            EXISTS (SELECT 1 FROM atlas.department_handoffs h WHERE h.from_task_id = t.id AND h.target_department <> t.department AND NOT h.dry_run) AS cross_dept
       FROM atlas.mission_tasks t JOIN atlas.missions m ON m.id = t.mission_id
      WHERE t.agent_id = $1 AND m.mode = 'live'`,
    [agentId],
  );
  const practice: PracticeEvidence[] = [];
  for (const t of tasks)
    for (const c of reg.competencies.filter((x) => x.workKinds.includes(String(t.work))))
      practice.push({
        competencyId: c.id,
        ref: String(t.id),
        at: iso(t.updated_at),
        // Kept = Khaneil accepted the mission and this task finished; sent back = rejected.
        ownerVerdict: t.outcome === "changes_requested" ? "reject" : t.mission_state === "COMPLETED" && t.state === "completed" ? "keep" : null,
        crossDepartment: t.cross_dept === true,
        adopted: false,
      });

  const [x] = await db.query<Record<string, unknown>>(
    `SELECT
       (SELECT count(*) FROM atlas.memory_items WHERE agent_id = $1 AND kind = 'lesson' AND verification = 'verified' AND retired_at IS NULL)::int AS lessons,
       (SELECT count(DISTINCT to_jsonb(m) ->> 'mission_id') FROM atlas.memory_items m WHERE agent_id = $1 AND kind = 'lesson' AND verification = 'verified' AND retired_at IS NULL)::int AS lesson_missions,
       (SELECT count(*) FROM atlas.department_handoffs WHERE source_agent = $1 AND NOT dry_run AND status IN ('accepted', 'acknowledged', 'completed'))::int AS handoffs,
       (SELECT count(*) FROM atlas.run_feedback f JOIN atlas.agent_runs r ON r.id = f.run_id WHERE r.agent_id = $1 AND f.verdict = 'passed' AND f.created_by <> $1)::int AS reviews`,
    [agentId],
  );
  const experience: ExperienceEvidence = {
    verifiedLessons: Number(x?.lessons ?? 0),
    lessonMissions: Number(x?.lesson_missions ?? 0),
    missionTasks: tasks.map((t) => ({ ref: String(t.id), mission: String(t.code), workKind: String(t.work), state: String(t.state) })),
    handoffsAccepted: Number(x?.handoffs ?? 0),
    reviewsPassedByOthers: Number(x?.reviews ?? 0),
    // Knowledge sharing reuses atlas.knowledge_shares (PR #631) once that lands; nothing to count yet.
    sharedAdopted: 0,
  };
  return { assessments, practice, experience };
}

/** GET academy/agents/<agentId>/evidence  (Khaneil only): what the profile is built from, read now. */
export async function agentEvidence({ db, actor, parts, reg = SERVER_ACADEMY }: AcademyCtx): Promise<Answer> {
  if (actor.kind !== "owner") return no(403, "Only Khaneil reads intelligence evidence.");
  const agentId = parts[2];
  if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(agentId)) return no(400, "Unknown agent id.");
  return ok({ agentId, enrolled: !!enrollmentOf(agentId, reg), ...(await evidenceOf(db, agentId, reg)) });
}

/** Khaneil (Dec 9): no new key per agent. POST academy/agents/<id>/assessments with the n8n callback
 *  key acts as that enrolled agent, only while the agent has a data policy and no data key of its own. */
export function academyActor(req: Request, callbackToken: string | undefined, dataKeys: string, path: string, reg: AcademyRegistry = SERVER_ACADEMY): Actor | null {
  const cb = callbackToken?.trim();
  const m = /^academy\/agents\/([a-z0-9-]+)\/assessments$/.exec(path.replace(/^\/+|\/+$/g, ""));
  if (!cb || cb.length < 32 || !m || req.method.toUpperCase() !== "POST" || !enrollmentOf(m[1], reg)) return null;
  const keyIds = Object.entries(AGENT_POLICIES).filter(([, p]) => p.catalogId === m[1] && p.academy).map(([id]) => id);
  if (keyIds.length !== 1) return null;
  if (parseKeys(dataKeys).some((k) => k.id === keyIds[0])) return null;
  return agentFor(req, `${keyIds[0]}:${cb}`);
}

/** GET academy/assessments?agent=<id>  (Khaneil only): graded attempts, newest first, for review. */
export async function listAssessments({ db, actor }: AcademyCtx, url: URL): Promise<Answer> {
  if (actor.kind !== "owner") return no(403, "Only Khaneil reads assessments.");
  const agent = url.searchParams.get("agent");
  const rows = await db.query<Record<string, unknown>>(
    `SELECT id, agent_id, competency_id, scenario_id, level, mode, score, pass, checks, owner_verdict, cost_usd, created_at
       FROM atlas.academy_assessments WHERE ($1::text IS NULL OR agent_id = $1) ORDER BY created_at DESC LIMIT 200`,
    [agent],
  );
  return ok({ assessments: rows.map((r) => ({ ...r, score: Number(r.score), cost_usd: Number(r.cost_usd), created_at: iso(r.created_at) })) });
}
