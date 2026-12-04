// GET memory/learning (Khaneil only): memory outcomes and suggestions (src/data/learning.ts).
// Read-only. Titles only, never memory content.

import { suggestionsOf, type MemoryOutcome } from "../../src/data/learning";
import type { Answer, MemoryCtx } from "./service";

const LIMIT = 50;

export async function memoryLearning({ db, actor }: MemoryCtx): Promise<Answer> {
  if (actor.kind !== "owner") return { status: 403, body: { message: "Only Khaneil sees the learning loop." } };
  const rows = await db.query<Record<string, unknown>>(
    `WITH used AS (
       SELECT u.id::uuid AS memory_id, f.verdict FROM atlas.run_feedback f, unnest(string_to_array(nullif(f.memory_ids, ''), ',')) AS u(id))
     SELECT m.id, m.title, m.kind, m.verification, m.agent_id, m.use_count, m.last_used_at,
            count(u.verdict)::int AS judged,
            count(*) FILTER (WHERE u.verdict = 'passed')::int AS passed,
            count(*) FILTER (WHERE u.verdict = 'partial')::int AS partial,
            count(*) FILTER (WHERE u.verdict = 'failed')::int AS failed
       FROM atlas.memory_items m LEFT JOIN used u ON u.memory_id = m.id
      WHERE m.retired_at IS NULL AND (m.use_count > 0 OR u.memory_id IS NOT NULL)
      GROUP BY m.id ORDER BY count(u.verdict) DESC, m.use_count DESC LIMIT ${LIMIT}`,
  );
  const outcomes: MemoryOutcome[] = rows.map((r) => ({
    memoryId: String(r.id),
    title: String(r.title),
    kind: String(r.kind),
    verification: String(r.verification),
    agentId: (r.agent_id as string | null) ?? null,
    given: Number(r.use_count),
    judged: Number(r.judged),
    passed: Number(r.passed),
    partial: Number(r.partial),
    failed: Number(r.failed),
    lastUsedAt: r.last_used_at == null ? null : new Date(r.last_used_at as string).toISOString(),
  }));
  const [t] = await db.query<{ feedback: number; with_memory: number }>("SELECT count(*)::int AS feedback, count(*) FILTER (WHERE memory_ids <> '')::int AS with_memory FROM atlas.run_feedback");
  return { status: 200, body: { outcomes, suggestions: suggestionsOf(outcomes), evidence: { feedback: Number(t.feedback), feedbackWithMemory: Number(t.with_memory) } } };
}
