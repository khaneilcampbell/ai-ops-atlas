import { checkOutput } from "../../src/skills/quality";
import { synthesize, type MemoryInput, type Synthesis } from "../../src/skills/runners/knowledgeSynthesis";
import { outcomeDataLine, outcomeEvaluation, parseOutcomeDataLine, parseOutcomeInput, parseProfitabilityInput, profitabilityModel } from "../../src/skills/runners/profitabilityModel";
import { SERVER_MODEL_SKILLS, SERVER_RULES_SKILLS, SKILL_REF_RE, skillRef } from "../../src/skills/serverTable";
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

const NAMES: Record<string, string> = { "documentation-lead": "Eleanor Park", "market-research": "Nadia Ferreira", "benjaire-ops-monitor": "Andre Thompson" };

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

const money = (n: number | null) => (n == null ? "unknown" : `$${n.toFixed(2)}`);

/** Plain-words report of a profitability model, stored as the memory item Khaneil reviews. */
export function profitabilityReport(d: ReturnType<typeof profitabilityModel>): { title: string; content: string } {
  const u = d.unit_economics;
  const lines = [
    d.calibration.basis + ".",
    `One sale at ${money(u.price_usd)} leaves ${money(u.contribution_usd)} after ${money(u.fees_usd)} fees and ${money(u.production_cost_usd)} cost (${Math.round(u.margin * 100)}% margin).`,
    `Known startup cost ${money(d.startup.known_usd)} of the ${money(d.startup.ceiling_usd)} ceiling${d.startup.unknown_items.length ? `; unknown: ${d.startup.unknown_items.join(", ")}` : ""}.`,
    d.break_even_sales == null ? "No break-even: a sale loses money." : `Break-even after ${d.break_even_sales} sale(s) on the known costs.`,
    `Scenarios: ${d.scenarios.map((x) => `${x.name} ${x.units} sold, ${money(x.net_after_startup_usd)} after startup`).join("; ")}.`,
    `Assumptions: ${d.assumptions.join("; ")}.`,
    "Rules only, no model. Verify this item to keep the run; dispute it to reject it. Nothing here is a decision.",
  ];
  return { title: `Profitability model: ${d.product}`.slice(0, 160), content: lines.join("\n").slice(0, 2000) };
}

/** Plain-words report of an outcome evaluation. */
export function outcomeReport(d: ReturnType<typeof outcomeEvaluation>): { title: string; content: string } {
  const pct = (e: number | null) => (e == null ? "n/a" : `${Math.round(e * 100)}%`);
  const lines = [
    ...d.checks.map((c) =>
      c.actual == null
        ? `${c.metric}: predicted ${c.predicted}, no verified actual yet.`
        : `${c.metric}: predicted ${c.predicted}, actual ${c.actual} (${pct(c.error)}, ${c.within_tolerance ? "within" : "outside"} ${Math.round(d.tolerance * 100)}%), from ${c.source}.`,
    ),
    ...d.lessons.map((l) => `Lesson (unverified): ${l.text}`),
    "Rules only, no model. Verify this item to keep the run; dispute it to reject it.",
    outcomeDataLine(d),
  ];
  return { title: `Outcome evaluation: ${d.subject}`.slice(0, 160), content: lines.join("\n").slice(0, 2000) };
}

/**
 * The learning loop (Business Operations activation, Khaneil 2026-12-11): outcome checks from this agent's
 * earlier outcome-evaluation runs that Khaneil verified, read back from their stored reports. Unverified,
 * retired or disputed items are never read, so a forecast is only ever adjusted by what was checked.
 */
async function verifiedOutcomeChecks(db: Db, agentId: string) {
  const rows = await db.query<{ content: string }>(
    `SELECT m.content FROM atlas.memory_items m
      WHERE m.agent_id = $1 AND m.verification = 'verified' AND m.retired_at IS NULL
        AND m.tags ~ '(^|,)skill:outcome-evaluation@' ORDER BY m.created_at DESC LIMIT 50`,
    [agentId],
  );
  return rows.flatMap((r) => parseOutcomeDataLine(r.content));
}

/** Runs a rules-only skill's executor and its plain-words report. Throws on bad input. */
async function execute(db: Db, skillId: string, input: unknown, agentId = ""): Promise<{ deliverable: unknown; report: { title: string; content: string }; area: string } | null> {
  if (skillId === "knowledge-synthesis") {
    const s = synthesize(await liveMemory(db));
    return { deliverable: s, report: reportOf(s), area: "projects" };
  }
  if (skillId === "profitability-modeling") {
    const parsed = parseProfitabilityInput(input);
    const m = profitabilityModel({ ...parsed, priorChecks: agentId ? await verifiedOutcomeChecks(db, agentId) : [] });
    return { deliverable: m, report: profitabilityReport(m), area: "business" };
  }
  if (skillId === "outcome-evaluation") {
    const e = outcomeEvaluation(parseOutcomeInput(input));
    return { deliverable: e, report: outcomeReport(e), area: "business" };
  }
  return null;
}

/** POST skills/<skillId>/run  { agentId, submit?, input? }  (Khaneil only) */
export async function runRulesSkill({ db, actor, parts, body }: SkillCtx): Promise<Answer> {
  if (actor.kind !== "owner") return no(403, "Only Khaneil starts a skill run.");
  const skillId = parts[1];
  const b = (body && typeof body === "object" ? body : {}) as { agentId?: unknown; submit?: unknown; input?: unknown };
  const t = SERVER_RULES_SKILLS[skillId];
  if (!t) return no(404, `${skillId} can't run on the server; it waits for the Skill Runner.`);
  const agentId = typeof b.agentId === "string" ? b.agentId : "";
  if (!t.agents.includes(agentId)) return no(403, `${agentId || "That agent"} isn't authorized to run ${skillId}.`);

  const startedAt = new Date().toISOString();
  let done: Awaited<ReturnType<typeof execute>>;
  try {
    done = await execute(db, skillId, b.input, agentId);
  } catch (e) {
    return no(400, e instanceof Error ? e.message : "The input could not be read.");
  }
  if (!done) return no(404, `${skillId} has no server executor.`);
  const { deliverable, report, area } = done;
  const check = checkOutput(skillId, deliverable, { workKinds: new Set(), mayRun: () => false });
  const ref = skillRef(skillId, t.version);
  if (b.submit !== true) return ok({ result: "dry_run", skill: ref, agentId, check, deliverable });
  if (!check.pass) return no(422, `The deliverable failed the skill's checks: ${check.failures.join("; ")}`);

  const saved = await db.tx(async (tx) => {
    const [run] = await tx.query<{ id: string }>(
      `INSERT INTO atlas.agent_runs (agent_id, idempotency_key, input_ref, status, result_summary, model, cost_usd, started_at, finished_at)
       VALUES ($1, $2, $3, 'succeeded', $4, 'rules', 0, $5, now()) RETURNING id`,
      [agentId, `skill-run-${crypto.randomUUID()}`, ref, `${report.title}. Checks passed.`, startedAt],
    );
    const [mem] = await tx.query<{ id: string }>(
      `INSERT INTO atlas.memory_items (category, kind, title, content, tags, area, sensitivity, source_kind, source_ref, run_id, agent_id, verification, review_at, origin, created_by, updated_by)
       VALUES ('operational', 'context', $1, $2, $3, $6, 'internal', 'run', $4::text, $4::uuid, $5, 'unverified', now() + interval '30 days', 'agent', $5, $5)
       RETURNING id`,
      [report.title, report.content, `${ref},agent:${agentId},skill-run`, run.id, agentId, area],
    );
    await tx.query("INSERT INTO atlas.memory_events (action, memory_id, actor, agent_id, run_id, note) VALUES ('write', $1, 'owner', $2, $3, $4)", [mem.id, agentId, run.id, `skill run ${ref} by ${NAMES[agentId] ?? agentId}, started by Khaneil`]);
    return { runId: run.id, memoryId: mem.id };
  });
  return ok({ result: "submitted", skill: ref, agentId, check, ...saved, review: "Verify the memory item to keep this run, or dispute it to reject it." }, 201);
}

type Research = { question?: unknown; findings?: unknown; sources?: unknown; gaps?: unknown };
const s = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** Plain-words report of a research deliverable, stored as the memory item Khaneil reviews. */
export function researchReport(d: Research): { title: string; content: string; url: string | null } {
  const findings = (Array.isArray(d.findings) ? d.findings : []) as { claim?: unknown; confidence?: unknown; sources?: unknown }[];
  const gaps = (Array.isArray(d.gaps) ? d.gaps : []).map((g) => s(g, 200)).filter(Boolean);
  const lines = [
    `Question: ${s(d.question, 300)}`,
    ...findings.slice(0, 8).map((f, i) => `${i + 1}. ${s(f.claim, 300)} (${s(f.confidence, 6)}; ${(Array.isArray(f.sources) ? f.sources : []).slice(0, 3).map((u) => s(u, 200)).join(" ")})`),
    gaps.length ? `Gaps: ${gaps.slice(0, 4).join("; ")}` : "",
    "Verify this item to keep the run; dispute it to reject the run. Nothing here is a decision.",
  ].filter(Boolean);
  const first = findings.flatMap((f) => (Array.isArray(f.sources) ? f.sources : [])).map((u) => String(u)).find((u) => /^https:\/\//.test(u)) ?? null;
  return { title: s(`Research: ${s(d.question, 120)}`, 160), content: lines.join("\n").slice(0, 2000), url: first && first.length <= 2000 ? first : null };
}

/**
 * POST skills/<skillId>/result  (the agent's own data key; the Skill Runner in n8n)
 * { runRef, deliverable, searched: string[], model, costUsd, gatewayId }
 * Atlas grades the deliverable with the skill's checks: every cited URL must be one Claude's search
 * returned in that run. A passing run is recorded as succeeded with one unverified review item; a
 * failing one is recorded as failed with its reasons, so it counts against the skill, not for it.
 */
export async function recordModelSkill({ db, actor, parts, body }: SkillCtx): Promise<Answer> {
  const skillId = parts[1];
  const t = SERVER_MODEL_SKILLS[skillId];
  if (!t) return no(404, `${skillId} isn't a model skill the Skill Runner reports.`);
  if (actor.kind !== "agent" || !t.agents.includes(actor.id)) return no(403, `Only ${t.agents.join(", ")} report ${skillId} runs.`);
  const b = (body && typeof body === "object" ? body : {}) as { runRef?: unknown; deliverable?: unknown; searched?: unknown; model?: unknown; costUsd?: unknown; gatewayId?: unknown };
  const runRef = s(b.runRef, 100);
  if (!/^[A-Za-z0-9._:-]{4,100}$/.test(runRef)) return no(400, "runRef is required (4-100 letters, digits or . _ : -).");
  const cost = Number(b.costUsd);
  if (!Number.isFinite(cost) || cost < 0 || cost > 5) return no(400, "costUsd must be between 0 and 5.");
  const model = s(b.model, 80) || null;
  const d = (b.deliverable && typeof b.deliverable === "object" ? b.deliverable : {}) as Research;
  const searched = new Set((Array.isArray(b.searched) ? b.searched : []).map((u) => String(u)));
  const check = checkOutput(skillId, d, { workKinds: new Set(), mayRun: () => false });
  const failures = [...check.failures];
  for (const src of Array.isArray(d.sources) ? d.sources : []) {
    const u = String((src as { url?: unknown })?.url ?? "");
    if (!searched.has(u)) failures.push(`source ${u.slice(0, 120)} wasn't returned by this run's search`);
  }
  const pass = check.pass && failures.length === 0;
  const ref = skillRef(skillId, t.version);
  const report = researchReport(d);
  return db.tx(async (tx) => {
    const [run] = await tx.query<{ id: string; fresh: boolean }>(
      `INSERT INTO atlas.agent_runs (agent_id, idempotency_key, external_run_id, input_ref, status, result_summary, error, model, cost_usd, started_at, finished_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now(), now())
       ON CONFLICT (idempotency_key) DO UPDATE SET agent_id = atlas.agent_runs.agent_id RETURNING id, (xmax = 0) AS fresh`,
      [actor.id, `skill-${skillId}-${runRef}`.slice(0, 128), s(b.gatewayId, 120) || null, ref, pass ? "succeeded" : "failed", pass ? `${report.title}. Checks passed.` : "Failed the skill's checks.", pass ? null : failures.join("; ").slice(0, 1000), model, cost],
    );
    if (!run.fresh) return ok({ result: "duplicate", runId: run.id, skill: ref });
    if (!pass) return ok({ result: "failed_checks", runId: run.id, skill: ref, failures }, 201);
    const [mem] = await tx.query<{ id: string }>(
      `INSERT INTO atlas.memory_items (category, kind, title, content, tags, area, sensitivity, source_kind, source_ref, source_url, run_id, agent_id, verification, review_at, origin, created_by, updated_by)
       VALUES ('operational', 'fact', $1, $2, $3, 'business', 'internal', 'run', $4::text, $5, $4::uuid, $6, 'unverified', now() + interval '30 days', 'agent', $6, $6)
       RETURNING id`,
      [report.title, report.content, `${ref},agent:${actor.id},skill-run`, run.id, report.url, actor.id],
    );
    await tx.query("INSERT INTO atlas.memory_events (action, memory_id, actor, agent_id, run_id, note) VALUES ('write', $1, $2, $2, $3, $4)", [mem.id, actor.id, run.id, `skill run ${ref} by ${NAMES[actor.id] ?? actor.id} (Skill Runner)`]);
    return ok({ result: "recorded", runId: run.id, memoryId: mem.id, skill: ref, review: "Khaneil verifies or disputes the memory item." }, 201);
  });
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
