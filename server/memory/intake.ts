// Knowledge intake (Intelligence Evolution Phase 2; migration 0020; docs/intelligence-evolution.md).
//
//   POST memory/intake              Khaneil sends passages his device screened from an export
//                                   (src/intelligence/knowledgeIntake.ts planIntake). The server
//                                   screens each one again and queues it; raw exports never arrive.
//   GET  memory/intake              the review queue (pending first) and recent decisions
//   POST memory/intake/<id>/decide  approve (into atlas.memory_items, with named agents) or reject
//   POST memory/intake/<id>/access  change who may read approved knowledge (agents: [] = every agent in its
//                                   area, or Khaneil only when it is confidential)
//   POST memory/intake/<id>/revoke  retire approved knowledge: no agent reads it again
//
// Khaneil only, every route. Shared on arrival (Khaneil's choice, 2026-12-26, ATLAS-FEED-001): a
// passage that passes screening (and was not let through as a private topic) is also written to
// atlas.memory_items at once, unverified, tagged "unreviewed", with no agent_id, so every agent that
// may read its area finds it as a lead. Approving it updates that row: verified (trusted) and, when
// he names readers, only those agents (one in memory_items.agent_id, several in
// atlas.knowledge_access). Rejecting retires it. Private topics, and confidential or restricted
// classifications, stay with Khaneil. Revoking is the existing memory review "retire".

import { ACCESS_LIST_AGENT, decide, KNOWLEDGE_DOMAINS, screenPassage, SOURCE_KINDS, toMemoryRow, type KnowledgeDomain, type KnowledgeRecord, type SourceKind } from "../../src/intelligence/knowledgeIntake";
import { AGENT_GRANTS, MEMORY_GRANTS } from "../../src/intelligence/capabilities";
import { SENSITIVITIES, type Sensitivity } from "../../src/registry/types";
import { isUuid } from "../../src/data/records";
import { withLearningTags } from "../../src/learning/resource";
import type { Db } from "../data/db";
import type { Answer, MemoryCtx } from "./service";

const ok = (body: unknown, status = 200): Answer => ({ status, body });
const no = (status: number, message: string): Answer => ({ status, body: { message } });

export const MAX_PER_REQUEST = 20;
const IMPORT_EPISTEMIC = new Set(["historical", "ai_recommendation", "assumption"]);

export async function intakeReady(db: Db): Promise<boolean> {
  const [r] = await db.query<{ ok: boolean }>("SELECT to_regclass('atlas.knowledge_candidates') IS NOT NULL AS ok");
  return !!r?.ok;
}
export const INTAKE_NOT_MIGRATED = no(503, "Knowledge intake needs database migration 0020 (docs/intelligence-evolution.md).");

export async function sha256Hex(text: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Agents knowledge may name: ones with any Atlas permission on record. Unknown ids are refused. */
const knownAgent = (id: string) => !!(AGENT_GRANTS[id] || MEMORY_GRANTS[id]) && id !== ACCESS_LIST_AGENT;

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/**
 * The memory row a screened passage gets on arrival: unverified, internal, readable by every agent in
 * its area (no agent_id), tagged "unreviewed" until Khaneil decides. Uses the same mapping approval
 * uses, so nothing about the row differs but trust and readers.
 */
export function sharedRow(p: { id: string; kind: SourceKind; ref: string; url: string | null; capturedAt: string; domain: KnowledgeDomain; epistemic: KnowledgeRecord["epistemic"]; text: string; note: string | null }): Record<string, unknown> | null {
  const firstLine = p.text.split(/(?<=[.!?])\s/)[0] ?? p.text;
  // The note is for Khaneil's review ("Claims a decision…", "From <report>…"), never the title agents see.
  const at = new Date().toISOString();
  const mapped = toMemoryRow({
    id: p.id, subject: firstLine.slice(0, 120), source: { kind: p.kind, ref: p.ref, url: p.url, capturedAt: p.capturedAt }, classification: "internal", domain: p.domain,
    department: "", authorizedAgents: [], missions: [], objectives: [], intelligence: p.text, insights: [], evidence: [], confidence: 0.5, epistemic: p.epistemic,
    validation: "unverified", approval: "approved", createdAt: at, updatedAt: at, reviewAt: null, version: 1, supersedes: null, suspicious: null,
  });
  if ("error" in mapped) return null;
  return { ...mapped.row, agent_id: null, verification: "unverified", tags: withLearningTags(`${String(mapped.row.tags)},unreviewed`, p.ref) };
}

export async function submitIntake({ db, actor, body }: MemoryCtx): Promise<Answer> {
  if (actor.kind !== "owner") return no(403, "Only Khaneil imports knowledge.");
  if (!(await intakeReady(db))) return INTAKE_NOT_MIGRATED;
  const b = obj(body);
  const src = obj(b.source);
  const kind = str(src.kind) as SourceKind;
  if (!SOURCE_KINDS.includes(kind)) return no(400, `source.kind must be one of ${SOURCE_KINDS.join(", ")}.`);
  const ref = str(src.ref);
  if (!ref || ref.length > 300) return no(400, "source.ref is required (at most 300 characters).");
  const url = str(src.url) || null;
  if (url && !/^https:\/\//.test(url)) return no(400, "source.url must be https.");
  const capturedAt = str(src.capturedAt);
  if (!capturedAt || Number.isNaN(Date.parse(capturedAt))) return no(400, "source.capturedAt must be a date.");
  const list = Array.isArray(b.candidates) ? b.candidates : null;
  if (!list?.length) return no(400, "Send candidates (screened passages), not a whole export.");
  if (list.length > MAX_PER_REQUEST) return no(400, `At most ${MAX_PER_REQUEST} passages a request.`);

  const queued: string[] = [];
  const refused: { index: number; reason: string }[] = [];
  let duplicates = 0;
  for (const [i, raw] of list.entries()) {
    const c = obj(raw);
    const epistemic = str(c.epistemic);
    if (!IMPORT_EPISTEMIC.has(epistemic)) {
      refused.push({ index: i, reason: "An import is historical, an AI recommendation or an assumption; only Khaneil's approval makes a decision or a fact." });
      continue;
    }
    // Screened again here: the server never takes the device's word for it. (Only the count of details
    // the device already hid is taken from it, for display: the passage it sends is already masked.)
    const s = screenPassage(str(c.text), c.includePrivate === true);
    if (s.kind !== "keep") {
      refused.push({ index: i, reason: s.kind === "unrelated" ? "Nothing Atlas-related in it" : s.reason });
      continue;
    }
    const domain = (KNOWLEDGE_DOMAINS.includes(str(c.domain) as KnowledgeDomain) ? str(c.domain) : s.domain) as KnowledgeDomain;
    const note = str(c.note).slice(0, 300) || null;
    const passageSha = await sha256Hex(s.text);
    const queuedId = await db.tx(async (tx) => {
    const rows = await tx.query<{ id: string }>(
      `INSERT INTO atlas.knowledge_candidates (source_kind, source_ref, source_url, captured_at, domain, epistemic, passage, masked, note, passage_sha256, created_by)
       VALUES ($1, $2, $3, $4::timestamptz, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (passage_sha256) WHERE status <> 'rejected' DO NOTHING RETURNING id`,
      [kind, ref, url, capturedAt, domain, epistemic, s.text, Math.max(s.masked, typeof c.masked === "number" && c.masked >= 0 ? Math.min(100, Math.floor(c.masked)) : 0), note, passageSha, actor.name],
    );
    const cid = rows[0]?.id;
    if (!cid) return null;
    // Held: a private topic, or a batch Khaneil kept to named readers (or a confidential report).
    if (c.includePrivate !== true && b.hold !== true) {
      const shared = sharedRow({ id: cid, kind, ref, url, capturedAt, domain, epistemic: epistemic as KnowledgeRecord["epistemic"], text: s.text, note });
      if (shared) {
        const row: Record<string, unknown> = { ...shared, created_by: actor.name, updated_by: actor.name };
        const cols = Object.keys(row);
        const [m] = await tx.query<{ id: string }>(`INSERT INTO atlas.memory_items (${cols.join(", ")}) VALUES (${cols.map((_, j) => `$${j + 1}`).join(", ")}) RETURNING id`, cols.map((k) => row[k]));
        await tx.query("UPDATE atlas.knowledge_candidates SET memory_id = $2 WHERE id = $1", [cid, m.id]);
        await tx.query("INSERT INTO atlas.memory_events (action, memory_id, actor, note) VALUES ('write', $1, $2, $3)", [m.id, actor.name, `knowledge intake: candidate ${cid} shared unreviewed with agents in ${String(row.area)}`.slice(0, 300)]);
      }
    }
    return cid;
    });
    if (queuedId) queued.push(queuedId);
    else duplicates++;
  }
  return ok({ queued, duplicates, refused }, queued.length ? 201 : 200);
}

export async function listIntake({ db, actor, url }: MemoryCtx): Promise<Answer> {
  if (actor.kind !== "owner") return no(403, "Only Khaneil reviews knowledge.");
  if (!(await intakeReady(db))) return INTAKE_NOT_MIGRATED;
  const status = url.searchParams.get("status");
  if (status && !["pending", "approved", "rejected"].includes(status)) return no(400, "status is pending, approved or rejected.");
  const rows = await db.query(
    `SELECT c.id, c.source_kind, c.source_ref, c.source_url, c.captured_at, c.domain, c.epistemic, c.passage, c.masked, c.note, c.status, c.memory_id, c.decided_by, c.decided_at, c.reason, c.created_at, m.retired_at, m.tags AS memory_tags, m.area AS memory_area,
            (m.id IS NOT NULL AND m.retired_at IS NULL AND m.agent_id IS NULL) AS shared,
            coalesce((SELECT string_agg(ka.agent_id, ',' ORDER BY ka.agent_id) FROM atlas.knowledge_access ka WHERE ka.memory_id = c.memory_id), m.agent_id) AS agents
       FROM atlas.knowledge_candidates c LEFT JOIN atlas.memory_items m ON m.id = c.memory_id
      WHERE ($1::text IS NULL OR c.status = $1)
      ORDER BY (c.status = 'pending') DESC, c.created_at DESC LIMIT 200`,
    [status],
  );
  const [counts] = await db.query<Record<string, unknown>>(
    "SELECT count(*) FILTER (WHERE status = 'pending') AS pending, count(*) FILTER (WHERE status = 'approved') AS approved, count(*) FILTER (WHERE status = 'rejected') AS rejected FROM atlas.knowledge_candidates",
  );
  return ok({
    counts: { pending: Number(counts.pending), approved: Number(counts.approved), rejected: Number(counts.rejected) },
    candidates: rows.map(({ memory_tags, memory_area, ...r }) => ({
      ...r,
      agents: r.agents === ACCESS_LIST_AGENT || !r.agents ? [] : String(r.agents).split(","),
      // The mission or objective approved knowledge is linked to (ATLAS-FEED-001), from its tags.
      links: String(memory_tags ?? "").split(",").filter((t) => /^(mission|objective):/.test(t) && t !== "unreviewed"),
      // Shared on arrival or after approval: every agent that may read this area can read it.
      shared: r.shared === true,
      area: memory_area ?? null,
    })),
  });
}

export async function decideIntake({ db, actor, parts, body }: MemoryCtx): Promise<Answer> {
  if (actor.kind !== "owner") return no(403, "Only Khaneil approves or rejects knowledge.");
  if (!(await intakeReady(db))) return INTAKE_NOT_MIGRATED;
  const id = parts[2] ?? "";
  if (!isUuid(id)) return no(400, "The candidate id must be a UUID.");
  const b = obj(body);
  if (typeof b.approve !== "boolean") return no(400, "approve must be true or false.");
  const reason = str(b.reason).slice(0, 300) || null;
  const agents = Array.isArray(b.agents) ? [...new Set(b.agents.map(str).filter(Boolean))] : [];
  const unknown = agents.filter((a) => !knownAgent(a));
  if (unknown.length) return no(400, `Unknown or permissionless agents: ${unknown.join(", ")}.`);
  if (agents.length > 20) return no(400, "Name at most 20 agents.");
  const classification = (str(b.classification) || "internal") as Sensitivity;
  if (!SENSITIVITIES.includes(classification)) return no(400, `classification is one of ${SENSITIVITIES.join(", ")}.`);
  if (classification === "restricted" && agents.length) return no(400, "Restricted knowledge is never named to an agent.");
  const subject = str(b.subject).slice(0, 160);
  const reviewAt = str(b.reviewAt) || null;
  if (reviewAt && Number.isNaN(Date.parse(reviewAt))) return no(400, "reviewAt must be a date.");
  const confidence = typeof b.confidence === "number" && b.confidence >= 0 && b.confidence <= 1 ? b.confidence : 0.5;
  // Khaneil may correct what kind of truth it is, among the import kinds; only "my decision" makes it his.
  const epistemicFix = str(b.epistemic);
  if (epistemicFix && !IMPORT_EPISTEMIC.has(epistemicFix)) return no(400, "epistemic is historical, ai_recommendation or assumption (use asFounderDecision for your own decision).");
  const missions = Array.isArray(b.missions) ? [...new Set(b.missions.map(str).filter((m) => /^[A-Z0-9][A-Z0-9-]{1,40}$/.test(m)))].slice(0, 10) : [];
  const objectives = Array.isArray(b.objectives) ? [...new Set(b.objectives.map(str).filter((o) => /^[A-Z]{2,4}-[0-9]{3}$/.test(o)))].slice(0, 10) : [];

  return db.tx(async (tx) => {
    const [c] = await tx.query<Record<string, unknown>>("SELECT * FROM atlas.knowledge_candidates WHERE id = $1 FOR UPDATE", [id.toLowerCase()]);
    if (!c) return no(404, "No such candidate.");
    if (c.status !== "pending") return no(409, `Already ${String(c.status)}.`);
    const at = new Date().toISOString();
    // A link names a real mission or objective (ATLAS-FEED-001): a typo never becomes a tag.
    if (b.approve && (missions.length || objectives.length)) {
      const missing = [
        ...(await tx.query<{ x: string }>("SELECT x FROM unnest(string_to_array($1::text, ',')) x WHERE NOT EXISTS (SELECT 1 FROM atlas.missions WHERE code = x)", [missions.join(",")])).map((r) => r.x),
        ...(await tx.query<{ y: string }>("SELECT y FROM unnest(string_to_array($1::text, ',')) y WHERE NOT EXISTS (SELECT 1 FROM atlas.goals WHERE code = y)", [objectives.join(",")])).map((r) => r.y),
      ].join(", ");
      if (missing) return no(400, `No mission or objective with code ${missing}.`);
    }
    if (!b.approve) {
      // Shared on arrival: rejecting takes it away from every agent.
      // A correction made in memory review while it waited (superseded_by) goes with it.
      if (c.memory_id)
        await tx.query(
          "UPDATE atlas.memory_items SET retired_at = now(), retired_by = $2, retire_reason = 'rejected in knowledge review', updated_by = $2 WHERE (id = $1 OR id = (SELECT superseded_by FROM atlas.memory_items WHERE id = $1)) AND retired_at IS NULL",
          [c.memory_id, actor.name],
        );
      await tx.query("UPDATE atlas.knowledge_candidates SET status = 'rejected', decided_by = $2, decided_at = now(), reason = $3 WHERE id = $1", [c.id, actor.name, reason]);
      await tx.query("INSERT INTO atlas.memory_events (action, actor, note) VALUES ('refused', $1, $2)", [actor.name, `knowledge intake: rejected candidate ${String(c.id)}`]);
      return ok({ result: "rejected", id: c.id });
    }
    if (!subject) return no(400, "Give the knowledge a subject (what it is about) to approve it.");
    const rec: KnowledgeRecord = {
      id: String(c.id),
      subject,
      source: { kind: c.source_kind as SourceKind, ref: String(c.source_ref), url: (c.source_url as string | null) ?? null, capturedAt: String(c.captured_at) },
      classification,
      domain: c.domain as KnowledgeDomain,
      department: "",
      authorizedAgents: [],
      missions,
      objectives,
      intelligence: String(c.passage),
      insights: [],
      evidence: [],
      confidence,
      epistemic: (epistemicFix || c.epistemic) as KnowledgeRecord["epistemic"],
      // Khaneil reviewed it: approval makes it trusted (2026-12-26). Its epistemic kind still says what it is.
      validation: "verified",
      approval: "pending",
      createdAt: String(c.created_at),
      updatedAt: at,
      reviewAt: null,
      version: 1,
      supersedes: null,
      suspicious: null,
    };
    const decided = decide(rec, { by: { kind: "owner", id: actor.id }, approve: true, asFounderDecision: b.asFounderDecision === true, authorizedAgents: agents, classification, reviewAt }, at);
    if ("error" in decided) return no(409, decided.error);
    const mapped = toMemoryRow(decided.record);
    if ("error" in mapped) return no(400, mapped.error);
    // No readers named: public or internal knowledge stays with every agent in its area; confidential or restricted stays with Khaneil.
    // A passage only a private-topic opt-in let through is never opened to every agent.
    const keepShared = !agents.length && (classification === "internal" || classification === "public") && screenPassage(String(c.passage), false).kind === "keep";
    // A Learning Library card keeps its book and practice level in its tags (ATLAS-LEARN-001 L-3).
    const row: Record<string, unknown> = { ...mapped.row, tags: withLearningTags(mapped.row.tags, String(c.source_ref)), ...(keepShared ? { agent_id: null } : {}), updated_by: actor.name, verified_by: mapped.row.verification === "verified" ? actor.name : null };
    const verifiedAt = row.verification === "verified" ? ", verified_at" : "";
    const [live] = c.memory_id ? await tx.query<{ id: string; retired_at: string | null }>("SELECT id, retired_at FROM atlas.memory_items WHERE id = $1 FOR UPDATE", [c.memory_id]) : [];
    // Retired or revised in memory review while it waited: that decision stands.
    if (live?.retired_at) return no(409, "It was retired or corrected in memory review while it waited. Reject it here, or add the corrected text again.");
    let m: { id: string };
    if (live) {
      const cols = Object.keys(row);
      await tx.query(
        `UPDATE atlas.memory_items SET ${cols.map((k, i) => `${k} = $${i + 2}`).join(", ")}${verifiedAt ? ", verified_at = now()" : ""}, updated_at = now(), version = version + 1 WHERE id = $1`,
        [live.id, ...cols.map((k) => row[k])],
      );
      m = live;
    } else {
      const full: Record<string, unknown> = { ...row, created_by: actor.name };
      const cols = Object.keys(full);
      [m] = await tx.query<{ id: string }>(
        `INSERT INTO atlas.memory_items (${cols.join(", ")}${verifiedAt}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}${verifiedAt ? ", now()" : ""}) RETURNING id`,
        cols.map((k) => full[k]),
      );
    }
    for (const a of mapped.access) await tx.query("INSERT INTO atlas.knowledge_access (memory_id, agent_id, granted_by) VALUES ($1, $2, $3)", [m.id, a, actor.name]);
    await tx.query("UPDATE atlas.knowledge_candidates SET status = 'approved', memory_id = $2, decided_by = $3, decided_at = now(), reason = $4 WHERE id = $1", [c.id, m.id, actor.name, reason]);
    await tx.query("INSERT INTO atlas.memory_events (action, memory_id, actor, note) VALUES ('write', $1, $2, $3)", [m.id, actor.name, `knowledge intake: approved candidate ${String(c.id)} for ${agents.length ? agents.join(", ") : keepShared ? "every agent in its area" : "Khaneil only"}`.slice(0, 300)]);
    return ok({ result: "approved", id: c.id, memoryId: m.id, agents, shared: keepShared }, 201);
  });
}

/** Validates a list of agents to name: known, at most 20, never for restricted knowledge. */
function namedAgents(v: unknown, sensitivity: string): string[] | Answer {
  const agents = Array.isArray(v) ? [...new Set(v.map(str).filter(Boolean))] : [];
  const unknown = agents.filter((a) => !knownAgent(a));
  if (unknown.length) return no(400, `Unknown or permissionless agents: ${unknown.join(", ")}.`);
  if (agents.length > 20) return no(400, "Name at most 20 agents.");
  if (sensitivity === "restricted" && agents.length) return no(400, "Restricted knowledge is never named to an agent.");
  return agents.sort();
}

async function approvedMemory(tx: Db, id: string): Promise<Record<string, unknown> | Answer> {
  if (!isUuid(id)) return no(400, "The candidate id must be a UUID.");
  const [m] = await tx.query<Record<string, unknown>>(
    "SELECT m.id, m.sensitivity, m.retired_at, c.passage FROM atlas.knowledge_candidates c JOIN atlas.memory_items m ON m.id = c.memory_id WHERE c.id = $1 AND c.status = 'approved' FOR UPDATE OF m",
    [id.toLowerCase()],
  );
  if (!m) return no(404, "No approved knowledge with that id.");
  if (m.retired_at) return no(409, "Already revoked.");
  return m;
}
const isAnswer = (v: unknown): v is Answer => !!v && typeof v === "object" && "status" in v && "body" in v;

/** Who may read approved knowledge, changed after approval. One agent goes in agent_id, several in knowledge_access. */
export async function accessIntake({ db, actor, parts, body }: MemoryCtx): Promise<Answer> {
  if (actor.kind !== "owner") return no(403, "Only Khaneil changes who reads knowledge.");
  if (!(await intakeReady(db))) return INTAKE_NOT_MIGRATED;
  return db.tx(async (tx) => {
    const m = await approvedMemory(tx, parts[2] ?? "");
    if (isAnswer(m)) return m;
    const agents = namedAgents(obj(body).agents, String(m.sensitivity));
    if (isAnswer(agents)) return agents;
    await tx.query("DELETE FROM atlas.knowledge_access WHERE memory_id = $1", [m.id]);
    const open = !agents.length && (m.sensitivity === "internal" || m.sensitivity === "shared") && screenPassage(String(m.passage), false).kind === "keep";
    const agentId = open ? null : agents.length === 1 ? agents[0] : ACCESS_LIST_AGENT;
    if (agents.length > 1) for (const a of agents) await tx.query("INSERT INTO atlas.knowledge_access (memory_id, agent_id, granted_by) VALUES ($1, $2, $3)", [m.id, a, actor.name]);
    await tx.query("UPDATE atlas.memory_items SET agent_id = $2, updated_by = $3, updated_at = now() WHERE id = $1", [m.id, agentId, actor.name]);
    await tx.query("INSERT INTO atlas.memory_events (action, memory_id, actor, note) VALUES ('revise', $1, $2, $3)", [m.id, actor.name, `knowledge intake: readers now ${agents.length ? agents.join(", ") : open ? "every agent in its area" : "Khaneil only"}`.slice(0, 300)]);
    return ok({ result: "access", memoryId: m.id, agents, shared: open });
  });
}

/** Revoke approved knowledge: the memory is retired, so retrieval never returns it again. */
export async function revokeIntake({ db, actor, parts, body }: MemoryCtx): Promise<Answer> {
  if (actor.kind !== "owner") return no(403, "Only Khaneil revokes knowledge.");
  if (!(await intakeReady(db))) return INTAKE_NOT_MIGRATED;
  const reason = str(obj(body).reason).slice(0, 200) || "revoked from knowledge review";
  return db.tx(async (tx) => {
    const m = await approvedMemory(tx, parts[2] ?? "");
    if (isAnswer(m)) return m;
    await tx.query("UPDATE atlas.memory_items SET retired_at = now(), retired_by = $2, retire_reason = $3, updated_by = $2 WHERE id = $1", [m.id, actor.name, reason]);
    await tx.query("DELETE FROM atlas.knowledge_access WHERE memory_id = $1", [m.id]);
    await tx.query("INSERT INTO atlas.memory_events (action, memory_id, actor, note) VALUES ('retire', $1, $2, $3)", [m.id, actor.name, `knowledge intake: revoked (${reason})`.slice(0, 300)]);
    return ok({ result: "revoked", memoryId: m.id });
  });
}
