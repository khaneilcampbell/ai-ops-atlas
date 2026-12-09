import { checkOutput } from "../../src/skills/quality";
import { synthesize, type MemoryInput, type Synthesis } from "../../src/skills/runners/knowledgeSynthesis";
import { SERVER_RULES_SKILLS, SKILL_REF_RE, skillRef } from "../../src/skills/serverTable";
import type { Db } from "../data/db";
import type { Actor } from "../data/policy";

// Rules-only skill runs on the server (Skills Engine, step 3). Khaneil starts a run; it reads live
// memory (never restricted), runs the skill's executor, and grades the deliverable with the skill's
// quality checks. A dry run changes nothing. A submitted run records one agent_runs row tagged
// skill:<id>@<version> and puts one unverified memory item in the existing review queue: Khaneil
// verifying it is "keep", disputing it is "reject". Nothing is retired or merged automatically.

export type Answer = { status: number; body: unknown };
const ok = (body: unknown, status = 200): Answer => ({ status, body });
const no = (status: number, message: string): Answer => ({ status, body: { message } });

export interface SkillCtx {
  db: Db;
  actor: Actor;
  parts: string[];
  body: unknown;
}

const NAMES: Record<string, string> = { "documentation-lead": "Eleanor Park" };

async function liveMemory(db: Db): Promise<MemoryInput[]> {
  const rows = await db.query<Record<string, unknown>>(
    `SELECT m.id, m.title, m.content, m.sensitivity, m.verification, m.source_kind, coalesce(m.source_ref, '') AS source_ref, m.source_url,
            to_jsonb(m) ->> 'mission_id' AS mission_id, m.created_at
       FROM atlas.memory_items m
      WHERE m.retired_at IS NULL AND (m.expires_at IS NULL OR m.expires_at > now()) AND m.sensitivity <> 'restricted'
        AND NOT (m.tags ~ '(^|,)skill:')
      ORDER BY m.created_at`,
  );
  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    content: String(r.content),
    sensitivity: r.sensitivity as MemoryInput["sensitivity"],
    verification: r.verification as MemoryInput["verification"],
    sourceKind: String(r.source_kind),
    sourceRef: String(r.source_ref),
    sourceUrl: (r.source_url as string | null) ?? null,
    missionId: (r.mission_id as string | null) ?? null,
    createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
  }));
}

/** Plain-words report of a synthesis, stored as the memory item Khaneil reviews. */
export function reportOf(s: Synthesis): { title: string; content: string } {
  const lines = [
    `Kept ${s.items.length} item(s) with their sources.`,
    s.retire.length ? `Duplicates to retire (${s.retire.length}): ${s.retire.map((r) => `${r.id} (same as ${r.keep})`).join("; ")}.` : "No duplicates.",
    s.conflicts.length ? `Conflicts left unresolved for Khaneil (${s.conflicts.length}): ${s.conflicts.map((c) => `${c.a} vs ${c.b}`).join("; ")}.` : "No conflicts.",
    s.skipped.length ? `Left out (${s.skipped.length}): ${s.skipped.map((k) => `${k.id} (${k.why})`).join("; ")}.` : "",
    "Verify this item to keep the run; dispute it to reject the run. Retiring duplicates stays your call in the review queue.",
  ].filter(Boolean);
  return { title: `Knowledge synthesis: ${s.items.length} kept, ${s.retire.length} duplicate(s), ${s.conflicts.length} conflict(s)`, content: lines.join("\n").slice(0, 2000) };
}

/** POST skills/<skillId>/run  { agentId, submit? }  (Khaneil only) */
export async function runRulesSkill({ db, actor, parts, body }: SkillCtx): Promise<Answer> {
  if (actor.kind !== "owner") return no(403, "Only Khaneil starts a skill run.");
  const skillId = parts[1];
  const b = (body && typeof body === "object" ? body : {}) as { agentId?: unknown; submit?: unknown };
  const t = SERVER_RULES_SKILLS[skillId];
  if (!t || skillId !== "knowledge-synthesis") return no(404, `${skillId} can't run on the server; it waits for the Skill Runner.`);
  const agentId = typeof b.agentId === "string" ? b.agentId : "";
  if (!t.agents.includes(agentId)) return no(403, `${agentId || "That agent"} isn't authorized to run ${skillId}.`);

  const startedAt = new Date().toISOString();
  const deliverable = synthesize(await liveMemory(db));
  const check = checkOutput(skillId, deliverable, { workKinds: new Set(), mayRun: () => false });
  const ref = skillRef(skillId, t.version);
  if (b.submit !== true) return ok({ result: "dry_run", skill: ref, agentId, check, deliverable });
  if (!check.pass) return no(422, `The deliverable failed the skill's checks: ${check.failures.join("; ")}`);

  const report = reportOf(deliverable);
  const saved = await db.tx(async (tx) => {
    const [run] = await tx.query<{ id: string }>(
      `INSERT INTO atlas.agent_runs (agent_id, idempotency_key, input_ref, status, result_summary, model, cost_usd, started_at, finished_at)
       VALUES ($1, $2, $3, 'succeeded', $4, 'rules', 0, $5, now()) RETURNING id`,
      [agentId, `skill-run-${crypto.randomUUID()}`, ref, `${report.title}. Checks passed.`, startedAt],
    );
    const [mem] = await tx.query<{ id: string }>(
      `INSERT INTO atlas.memory_items (category, kind, title, content, tags, area, sensitivity, source_kind, source_ref, run_id, agent_id, verification, review_at, origin, created_by, updated_by)
       VALUES ('operational', 'context', $1, $2, $3, 'projects', 'internal', 'run', $4::text, $4::uuid, $5, 'unverified', now() + interval '30 days', 'agent', $5, $5)
       RETURNING id`,
      [report.title, report.content, `${ref},agent:${agentId},skill-run`, run.id, agentId],
    );
    await tx.query("INSERT INTO atlas.memory_events (action, memory_id, actor, agent_id, run_id, note) VALUES ('write', $1, 'owner', $2, $3, $4)", [mem.id, agentId, run.id, `skill run ${ref} by ${NAMES[agentId] ?? agentId}, started by Khaneil`]);
    return { runId: run.id, memoryId: mem.id };
  });
  return ok({ result: "submitted", skill: ref, agentId, check, ...saved, review: "Verify the memory item to keep this run, or dispute it to reject it." }, 201);
}

export interface SkillRunRow {
  runId: string;
  agentId: string;
  skillId: string;
  version: string;
  at: string;
  passedChecks: boolean;
  ownerVerdict: "keep" | "reject" | null;
  costUsd: number;
}

/** GET skills/evidence  (Khaneil only): every recorded skill run with Khaneil's verdict from the review queue. */
export async function skillEvidence({ db, actor }: SkillCtx): Promise<Answer> {
  if (actor.kind !== "owner") return no(403, "Only Khaneil reads skill evidence.");
  const rows = await db.query<Record<string, unknown>>(
    `SELECT r.id, r.agent_id, r.input_ref, r.status, r.started_at, coalesce(r.cost_usd, 0) AS cost_usd, m.verification, m.retired_at
       FROM atlas.agent_runs r
       LEFT JOIN atlas.memory_items m ON m.run_id = r.id AND m.tags ~ '(^|,)skill-run(,|$)'
      WHERE r.input_ref LIKE 'skill:%'
      ORDER BY r.started_at DESC LIMIT 500`,
  );
  const runs: SkillRunRow[] = [];
  for (const r of rows) {
    const m = SKILL_REF_RE.exec(String(r.input_ref));
    if (!m) continue;
    runs.push({
      runId: String(r.id),
      agentId: String(r.agent_id),
      skillId: m[1],
      version: m[2],
      at: r.started_at instanceof Date ? r.started_at.toISOString() : String(r.started_at),
      // Only a run recorded after its checks passed is "succeeded" here (see runRulesSkill).
      passedChecks: r.status === "succeeded",
      ownerVerdict: r.verification === "verified" ? "keep" : r.verification === "disputed" ? "reject" : null,
      costUsd: Number(r.cost_usd),
    });
  }
  return ok({ runs });
}
