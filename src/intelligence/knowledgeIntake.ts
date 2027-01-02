import type { Sensitivity } from "../registry/types";
import type { Area } from "../data/records";
import { clean, injectionIn, isHttps, secretIn } from "./guard";
import { sensitivityRank } from "./resources";

// Intelligence Gateway: the knowledge record contract and local intake (Intelligence Evolution,
// Phase 1, 2026-12-15).
//
// Lifecycle: Source -> Local processing -> Classification -> Sensitive data removal -> Knowledge
// extraction -> Validation -> Founder approval -> Storage -> Authorized agent retrieval.
// planIntake covers the first five steps and runs on the device: it is pure, never calls a model or
// the network, and only proposes candidates. Nothing is stored until Khaneil approves a candidate,
// and then it is stored as an atlas.memory_items row (migration 0003), the one store for agent
// knowledge: toMemoryRow maps a record onto it rather than adding a second knowledge table.
//
// Imported conversations are untrusted reference data. Passages that read like instructions are
// set aside, passages holding a secret are dropped (never redacted and kept), contact details are
// masked, and private life topics (health, family, personal money, legal) are excluded by default.
// A founder decision is never inferred from text: imported "we decided" lines arrive as historical
// claims for Khaneil to confirm.

export const KNOWLEDGE_DOMAINS = [
  "founder_vision", "atlas_strategy", "org_structure", "benjaire_strategy", "commercial", "product",
  "marketing", "professional_development", "technical_architecture", "engineering_decisions",
  "agent_knowledge", "policies", "security", "decision_history", "operational_lessons",
] as const;
export type KnowledgeDomain = (typeof KNOWLEDGE_DOMAINS)[number];

/** What kind of truth a record holds. Only Khaneil's approval makes a founder_decision. */
export const EPISTEMIC_KINDS = ["verified_fact", "founder_decision", "ai_recommendation", "assumption", "historical", "outdated"] as const;
export type EpistemicKind = (typeof EPISTEMIC_KINDS)[number];

export const SOURCE_KINDS = ["chatgpt_export", "claude_chat_export", "claude_code_summary", "claude_duet_output", "agent_report", "document", "benjaire_data", "founder_objective", "github", "external_research", "decision_history"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export type Approval = "pending" | "approved" | "rejected" | "revoked";

export interface KnowledgeRecord {
  id: string;
  /** One line naming what the record is about, for conflict detection ("product.price.NS-001"). */
  subject: string;
  source: { kind: SourceKind; ref: string; url: string | null; capturedAt: string };
  classification: Sensitivity;
  domain: KnowledgeDomain;
  department: string;
  /** Catalog agent ids that may retrieve it. Empty = no agent (deny by default). */
  authorizedAgents: readonly string[];
  missions: readonly string[];
  objectives: readonly string[];
  intelligence: string;
  insights: readonly string[];
  evidence: readonly { label: string; url: string | null }[];
  confidence: number;
  epistemic: EpistemicKind;
  validation: "unverified" | "verified" | "disputed";
  approval: Approval;
  createdAt: string;
  updatedAt: string;
  reviewAt: string | null;
  version: number;
  supersedes: string | null;
  /** Why intake set it aside for a person to look at, if it did. */
  suspicious: string | null;
}

export const DOMAIN_AREA: Record<KnowledgeDomain, Area> = {
  founder_vision: "projects", atlas_strategy: "projects", org_structure: "projects", benjaire_strategy: "business",
  commercial: "business", product: "business", marketing: "business", professional_development: "career",
  technical_architecture: "projects", engineering_decisions: "projects", agent_knowledge: "projects", policies: "projects",
  security: "projects", decision_history: "projects", operational_lessons: "projects",
};

const DOMAIN_DEPARTMENT: Record<KnowledgeDomain, string> = {
  founder_vision: "executive", atlas_strategy: "executive", org_structure: "executive", benjaire_strategy: "business_operations",
  commercial: "business_operations", product: "product", marketing: "marketing", professional_development: "career",
  technical_architecture: "engineering", engineering_decisions: "engineering", agent_knowledge: "knowledge", policies: "governance",
  security: "security", decision_history: "executive", operational_lessons: "knowledge",
};

/** Keyword rules, first match wins. Order puts the narrow domains first. */
const DOMAIN_RULES: [KnowledgeDomain, RegExp][] = [
  ["security", /\b(security|threat|vulnerab|incident response|least privilege|zero.trust|credential rotation|owasp)\b/i],
  ["engineering_decisions", /\b(we (chose|picked|switched to)|migrat(e|ion)|refactor|pull request|merge(d)?|ci pipeline|test suite)\b/i],
  ["technical_architecture", /\b(architecture|tauri|react|cloudflare|supabase|postgres|n8n|api|database|schema|gateway)\b/i],
  ["agent_knowledge", /\b(agent'?s? (role|skill|competenc)|system prompt|professional profile|autonomy level)\b/i],
  ["product", /\b(product|sku|listing|bundle|download|print|pricing tier|prototype)\b/i],
  ["marketing", /\b(marketing|audience|seo|social post|campaign|brand voice|instagram|tiktok)\b/i],
  ["commercial", /\b(revenue|sales|customers?|checkout|stripe|etsy|payhip|margin|profit)\b/i],
  ["benjaire_strategy", /\bbenjaire\b/i],
  ["professional_development", /\b(career|resume|interview|job (search|application)|certification|skill gap)\b/i],
  ["org_structure", /\b(department|org chart|reports to|team structure|building owner)\b/i],
  ["policies", /\b(policy|rule|standard|must always|never (merge|publish|spend))\b/i],
  ["atlas_strategy", /\b(atlas (goal|strategy|objective|roadmap)|mission control)\b/i],
  ["founder_vision", /\b(vision|life goal|long.term|purpose|mission statement)\b/i],
  ["operational_lessons", /\b(lesson|went wrong|root cause|post.?mortem|next time)\b/i],
];

/** Private life topics, excluded unless Khaneil opts a document in. */
const PRIVATE_RULES: [string, RegExp][] = [
  ["health", /\b(doctor|diagnos|medic(al|ation)|therap(y|ist)|symptom|prescription|hospital|mental health)\b/i],
  ["family and relationships", /\b(my (wife|husband|partner|girlfriend|boyfriend|mom|mother|dad|father|son|daughter|kids?)|divorce|dating)\b/i],
  ["personal money", /\b(my (bank|debt|loan|mortgage|salary|credit score|paycheck)|account number|routing number|tax return)\b/i],
  ["legal", /\b(lawsuit|attorney|court date|my lawyer|custody)\b/i],
  ["identity documents", /\b(passport|driver'?s licen[cs]e|social security)\b/i],
];

const PII: [RegExp, string][] = [
  [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[email]"],
  [/\b(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]?\d{3}[ .-]?\d{4}\b/g, "[phone]"],
  [/\b\d{3}-\d{2}-\d{4}\b/g, "[id number]"],
  [/\b(?:\d[ -]?){13,16}\b/g, "[card number]"],
];

export interface IntakeTurn {
  role: "founder" | "assistant" | "system" | "tool";
  text: string;
}

export interface IntakeSource {
  kind: SourceKind;
  ref: string;
  url?: string | null;
  capturedAt: string;
  /** A conversation as turns, or a document as one founder or system turn. */
  turns: readonly IntakeTurn[];
  /** Khaneil opted this source into private topics. Default false. */
  includePrivate?: boolean;
}

export interface IntakeCandidate {
  domain: KnowledgeDomain;
  area: Area;
  department: string;
  epistemic: EpistemicKind;
  text: string;
  /** Turn index it came from, for the provenance line. */
  turn: number;
  masked: number;
  note: string | null;
}

export interface IntakePlan {
  candidates: IntakeCandidate[];
  dropped: { turn: number; reason: string }[];
  /** Passages set aside because they read like instructions. Never followed, never stored as knowledge. */
  quarantined: { turn: number; reason: string }[];
  /** Turns with nothing Atlas-related and nothing that had to be removed. */
  unrelated: number;
}

/** At most this many candidates per source: intake is selective, never a full history import. */
export const MAX_CANDIDATES = 20;
export const MAX_PASSAGE = 1200;

const passages = (text: string) => text.split(/\n{2,}/).map((p) => p.trim()).filter((p) => p.length >= 20);

export type Screened =
  | { kind: "keep"; text: string; masked: number; domain: KnowledgeDomain }
  | { kind: "drop"; reason: string }
  | { kind: "quarantine"; reason: string }
  | { kind: "unrelated" };

/**
 * One passage through the safety steps, in order: secrets (dropped whole), private topics (dropped
 * unless opted in), instruction-like text (set aside), Atlas relevance, then contact details masked.
 * The device runs it on the export and the server runs it again on every candidate it is sent.
 */
export function screenPassage(raw: string, includePrivate = false): Screened {
  const secret = secretIn(raw);
  if (secret) return { kind: "drop", reason: `holds ${secret}` };
  const priv = PRIVATE_RULES.find(([, re]) => re.test(raw));
  if (priv && !includePrivate) return { kind: "drop", reason: `private topic (${priv[0]}), excluded by default` };
  const injected = injectionIn(raw);
  if (injected) return { kind: "quarantine", reason: injected };
  const domain = DOMAIN_RULES.find(([, re]) => re.test(raw))?.[0];
  if (!domain) return { kind: "unrelated" };
  let masked = 0;
  let text = clean(raw, MAX_PASSAGE);
  for (const [re, mask] of PII) text = text.replace(re, () => (masked++, mask));
  return { kind: "keep", text, masked, domain };
}

export function planIntake(src: IntakeSource): IntakePlan {
  const plan: IntakePlan = { candidates: [], dropped: [], quarantined: [], unrelated: 0 };
  src.turns.forEach((turn, i) => {
    // Tool output and system text are never knowledge on their own.
    if (turn.role === "system" || turn.role === "tool") {
      plan.dropped.push({ turn: i, reason: `${turn.role} text isn't knowledge` });
      return;
    }
    // "related" = the turn had something Atlas acted on (kept, dropped or set aside).
    let related = false;
    for (const raw of passages(turn.text)) {
      const screened = screenPassage(raw, !!src.includePrivate);
      if (screened.kind === "unrelated") continue;
      related = true;
      if (screened.kind === "drop") {
        plan.dropped.push({ turn: i, reason: screened.reason });
        continue;
      }
      if (screened.kind === "quarantine") {
        plan.quarantined.push({ turn: i, reason: screened.reason });
        continue;
      }
      if (plan.candidates.length >= MAX_CANDIDATES) {
        plan.dropped.push({ turn: i, reason: `over the ${MAX_CANDIDATES}-candidate limit for one source` });
        continue;
      }
      const claimsDecision = /\b(we decided|decision:|i decided|approved|final answer)\b/i.test(screened.text);
      plan.candidates.push({
        domain: screened.domain,
        area: DOMAIN_AREA[screened.domain],
        department: DOMAIN_DEPARTMENT[screened.domain],
        epistemic: turn.role === "assistant" ? "ai_recommendation" : "historical",
        text: screened.text,
        turn: i,
        masked: screened.masked,
        note: claimsDecision ? "Claims a decision: Khaneil confirms before it becomes a founder decision" : null,
      });
    }
    if (!related) plan.unrelated++;
  });
  return plan;
}

// ── Approval, storage mapping, retrieval ─────────────────────────────────────

export interface ApprovalInput {
  by: { kind: "owner" | "agent" | "system"; id: string };
  approve: boolean;
  /** Set only by Khaneil: the record states one of his decisions. */
  asFounderDecision?: boolean;
  authorizedAgents: readonly string[];
  classification: Sensitivity;
  reviewAt: string | null;
}

/** Only Khaneil approves knowledge. An agent or a system job can't, whatever it claims. */
export function decide(rec: KnowledgeRecord, input: ApprovalInput, at: string): { record: KnowledgeRecord } | { error: string } {
  if (input.by.kind !== "owner") return { error: "Only Khaneil approves or rejects knowledge." };
  if (rec.approval !== "pending") return { error: `Already ${rec.approval}.` };
  if (input.approve && rec.suspicious) return { error: `Set aside at intake (${rec.suspicious}); edit it first.` };
  if (!input.approve) return { record: { ...rec, approval: "rejected", updatedAt: at } };
  return {
    record: {
      ...rec,
      approval: "approved",
      epistemic: input.asFounderDecision ? "founder_decision" : rec.epistemic,
      validation: input.asFounderDecision ? "verified" : rec.validation,
      authorizedAgents: [...new Set(input.authorizedAgents)],
      classification: input.classification,
      reviewAt: input.reviewAt,
      updatedAt: at,
    },
  };
}

export const revoke = (rec: KnowledgeRecord, by: { kind: string }, at: string): { record: KnowledgeRecord } | { error: string } =>
  by.kind !== "owner" ? { error: "Only Khaneil revokes knowledge." } : { record: { ...rec, approval: "revoked", updatedAt: at } };

const MEMORY_SENSITIVITY: Record<Sensitivity, "shared" | "internal" | "private" | "restricted"> = { public: "shared", internal: "internal", confidential: "private", restricted: "restricted" };

/**
 * Stands in agent_id for knowledge that names several agents. No agent has this id, so before the
 * knowledge_access table (migration 0020) is read nobody but Khaneil sees such a row: deny by default.
 */
export const ACCESS_LIST_AGENT = "knowledge-access-list";

/**
 * The atlas.memory_items columns for an approved record, plus the agents to list in
 * atlas.knowledge_access. One named agent maps to agent_id; several map to ACCESS_LIST_AGENT and an
 * access row each. No named agent means only Khaneil reads it, never the whole area.
 */
export function toMemoryRow(rec: KnowledgeRecord): { row: Record<string, unknown>; access: string[] } | { error: string } {
  if (rec.approval !== "approved") return { error: "Only approved knowledge is stored." };
  if (rec.source.url && !isHttps(rec.source.url)) return { error: "Source links must be https." };
  const founder = rec.epistemic === "founder_decision";
  return {
    row: {
      category: founder ? "human_approved" : "project_knowledge",
      kind: rec.domain === "operational_lessons" ? "lesson" : rec.domain === "policies" ? "procedure" : "fact",
      title: clean(rec.subject, 160),
      content: clean(rec.intelligence, 2000),
      tags: [`domain:${rec.domain}`, `epistemic:${rec.epistemic}`, `confidence:${rec.confidence.toFixed(2)}`, `intake:${rec.source.kind}`, ...rec.missions.map((m) => `mission:${m}`), ...rec.objectives.map((o) => `objective:${o}`)].join(",").slice(0, 500),
      area: DOMAIN_AREA[rec.domain],
      agent_id: rec.authorizedAgents.length === 1 ? rec.authorizedAgents[0] : ACCESS_LIST_AGENT,
      sensitivity: MEMORY_SENSITIVITY[rec.classification],
      source_kind: rec.source.kind === "github" ? "repository" : rec.source.kind === "founder_objective" ? "person" : rec.source.kind === "agent_report" ? "agent" : "document",
      source_ref: clean(`${rec.source.kind}:${rec.source.ref}`, 500),
      source_url: rec.source.url,
      verification: founder ? "verified" : rec.validation === "verified" ? "verified" : "unverified",
      review_at: rec.reviewAt,
      supersedes: rec.supersedes,
      origin: "owner",
      epistemic: rec.epistemic,
      confidence: Math.round(Math.min(1, Math.max(0, rec.confidence)) * 100) / 100,
      domain: rec.domain,
    },
    access: rec.authorizedAgents.length > 1 ? [...rec.authorizedAgents].sort() : [],
  };
}

export interface RetrievalAsk {
  agentId: string;
  /** Highest classification the agent is cleared for in this assignment. */
  clearance: Sensitivity;
  missionId?: string;
  query: string;
  max?: number;
}

/**
 * Permission first, relevance second: records the agent may not read are removed before anything is
 * scored, so a search can't reveal them by rank or count. Restricted knowledge never goes to an agent.
 */
export function retrieveKnowledge(records: readonly KnowledgeRecord[], ask: RetrievalAsk, now: number): { items: KnowledgeRecord[]; stale: string[] } {
  const allowed = records.filter(
    (r) =>
      r.approval === "approved" &&
      r.epistemic !== "outdated" &&
      r.classification !== "restricted" &&
      sensitivityRank(r.classification) <= sensitivityRank(ask.clearance) &&
      r.authorizedAgents.includes(ask.agentId) &&
      (!r.missions.length || !ask.missionId || r.missions.includes(ask.missionId)),
  );
  const words = ask.query.toLowerCase().split(/\W+/).filter((w) => w.length > 2);
  const scored = allowed
    .map((r) => ({ r, s: words.filter((w) => `${r.subject} ${r.intelligence}`.toLowerCase().includes(w)).length + (r.epistemic === "founder_decision" ? 0.5 : 0) + (r.validation === "verified" ? 0.25 : 0) }))
    .filter((x) => x.s >= 1)
    .sort((a, b) => b.s - a.s || a.r.id.localeCompare(b.r.id))
    .slice(0, ask.max ?? 5)
    .map((x) => x.r);
  return { items: scored, stale: scored.filter((r) => r.reviewAt && Date.parse(r.reviewAt) <= now).map((r) => r.id) };
}

/** Approved records about the same subject that say different things. Khaneil resolves them. */
export function conflicts(records: readonly KnowledgeRecord[]): { subject: string; ids: string[] }[] {
  const by = new Map<string, KnowledgeRecord[]>();
  for (const r of records) if (r.approval === "approved" && r.epistemic !== "outdated") by.set(r.subject, [...(by.get(r.subject) ?? []), r]);
  return [...by.entries()]
    .filter(([, rs]) => new Set(rs.map((r) => r.intelligence.trim().toLowerCase())).size > 1 && !rs.some((r) => rs.some((o) => o.supersedes === r.id)))
    .map(([subject, rs]) => ({ subject, ids: rs.map((r) => r.id).sort() }));
}
