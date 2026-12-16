import { screenUntrusted } from "./governance";
import type { MissionMessage } from "./protocol";
import { functionTag } from "../organization/staff";

const tagsOf = (base: string, agentId: string) => [base, functionTag(agentId)].filter(Boolean).join(",");

// Shared organizational knowledge. Atlas already has one knowledge store with provenance,
// verification and retention: atlas.memory_items (db/migrations/0003_agent_memory.sql). Missions
// write into it (migration 0005 adds mission_id) instead of a competing table. The rules:
//
// - Agents write only 'operational' items, always 'unverified'. Only Khaneil verifies.
// - Every item records where it came from (mission, task, attempt, agent, evidence link).
// - Dry runs, suspicious text and results without evidence never become knowledge.
// - Only verified, unretired, unsuspicious items are authoritative; the rest is shown as a lead,
//   never handed to an agent as fact.

export interface KnowledgeDraft {
  category: "operational";
  kind: "fact" | "lesson";
  title: string;
  content: string;
  tags: string;
  area: "business" | "projects";
  agentId: string;
  sourceKind: "task";
  sourceRef: string;
  sourceUrl: string | null;
  verification: "unverified";
  origin: "agent";
  createdBy: string;
  missionId: string;
  taskKey: string;
}

export function knowledgeFromReport(
  m: MissionMessage,
  ctx: {
    missionId: string;
    taskKey: string;
    work: string;
    attempt: number;
    dryRun: boolean;
  },
): { ok: true; drafts: KnowledgeDraft[] } | { ok: false; reason: string } {
  if (ctx.dryRun || m.dry_run)
    return {
      ok: false,
      reason: "Dry-run output never becomes organizational knowledge.",
    };
  if (
    m.message_type !== "completion_report" &&
    m.message_type !== "research_findings"
  )
    return {
      ok: false,
      reason:
        "Only completion reports and research findings propose knowledge.",
    };
  const screen = screenUntrusted([m.summary, ...m.findings].join("\n"));
  if (screen.suspicious)
    return {
      ok: false,
      reason: `Held back: the text ${screen.reasons.join("; ")}.`,
    };
  const url = m.evidence_refs.find((e) => e.kind === "url")?.ref ?? null;
  if (!m.evidence_refs.length)
    return {
      ok: false,
      reason: "No evidence references, so nothing to verify later.",
    };
  const drafts = m.findings.slice(0, 5).map((f, i) => ({
    category: "operational" as const,
    kind: "fact" as const,
    title: `${ctx.work}: finding ${i + 1}`.slice(0, 160),
    content: f.slice(0, 2000),
    tags: tagsOf(`mission,${ctx.work}`, m.source_agent),
    area: (ctx.work.startsWith("engineering") || ctx.work.startsWith("review")
      ? "projects"
      : "business") as "business" | "projects",
    agentId: m.source_agent,
    sourceKind: "task" as const,
    sourceRef:
      `mission:${ctx.missionId}/task:${ctx.taskKey}/attempt:${ctx.attempt}`.slice(
        0,
        500,
      ),
    sourceUrl: url && /^https:\/\//.test(url) ? url.slice(0, 2000) : null,
    verification: "unverified" as const,
    origin: "agent" as const,
    createdBy: m.source_agent,
    missionId: ctx.missionId,
    taskKey: ctx.taskKey,
  }));
  return drafts.length
    ? { ok: true, drafts }
    : { ok: false, reason: "The report has no findings." };
}

export interface StoredKnowledge {
  verification: "unverified" | "verified" | "disputed";
  verifiedBy: string | null;
  suspicious: string | null;
  retiredAt: string | null;
  expiresAt: string | null;
}

/** May agents rely on this item as organizational knowledge? */
export function isAuthoritative(k: StoredKnowledge, now: number): boolean {
  if (k.verification !== "verified" || !k.verifiedBy) return false;
  if (k.suspicious || k.retiredAt) return false;
  if (k.expiresAt && Date.parse(k.expiresAt) <= now) return false;
  return true;
}

/** A failed task's lesson, unverified until Khaneil looks at it. */
export function lessonFromFailure(ctx: {
  missionId: string;
  taskKey: string;
  work: string;
  agentId: string;
  attempt: number;
  error: string;
}): KnowledgeDraft {
  return {
    category: "operational",
    kind: "lesson",
    title: `${ctx.work} failed (attempt ${ctx.attempt})`.slice(0, 160),
    content: ctx.error.slice(0, 2000),
    tags: tagsOf(`mission,failure,${ctx.work}`, ctx.agentId),
    area: "projects",
    agentId: ctx.agentId,
    sourceKind: "task",
    sourceRef: `mission:${ctx.missionId}/task:${ctx.taskKey}/attempt:${ctx.attempt}`,
    sourceUrl: null,
    verification: "unverified",
    origin: "agent",
    createdBy: ctx.agentId,
    missionId: ctx.missionId,
    taskKey: ctx.taskKey,
  };
}
