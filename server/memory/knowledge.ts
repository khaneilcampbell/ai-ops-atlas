// Knowledge shared between departments (migration 0009; Data & Intelligence Center slice 6).
//   POST memory/<id>/share    { department, note? }  Khaneil shares a verified memory item
//   POST memory/<id>/unshare  { department }         and takes it back
//   GET  knowledge/departments                       what each department has: shared items, how many
//                                                    are due for review, and possible conflicts
// Only verified, live, non-restricted items that were never held as suspicious can be shared, so an
// agent never receives unchecked knowledge from another department.

import { isUuid } from "../../src/data/records";
import { DEPARTMENT_IDS } from "../../src/missions/types";
import type { Db } from "../data/db";
import type { Answer, MemoryCtx } from "./service";

const ok = (body: unknown, status = 200): Answer => ({ status, body });
const no = (status: number, message: string): Answer => ({ status, body: { message } });
export const KNOWLEDGE_NOT_MIGRATED = no(503, "Knowledge sharing needs database migration 0009.");

export async function knowledgeReady(db: Db): Promise<boolean> {
  const [row] = await db.query<{ ok: boolean }>("SELECT to_regclass('atlas.knowledge_shares') IS NOT NULL AS ok");
  return !!row?.ok;
}

function parseShare(body: unknown, withNote: boolean): { ok: true; department: string; note: string | null } | { ok: false; error: string } {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return { ok: false, error: "The body must be a JSON object." };
  const b = body as Record<string, unknown>;
  const allowed = withNote ? ["department", "note"] : ["department"];
  const extra = Object.keys(b).find((k) => !allowed.includes(k));
  if (extra) return { ok: false, error: `Unknown property "${extra.slice(0, 60)}".` };
  if (typeof b.department !== "string" || !(DEPARTMENT_IDS as readonly string[]).includes(b.department)) return { ok: false, error: `department must be one of: ${DEPARTMENT_IDS.join(", ")}.` };
  if (b.note != null && (typeof b.note !== "string" || b.note.length > 300)) return { ok: false, error: "note must be text of at most 300 characters." };
  return { ok: true, department: b.department, note: typeof b.note === "string" && b.note.trim() ? b.note.trim() : null };
}

export async function shareMemory({ db, actor, parts, body }: MemoryCtx, share: boolean): Promise<Answer> {
  if (actor.kind !== "owner") return no(403, "Only Khaneil shares knowledge between departments.");
  if (!(await knowledgeReady(db))) return KNOWLEDGE_NOT_MIGRATED;
  const id = parts[1];
  if (!isUuid(id)) return no(400, "The id must be a UUID.");
  const p = parseShare(body, share);
  if (!p.ok) return no(400, p.error);
  const [m] = await db.query<Record<string, unknown>>(
    "SELECT id, verification, suspicious, sensitivity, retired_at, (expires_at IS NOT NULL AND expires_at <= now()) AS expired FROM atlas.memory_items WHERE id = $1 FOR UPDATE",
    [id.toLowerCase()],
  );
  if (!m) return no(404, "No such memory.");
  if (!share) {
    const gone = await db.query("DELETE FROM atlas.knowledge_shares WHERE memory_id = $1 AND department = $2 RETURNING memory_id", [m.id, p.department]);
    if (gone.length) await db.query("INSERT INTO atlas.memory_events (action, memory_id, actor, note) VALUES ('unshare', $1, 'owner', $2)", [m.id, p.department]);
    return ok({ result: gone.length ? "unshared" : "not-shared", memoryId: m.id, department: p.department });
  }
  if (m.retired_at || m.expired) return no(409, "This memory is retired or expired.");
  if (m.verification !== "verified") return no(409, "Only verified memory can be shared. Verify it first.");
  if (m.suspicious) return no(409, "This memory was held as suspicious; it can't be shared.");
  if (m.sensitivity === "restricted") return no(409, "Restricted memory is never shared with agents.");
  const added = await db.query("INSERT INTO atlas.knowledge_shares (memory_id, department, shared_by, note) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING memory_id", [m.id, p.department, actor.name.slice(0, 120), p.note]);
  if (added.length) await db.query("INSERT INTO atlas.memory_events (action, memory_id, actor, note) VALUES ('share', $1, 'owner', $2)", [m.id, `${p.department}${p.note ? `: ${p.note}` : ""}`.slice(0, 300)]);
  return ok({ result: added.length ? "shared" : "already-shared", memoryId: m.id, department: p.department }, added.length ? 201 : 200);
}

export interface DepartmentKnowledge {
  department: string;
  /** Live items shared with the department, of which past their review date, and still verified. */
  shared: number;
  dueForReview: number;
  /** Shared items no longer verified (disputed or revised since): agents no longer see them. */
  notVerified: number;
  /** Pairs of shared items for the same task with different content: worth a look. */
  possibleConflicts: number;
  /** Items that belong to the department (memory_items.department). */
  owned: number;
  lastSharedAt: string | null;
}

export async function departmentKnowledge({ db, actor }: MemoryCtx): Promise<Answer> {
  if (actor.kind !== "owner") return no(403, "Only Khaneil sees knowledge across departments.");
  if (!(await knowledgeReady(db))) return KNOWLEDGE_NOT_MIGRATED;
  const rows = await db.query<Record<string, unknown>>(
    `WITH s AS (
       SELECT k.department, k.created_at, m.id, m.task_key, m.content, m.verification, m.review_at,
              (m.retired_at IS NULL AND (m.expires_at IS NULL OR m.expires_at > now())) AS live
         FROM atlas.knowledge_shares k JOIN atlas.memory_items m ON m.id = k.memory_id)
     SELECT d AS department,
            (SELECT count(*)::int FROM s WHERE s.department = d AND s.live) AS shared,
            (SELECT count(*)::int FROM s WHERE s.department = d AND s.live AND s.review_at IS NOT NULL AND s.review_at <= now()) AS due,
            (SELECT count(*)::int FROM s WHERE s.department = d AND s.live AND s.verification <> 'verified') AS not_verified,
            (SELECT count(*)::int FROM s a JOIN s b ON a.department = b.department AND a.task_key = b.task_key AND a.id < b.id AND a.content <> b.content
              WHERE a.department = d AND a.live AND b.live AND a.verification = 'verified' AND b.verification = 'verified') AS conflicts,
            (SELECT count(*)::int FROM atlas.memory_items m WHERE m.department = d AND m.retired_at IS NULL) AS owned,
            (SELECT max(created_at) FROM s WHERE s.department = d) AS last_shared
       FROM unnest($1::text[]) AS d`,
    [DEPARTMENT_IDS],
  );
  const departments: DepartmentKnowledge[] = rows.map((r) => ({
    department: String(r.department),
    shared: Number(r.shared),
    dueForReview: Number(r.due),
    notVerified: Number(r.not_verified),
    possibleConflicts: Number(r.conflicts),
    owned: Number(r.owned),
    lastSharedAt: r.last_shared == null ? null : new Date(r.last_shared as string).toISOString(),
  }));
  return ok({ departments });
}
