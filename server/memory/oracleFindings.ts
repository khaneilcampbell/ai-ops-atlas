// Oracle cloud job results into memory (Khaneil, 2026-12-31), through the free accuracy filter in
// src/intelligence/oracleFindings.ts. Called once a cloud worker's completed report is accepted.
//
//   passes all rules  -> atlas.memory_items, verified by "atlas-accuracy-filter", readable by every agent
//                        in its area; a count over a time window expires after 7 days
//   already in memory -> the live row is refreshed (updated_at, expiry), not copied
//   fails a rule      -> atlas.knowledge_candidates (Knowledge review), pending, with the failed rules in
//                        its note; shared unverified ("unreviewed") as intake does, unless held for Khaneil
//   holds a credential -> never stored
//
// Needs migrations 0019 (content_sha256) and 0020 (knowledge_candidates); without them it does nothing.

import { DOMAIN_AREA } from "../../src/intelligence/knowledgeIntake";
import { filterFinding, MAX_FINDINGS } from "../../src/intelligence/oracleFindings";
import { withLearningTags } from "../../src/learning/resource";
import type { Db } from "../data/db";
import { sha256Hex, sharedRow } from "./intake";

export const ACCURACY_FILTER = "atlas-accuracy-filter";

export interface FiledFindings {
  trusted: number;
  refreshed: number;
  review: number;
  refused: number;
}

export async function oracleMemoryReady(db: Db): Promise<boolean> {
  const [r] = await db.query<{ ok: boolean }>(
    "SELECT to_regclass('atlas.knowledge_candidates') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'atlas' AND table_name = 'memory_items' AND column_name = 'content_sha256') AS ok",
  );
  return !!r?.ok;
}

export async function fileOracleFindings(
  db: Db,
  job: { id: string; work: string; classification?: string | null },
  findings: string[],
  recheck: { matched: boolean } | undefined,
): Promise<FiledFindings> {
  const out: FiledFindings = { trusted: 0, refreshed: 0, review: 0, refused: 0 };
  if (!findings.length || !(await oracleMemoryReady(db))) return out;
  const ref = `oracle-job:${job.id}`.slice(0, 300);
  const at = new Date().toISOString();
  for (const raw of [...new Set(findings.map((f) => f.trim()))].slice(0, MAX_FINDINGS)) {
    const r = filterFinding({ text: raw, work: job.work, completed: true, recheckAgreed: recheck?.matched, classification: job.classification ?? undefined });
    if (r.kind === "refused") {
      out.refused++;
      continue;
    }
    const sha = await sha256Hex(r.text);
    const expires = r.expiresInDays ? new Date(Date.now() + r.expiresInDays * 86_400_000).toISOString() : null;
    await db.tx(async (tx) => {
      // Rule 4: one live copy. A repeat of trusted knowledge refreshes it instead of adding another.
      const [live] = await tx.query<{ id: string; verification: string }>("SELECT id, verification FROM atlas.memory_items WHERE content_sha256 = $1 AND retired_at IS NULL", [sha]);
      if (live) {
        await tx.query("UPDATE atlas.memory_items SET updated_at = now(), updated_by = $2, expires_at = CASE WHEN expires_at IS NULL THEN NULL ELSE $3::timestamptz END WHERE id = $1", [live.id, ACCURACY_FILTER, expires]);
        out.refreshed++;
        return;
      }
      if (r.kind === "trusted") {
        const title = (r.text.split(/(?<=[.!?])\s/)[0] ?? r.text).slice(0, 120);
        const [m] = await tx.query<{ id: string }>(
          `INSERT INTO atlas.memory_items (category, kind, title, content, tags, area, agent_id, sensitivity, source_kind, source_ref, verification, verified_by, verified_at,
                                           expires_at, origin, created_by, updated_by, epistemic, confidence, domain, content_sha256)
           VALUES ('operational', 'fact', $1, $2, $3, $4, NULL, 'internal', 'agent', $5, 'verified', $6, now(), $7::timestamptz, 'system', $6, $6, 'verified_fact', 0.8, $8, $9) RETURNING id`,
          [title, r.text.slice(0, 2000), withLearningTags(`domain:${r.domain},intake:agent_report,oracle,accuracy-filter`, ref), DOMAIN_AREA[r.domain], ref, ACCURACY_FILTER, expires, r.domain, sha],
        );
        await tx.query("INSERT INTO atlas.memory_events (action, memory_id, actor, note) VALUES ('write', $1, $2, $3)", [m.id, ACCURACY_FILTER, `oracle job ${job.id} (${job.work}): passed all 6 accuracy rules`.slice(0, 300)]);
        out.trusted++;
        return;
      }
      // Fails a rule: Knowledge review, the same queue and row shape as intake.
      const note = `From Oracle job ${job.work}. Failed: ${r.failed.join("; ")}`.slice(0, 300);
      const [c] = await tx.query<{ id: string }>(
        `INSERT INTO atlas.knowledge_candidates (source_kind, source_ref, captured_at, domain, epistemic, passage, masked, note, passage_sha256, created_by)
         VALUES ('agent_report', $1, $2::timestamptz, $3, 'historical', $4, 0, $5, $6, $7)
         ON CONFLICT (passage_sha256) WHERE status <> 'rejected' DO NOTHING RETURNING id`,
        [ref, at, r.domain, r.text, note, sha, ACCURACY_FILTER],
      );
      if (!c) {
        out.refreshed++;
        return;
      }
      out.review++;
      if (r.held) return;
      const shared = sharedRow({ id: c.id, kind: "agent_report", ref, url: null, capturedAt: at, domain: r.domain, epistemic: "historical", text: r.text, note });
      if (!shared) return;
      const row: Record<string, unknown> = { ...shared, expires_at: expires, content_sha256: sha, created_by: ACCURACY_FILTER, updated_by: ACCURACY_FILTER };
      const cols = Object.keys(row);
      const [m] = await tx.query<{ id: string }>(`INSERT INTO atlas.memory_items (${cols.join(", ")}) VALUES (${cols.map((_, j) => `$${j + 1}`).join(", ")}) RETURNING id`, cols.map((k) => row[k]));
      await tx.query("UPDATE atlas.knowledge_candidates SET memory_id = $2 WHERE id = $1", [c.id, m.id]);
      await tx.query("INSERT INTO atlas.memory_events (action, memory_id, actor, note) VALUES ('write', $1, $2, $3)", [m.id, ACCURACY_FILTER, `oracle job ${job.id}: candidate ${c.id} shared unreviewed`.slice(0, 300)]);
    });
  }
  return out;
}
