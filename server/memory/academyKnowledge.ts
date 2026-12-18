// RAG-001 Phase 2: Atlas Academy teaching text as searchable knowledge in atlas.memory_items.
// Each "## " section of academy/<competency>/COMPETENCY.md becomes one UNVERIFIED operational memory
// row, shared with agents cleared for the business area. The teaching text is Claude-drafted and
// unreviewed (catalog/academy/academy.yaml status draft), so it is never trusted until Khaneil verifies
// a row in the Memory Center. Nothing here verifies, grants access or changes an agent's permissions.
//
// The sync is idempotent: a section is keyed by its source_ref and its content hash
// (memory_items.content_sha256, migration 0019). Unchanged sections are left alone; a changed section
// gets a new row that supersedes the old one (the old row is retired, so what agents were told stays on
// record); a section removed from the repository is retired. A row Khaneil retired by hand is never
// put back while its text is unchanged. Identical sections (the shared Escalation rules) become one row.
import { ACADEMY_FILES } from "../academy/files.generated";
import type { Db } from "../data/db";
import type { Answer, MemoryCtx } from "./service";

export const ACADEMY_SYNC_ACTOR = "academy-sync";
/** Teaching text is reviewed again a quarter after it is loaded. */
export const ACADEMY_REVIEW_DAYS = 90;
/** Sections an agent can use as knowledge. Anything else in the file (notes, examples) is left out. */
const SECTIONS: Record<string, "context" | "procedure"> = {
  Role: "procedure",
  Fundamentals: "context",
  "Frameworks and methods": "context",
  Curriculum: "context",
  "Decision boundaries": "procedure",
  Escalation: "procedure",
};

export interface AcademySection {
  /** Competency ids whose file holds this text (more than one when sections are identical). */
  competencies: string[];
  title: string;
  content: string;
  kind: "context" | "procedure";
  sourceRef: string;
  tags: string;
  sha: string;
}

export interface LiveAcademyRow {
  id: string;
  source_ref: string;
  content_sha256: string | null;
}

export interface AcademyPlan {
  insert: AcademySection[];
  replace: { old: LiveAcademyRow; next: AcademySection }[];
  retire: LiveAcademyRow[];
  unchanged: number;
  /** Sections Khaneil retired by hand with this exact text: not put back. */
  heldBack: number;
}

/** Same normalization as ops/rag/build-eval-corpus.mjs, so a whitespace-only edit is not a change. */
const normalized = (t: string) => t.replace(/\s+/g, " ").trim();

async function sha256(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalized(text)));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

const slug = (h: string) => h.trim().toLowerCase().replace(/\s+/g, "-");

/** Every usable section of every competency file, identical texts merged into one. */
export async function academySections(files: Record<string, string> = ACADEMY_FILES.competencies): Promise<AcademySection[]> {
  const byHash = new Map<string, AcademySection>();
  for (const id of Object.keys(files).sort()) {
    const md = files[id];
    const name = /^# (.+)$/m.exec(md)?.[1]?.trim() ?? id;
    for (const part of md.split(/^## /m).slice(1)) {
      const [head, ...body] = part.split("\n");
      const heading = head.trim();
      const kind = SECTIONS[heading];
      if (!kind) continue;
      const content = body.join("\n").replace(/^### /gm, "").trim().slice(0, 2000);
      if (!content) continue;
      const sha = await sha256(content);
      const seen = byHash.get(sha);
      if (seen) {
        seen.competencies.push(id);
        continue;
      }
      byHash.set(sha, { competencies: [id], title: `${name}: ${heading}`.slice(0, 160), content, kind, sourceRef: `academy/${id}/COMPETENCY.md#${slug(heading)}`, tags: "", sha });
    }
  }
  const out = [...byHash.values()];
  for (const s of out) {
    if (s.competencies.length > 1) s.title = `Academy ${s.title.split(": ").pop()!.toLowerCase()} rules (all competencies)`;
    s.tags = ["academy", ...s.competencies.map((c) => `academy:${c}`)].join(",").slice(0, 500);
  }
  return out;
}

/** What a sync would do, from the sections and the live rows it wrote before. Pure. */
export function planAcademySync(sections: readonly AcademySection[], live: readonly LiveAcademyRow[], retiredByOwner: ReadonlySet<string> = new Set()): AcademyPlan {
  const liveByRef = new Map(live.map((r) => [r.source_ref, r]));
  const liveHashes = new Set(live.map((r) => r.content_sha256));
  const plan: AcademyPlan = { insert: [], replace: [], retire: [], unchanged: 0, heldBack: 0 };
  const kept = new Set<string>();
  for (const s of sections) {
    const old = liveByRef.get(s.sourceRef);
    if (old && old.content_sha256 === s.sha) {
      plan.unchanged++;
      kept.add(old.id);
    } else if (liveHashes.has(s.sha)) {
      // Same text, now under another heading or file: the existing row already carries it.
      plan.unchanged++;
      kept.add(live.find((r) => r.content_sha256 === s.sha)!.id);
    } else if (retiredByOwner.has(s.sha)) {
      plan.heldBack++;
      if (old) kept.add(old.id);
    } else if (old) {
      plan.replace.push({ old, next: s });
      kept.add(old.id);
    } else plan.insert.push(s);
  }
  plan.retire = live.filter((r) => !kept.has(r.id));
  return plan;
}

async function hasContentHash(db: Db): Promise<boolean> {
  const [row] = await db.query<{ ok: boolean }>(
    "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'atlas' AND table_name = 'memory_items' AND column_name = 'content_sha256') AS ok",
  );
  return !!row?.ok;
}

async function insertSection(db: Db, s: AcademySection, supersedes: string | null): Promise<string | null> {
  const [row] = await db.query<{ id: string }>(
    `INSERT INTO atlas.memory_items (category, kind, title, content, tags, area, sensitivity, source_kind, source_ref, verification, content_sha256,
                                     review_at, supersedes, origin, created_by, updated_by)
     VALUES ('operational', $1, $2, $3, $4, 'business', 'shared', 'repository', $5, 'unverified', $6, now() + make_interval(days => $7::int), $8, 'system', $9, $9)
     ON CONFLICT (content_sha256) WHERE content_sha256 IS NOT NULL AND retired_at IS NULL DO NOTHING
     RETURNING id`,
    [s.kind, s.title, s.content, s.tags, s.sourceRef, s.sha, ACADEMY_REVIEW_DAYS, supersedes, ACADEMY_SYNC_ACTOR],
  );
  return row?.id ?? null;
}

export interface AcademySyncResult {
  dryRun: boolean;
  sections: number;
  inserted: number;
  replaced: number;
  retired: number;
  unchanged: number;
  heldBack: number;
  /** Sections whose text another live memory already holds (left to that row). */
  skipped: number;
}

/** Loads the Academy sections into memory. dryRun reports the plan without writing. */
export async function syncAcademyKnowledge(db: Db, opts: { dryRun?: boolean; files?: Record<string, string> } = {}): Promise<AcademySyncResult> {
  const sections = await academySections(opts.files);
  return db.tx(async (t) => {
    const live = await t.query<LiveAcademyRow>("SELECT id, source_ref, content_sha256 FROM atlas.memory_items WHERE created_by = $1 AND retired_at IS NULL", [ACADEMY_SYNC_ACTOR]);
    const retired = await t.query<{ content_sha256: string }>(
      "SELECT DISTINCT content_sha256 FROM atlas.memory_items WHERE created_by = $1 AND retired_at IS NOT NULL AND retired_by IS DISTINCT FROM $1 AND content_sha256 IS NOT NULL",
      [ACADEMY_SYNC_ACTOR],
    );
    const plan = planAcademySync(sections, live, new Set(retired.map((r) => r.content_sha256)));
    const result: AcademySyncResult = { dryRun: !!opts.dryRun, sections: sections.length, inserted: 0, replaced: 0, retired: 0, unchanged: plan.unchanged, heldBack: plan.heldBack, skipped: 0 };
    if (opts.dryRun) return { ...result, inserted: plan.insert.length, replaced: plan.replace.length, retired: plan.retire.length };
    for (const s of plan.insert) {
      const id = await insertSection(t, s, null);
      if (!id) {
        result.skipped++;
        continue;
      }
      await t.query("INSERT INTO atlas.memory_events (action, memory_id, actor, note) VALUES ('write', $1, $2, $3)", [id, ACADEMY_SYNC_ACTOR, `academy ${s.sourceRef}`.slice(0, 300)]);
      result.inserted++;
    }
    for (const { old, next } of plan.replace) {
      // Retire first, so the new text never sits beside the old one.
      await t.query("UPDATE atlas.memory_items SET retired_at = now(), retired_by = $2, retire_reason = 'superseded', updated_by = $2 WHERE id = $1", [old.id, ACADEMY_SYNC_ACTOR]);
      const id = await insertSection(t, next, old.id);
      if (!id) {
        result.skipped++;
        continue;
      }
      await t.query("UPDATE atlas.memory_items SET superseded_by = $2 WHERE id = $1", [old.id, id]);
      await t.query("INSERT INTO atlas.memory_events (action, memory_id, actor, note) VALUES ('revise', $1, $2, $3)", [id, ACADEMY_SYNC_ACTOR, `supersedes ${old.id}: section text changed`]);
      result.replaced++;
    }
    for (const r of plan.retire) {
      await t.query("UPDATE atlas.memory_items SET retired_at = now(), retired_by = $2, retire_reason = 'removed from the Academy files', updated_by = $2 WHERE id = $1", [r.id, ACADEMY_SYNC_ACTOR]);
      await t.query("INSERT INTO atlas.memory_events (action, memory_id, actor, note) VALUES ('retire', $1, $2, $3)", [r.id, ACADEMY_SYNC_ACTOR, `academy ${r.source_ref}`.slice(0, 300)]);
      result.retired++;
    }
    return result;
  });
}

/** POST memory/academy/sync (Khaneil only). Body { "dry_run": true } shows the plan without writing. */
export async function academySync({ db, body }: MemoryCtx): Promise<Answer> {
  if (!(await hasContentHash(db))) return { status: 503, body: { message: "Academy knowledge needs migration 0019 (memory content hashes)." } };
  const dryRun = typeof body === "object" && body !== null && (body as { dry_run?: unknown }).dry_run === true;
  return { status: 200, body: await syncAcademyKnowledge(db, { dryRun }) };
}
