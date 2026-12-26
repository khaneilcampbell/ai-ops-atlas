import { announceChange } from "../entities/changes";
import { ownerPost, readForApp } from "../data/client";
import { isHostedWeb, isTauri } from "../lib/env";
import { dayKey } from "../lib/timezone";
import { AGENT_GRANTS, MEMORY_GRANTS } from "../intelligence/capabilities";
import { ACCESS_LIST_AGENT, type EpistemicKind, type KnowledgeDomain, type SourceKind } from "../intelligence/knowledgeIntake";

// Knowledge review in the Library (Intelligence Evolution Phase 2, layout A "Journey queue", Khaneil
// 2026-12-15). Reads and decides through the owner-only data routes in server/memory/intake.ts:
// GET /api/data/memory/intake and POST /api/data/memory/intake/<id>/decide. The web page only: the
// Mac app's database route is read-only, so the Mac shows where to review instead.

export type IntakeStatus = "pending" | "approved" | "rejected";

export interface KnowledgeCandidate {
  id: string;
  source_kind: SourceKind;
  source_ref: string;
  source_url: string | null;
  captured_at: string;
  domain: KnowledgeDomain;
  epistemic: EpistemicKind;
  passage: string;
  masked: number;
  note: string | null;
  status: IntakeStatus;
  memory_id: string | null;
  decided_by: string | null;
  decided_at: string | null;
  reason: string | null;
  created_at: string;
  /** Set when the approved knowledge was revoked. */
  retired_at?: string | null;
  agents: string[];
  /** mission:<code> and objective:<code> tags of approved knowledge (older answers leave it out). */
  links?: string[];
  /** Readable by every agent allowed its area: shared on arrival (unreviewed) or approved with no readers named. */
  shared?: boolean;
  /** The memory area agents need to read it (business, projects, ...), once it is in memory. */
  area?: string | null;
}

export interface IntakeList {
  counts: Record<IntakeStatus, number>;
  candidates: KnowledgeCandidate[];
}

export type IntakeState = { state: "loading" } | { state: "off"; message: string } | { state: "not-migrated"; message: string } | { state: "error"; message: string } | { state: "ready"; value: IntakeList };

export const DOMAIN_LABEL: Record<KnowledgeDomain, string> = {
  founder_vision: "Founder vision", atlas_strategy: "Atlas strategy", org_structure: "Organization", benjaire_strategy: "Benjaire strategy",
  commercial: "Commercial", product: "Product", marketing: "Marketing", professional_development: "Career",
  technical_architecture: "Technical", engineering_decisions: "Engineering", agent_knowledge: "Agent knowledge", policies: "Policies",
  security: "Security", decision_history: "Decision history", operational_lessons: "Lessons",
};

export const EPISTEMIC_LABEL: Record<EpistemicKind, string> = {
  verified_fact: "Verified fact", founder_decision: "Your decision", ai_recommendation: "AI suggestion", assumption: "Assumption", historical: "Historical", outdated: "Outdated",
};

export const SOURCE_LABEL: Record<SourceKind, string> = {
  chatgpt_export: "ChatGPT export", claude_chat_export: "Claude chat export", claude_code_summary: "Claude Code summary", claude_duet_output: "Claude Duet",
  agent_report: "Agent report", document: "Document", benjaire_data: "Benjaire data", founder_objective: "Your objective", github: "GitHub",
  external_research: "Research", decision_history: "Decision history",
};

/** Agents knowledge may be named to: the ones with Atlas permissions on record (the server checks the same). */
export const canBeNamed = (id: string): boolean => id !== ACCESS_LIST_AGENT && !!(AGENT_GRANTS[id] || MEMORY_GRANTS[id]);

const BUSINESS = ["market-research", "benjaire-product-lab", "commerce-operations-manager", "benjaire-ops-monitor"];
const ENGINEERING = ["development-hub-lead", "atlas-release-manager", "documentation-lead"];
const SUGGEST: Record<KnowledgeDomain, string[]> = {
  founder_vision: ["atlas-executive"], atlas_strategy: ["atlas-executive", "documentation-lead"], org_structure: ["atlas-executive", "agent-operations-lead"],
  benjaire_strategy: ["atlas-executive", ...BUSINESS], commercial: BUSINESS, product: ["benjaire-product-lab", "commerce-operations-manager", "market-research"],
  marketing: ["market-research", "benjaire-product-lab"], professional_development: ["career-studio-lead", "development-hub-lead"],
  technical_architecture: ENGINEERING, engineering_decisions: ENGINEERING, agent_knowledge: ["agent-operations-lead", "documentation-lead"],
  policies: ["atlas-executive", "documentation-lead"], security: ["atlas-health-monitor"], decision_history: ["atlas-executive"], operational_lessons: ["documentation-lead"],
};

/**
 * Agents offered as chips for a passage. Suggested from the topic, never pre-selected: nothing reaches
 * an agent until Khaneil ticks it, and approving with none keeps the knowledge his alone.
 */
export const suggestedAgents = (domain: KnowledgeDomain): string[] => (SUGGEST[domain] ?? []).filter(canBeNamed).slice(0, 4);

/** The three plain answers at the top: waiting, approved, and how many agents can read any of it (or how much is open to every agent). */
export function intakeAnswers(list: IntakeList): { waiting: number; approved: number; readers: number; shared: number } {
  const readers = new Set(list.candidates.filter((c) => c.status === "approved").flatMap((c) => c.agents));
  const shared = list.candidates.filter((c) => c.shared && !c.retired_at).length;
  return { waiting: list.counts.pending, approved: list.counts.approved, readers: readers.size, shared };
}

async function answerOf(r: Response): Promise<{ message?: string } & Record<string, unknown>> {
  return ((await r.json().catch(() => null)) as ({ message?: string } & Record<string, unknown>) | null) ?? {};
}

/** The whole queue (the site returns up to 200, waiting first), so the answers and tabs agree. */
export async function fetchIntake(fetcher: typeof fetch = fetch, app = isTauri(), ask?: (command: string, args?: Record<string, unknown>) => Promise<unknown>): Promise<IntakeState> {
  if (app) {
    const r = await readForApp<IntakeList>("memory/intake", ask);
    if (r.state === "ready") return r;
    return r.state === "error" && /0020/.test(r.message) ? { state: "not-migrated", message: "Knowledge review turns on once the database update 0020 is applied. Nothing has been imported yet." } : r;
  }
  if (!isHostedWeb()) return { state: "off", message: "Knowledge review shows on the hosted Atlas page and in the Mac app." };
  try {
    const r = await fetcher("/api/data/memory/intake", { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000) });
    const body = await answerOf(r);
    if (r.status === 503) return /0020/.test(body.message ?? "") ? { state: "not-migrated", message: "Knowledge review turns on once the database update 0020 is applied. Nothing has been imported yet." } : { state: "off", message: body.message ?? "The database isn't reachable." };
    if (!r.ok) return { state: "error", message: body.message ?? `The site answered ${r.status}.` };
    return { state: "ready", value: body as unknown as IntakeList };
  } catch (e) {
    return { state: "error", message: e instanceof Error && e.name === "TimeoutError" ? "The site didn't answer within 15 seconds." : e instanceof Error ? e.message : String(e) };
  }
}

export interface IntakeDecision {
  approve: boolean;
  subject?: string;
  agents?: string[];
  asFounderDecision?: boolean;
  reason?: string;
  /** Corrected truth type, among the import kinds. */
  epistemic?: "historical" | "ai_recommendation" | "assumption";
  classification?: "public" | "internal" | "restricted";
  confidence?: number;
  /** YYYY-MM-DD. */
  reviewAt?: string;
  /** Mission codes (ATLAS-008) and objective codes (BJR-001) the knowledge is linked to. */
  missions?: string[];
  objectives?: string[];
}

/** Every agent knowledge can be named to, for the Add agent list. */
export const nameableAgents = (): string[] => [...new Set([...Object.keys(AGENT_GRANTS), ...Object.keys(MEMORY_GRANTS)])].filter(canBeNamed).sort();

/** Review again in six months unless Khaneil picks a date. */
export const defaultReviewDate = (now = Date.now()): string => dayKey(now + 182 * 86_400_000);

/** Approve or reject one passage. The key makes a double click count once. */
export async function decideIntake(id: string, d: IntakeDecision, fetcher: typeof fetch = fetch): Promise<{ ok: boolean; message: string }> {
  const r = await ownerPost(`/api/data/memory/intake/${encodeURIComponent(id)}/decide`, `memory/intake/${id}/decide`, d, `intake-${id}-${d.approve ? "approve" : "reject"}`, d.approve ? "approve knowledge for agents" : "reject a knowledge passage", fetcher);
  if (!r.ok) return { ok: false, message: r.body.message ?? `The site answered ${r.status}.` };
  announceChange(["memory"]);
  const named = d.agents?.length ?? 0;
  const open = (r.body as { shared?: boolean }).shared === true;
  return { ok: true, message: !d.approve ? "Rejected. No agent reads it now." : named ? `Approved for ${named} agent${named === 1 ? "" : "s"}.` : open ? "Approved for every agent in its area." : "Approved, for you only." };
}

/** A short subject from the passage's first words, which Khaneil can edit before approving. */
export const subjectOf = (passage: string): string => {
  const first = passage.split(/(?<=[.!?])\s/)[0] ?? passage;
  return (first.length > 80 ? `${first.slice(0, 77).replace(/\s+\S*$/, "")}…` : first).replace(/[.!?]$/, "");
};

async function post(path: string, body: unknown, key: string, fetcher: typeof fetch, reason = "change knowledge review"): Promise<{ ok: boolean; message: string; body: Record<string, unknown> }> {
  const r = await ownerPost(path, path.replace(/^\/api\/data\//, ""), body, key, reason, fetcher, undefined, undefined, 30_000);
  return { ok: r.ok, message: r.body.message ?? (r.ok ? "Done." : `The site answered ${r.status}.`), body: r.body };
}

/** Change who may read approved knowledge. An empty list opens it to every agent in its area (Khaneil only when confidential). */
export async function setReaders(id: string, agents: string[], fetcher: typeof fetch = fetch): Promise<{ ok: boolean; message: string }> {
  const r = await post(`/api/data/memory/intake/${encodeURIComponent(id)}/access`, { agents }, `intake-access-${id}-${[...agents].sort().join(",")}`, fetcher);
  if (r.ok) announceChange(["memory"]);
  return { ok: r.ok, message: r.ok ? (agents.length ? `Readers updated: ${agents.length}.` : r.body.shared === true ? "Now readable by every agent in its area." : "Now readable by you only.") : r.message };
}

/** Revoke approved knowledge: no agent reads it again. */
export async function revokeKnowledge(id: string, reason: string, fetcher: typeof fetch = fetch): Promise<{ ok: boolean; message: string }> {
  const r = await post(`/api/data/memory/intake/${encodeURIComponent(id)}/revoke`, { reason }, `intake-revoke-${id}`, fetcher);
  if (r.ok) announceChange(["memory"]);
  return { ok: r.ok, message: r.ok ? "Revoked. No agent reads it now." : r.message };
}

/** Send one conversation's picked passages for review. */
export async function sendForReview(body: unknown, key: string, fetcher: typeof fetch = fetch): Promise<{ ok: boolean; message: string; queued: number; duplicates: number; refused: number; ids: string[] }> {
  const r = await post("/api/data/memory/intake", body, key, fetcher);
  const ids = Array.isArray(r.body.queued) ? r.body.queued.map(String) : [];
  const queued = ids.length;
  const duplicates = Number(r.body.duplicates ?? 0);
  const refused = Array.isArray(r.body.refused) ? r.body.refused.length : 0;
  if (r.ok) announceChange(["memory"]);
  return { ok: r.ok, message: r.ok ? `${queued} sent for review${duplicates ? `, ${duplicates} already there` : ""}${refused ? `, ${refused} refused on the server` : ""}.` : r.message, queued, duplicates, refused, ids };
}
