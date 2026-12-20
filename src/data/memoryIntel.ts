// Memory Intelligence: turns the rows in atlas.memory_items (migration 0003) into knowledge a person
// can read and act on. Shared by the data API (server/memory/center.ts) and the Task Center page.
//
// Everything here is fixed rules over real records: no model, no invented numbers. A title or
// summary Atlas rewrites for reading says so in the technical details, and the original record is
// always kept beside it. Anything Atlas can't tell from the records is "Not recorded".
//
// The lifecycle (docs/memory-intelligence.md): Capture (agents and missions write unverified rows)
// → Classify (knowledgeArea) → Validate (Khaneil approves, rejects, corrects or archives; issues
// below flag duplicates, disagreements and outdated rows) → Store (memory_items) → Retrieve
// (memory/prepare, memory/search, missions before each task, Ask Memory) → Apply (handed to an agent)
// → Measure (memory_events, run_feedback) → Update (revise supersedes, retire, review dates).

import { DEPARTMENTS, department, workKind } from "../missions/departments";
import { injectionIn } from "../intelligence/guard";
import { terms } from "../intelligence/retrieval";
import { formatDay } from "../lib/timezone";
import { confidenceOf, type MemoryRow } from "./memory";

// ---- Shapes the API returns ------------------------------------------------------------------------

export interface MemoryUsage {
  /** Times a search, pre-run check or mission handed this memory to an agent. */
  handedOver: number;
  /** Of those, how many were followed by a recorded outcome, by result. */
  outcomes: { succeeded: number; failed: number };
  lastHandedAt: string | null;
}

export interface TimelineEntry {
  at: string;
  action: string;
  actor: string;
  note: string | null;
}

export interface CenterMemory extends MemoryRow {
  project_id: string | null;
  goal_id: string | null;
  mission_id: string | null;
  sensitivity: string;
  origin: string;
  mission: { code: string; title: string; objective: string; state: string } | null;
  goal: { code: string | null; title: string } | null;
  project: { name: string } | null;
  /** Department id of the mission task the memory came from, when it came from one. */
  department: string | null;
  /** The mission task the memory came from, as it stands now. */
  sourceTask: { planKey: string; title: string; state: string; finishedAt: string | null } | null;
  usage: MemoryUsage;
  timeline: TimelineEntry[];
}

export interface MemoryCenter {
  generatedAt: string;
  memories: CenterMemory[];
  /** Live rows the query left out because of the cap (newest are kept). */
  truncated: number;
  /** Retired in the last 30 days (archived, rejected copies, superseded by a correction). */
  retired30d: number;
  /** Retrievals (search, pre-run checks, missions) in the last 30 days. */
  retrievals30d: number;
  lastSweep: string | null;
}

/** Live memory counts per agent (GET /api/data/memory/by-agent); no memory text. */
export interface MemoryByAgent {
  generatedAt: string;
  agents: { agentId: string; records: number; lastAt: string | null }[];
}

// ---- Classify --------------------------------------------------------------------------------------

export const KNOWLEDGE_AREAS = ["business", "career", "personal", "engineering", "organizational", "procedural", "lessons"] as const;
export type KnowledgeArea = (typeof KNOWLEDGE_AREAS)[number];
export const KNOWLEDGE_AREA_LABEL: Record<KnowledgeArea, string> = {
  business: "Business",
  career: "Career",
  personal: "Personal",
  engineering: "Engineering",
  organizational: "Organizational",
  procedural: "Procedures",
  lessons: "Lessons learned",
};

const ORG_TAGS = new Set(["organization", "organizational", "policy", "team", "mission.plan", "mission.report", "governance"]);
const ORG_AGENTS = new Set(DEPARTMENTS.filter((d) => d.id === "agent_operations").flatMap((d) => d.leads.map((l) => l.agentId)));

/** One reading category per memory, from its kind, area, tags and author. Derived, never stored. */
export function knowledgeArea(m: Pick<MemoryRow, "kind" | "area" | "tags" | "agent_id" | "created_by">): KnowledgeArea {
  if (m.kind === "procedure") return "procedural";
  if (m.kind === "lesson") return "lessons";
  if (m.area === "career") return "career";
  if (m.area === "life" || m.area === "finance") return "personal";
  if (m.tags.some((t) => ORG_TAGS.has(t)) || ORG_AGENTS.has(m.agent_id ?? m.created_by)) return "organizational";
  if (m.area === "projects") return "engineering";
  return "business";
}

// ---- Read --------------------------------------------------------------------------------------------

const CITATION = /\s*\[S\d+\]/g;
const MACHINE_TITLE = /^([a-z0-9_.]+)(?:: finding \d+| failed \(attempt (\d+)\))$/;

/** "research.competitors" → "Competitor analysis" from the mission work kinds, else a tidy form of the id. */
export function workLabel(id: string): string {
  const k = workKind(id);
  if (k) return k.label;
  const words = id.replace(/[._-]+/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : id;
}

/** The first sentence of a text, without source markers, at most `max` characters. */
const day = (iso: string) => formatDay(iso, { month: "short", day: "numeric" });

export function firstSentence(text: string, max = 90): string {
  const clean = text.replace(CITATION, "").replace(/\s+/g, " ").trim();
  const end = clean.search(/[.!?](\s|$)/);
  const s = end > 20 ? clean.slice(0, end) : clean;
  return s.length > max ? `${s.slice(0, max - 1).replace(/[\s,;:]+\S*$/, "")}…` : s;
}

/** A title a person can read. Machine titles ("research.competitors: finding 1") are rewritten from the record. */
export function readableTitle(m: Pick<MemoryRow, "title" | "content" | "kind">): { text: string; rewritten: boolean } {
  const hit = MACHINE_TITLE.exec(m.title);
  if (!hit) return { text: m.title, rewritten: false };
  const label = workLabel(hit[1]);
  if (hit[2] !== undefined) return { text: `${label} failed: ${firstSentence(m.content, 80).replace(/\.$/, "")}`, rewritten: true };
  return { text: firstSentence(m.content), rewritten: true };
}

/** Two sentences of plain English, source markers removed. */
export function summaryOf(content: string, max = 260): string {
  const clean = content.replace(CITATION, "").replace(/\s+/g, " ").trim();
  const parts = clean.match(/[^.!?]+[.!?]+(\s|$)/g) ?? [clean];
  const s = parts.slice(0, 2).join("").trim() || clean;
  return s.length > max ? `${s.slice(0, max - 1).replace(/\s+\S*$/, "")}…` : s;
}

/** Why it matters, from the records it is linked to. null when nothing links it to a reason. */
export function whyItMatters(m: CenterMemory): string | null {
  if (m.goal) return `Supports goal ${m.goal.code ? `${m.goal.code} · ` : ""}${m.goal.title}.`;
  if (m.mission) return `Learned for mission ${m.mission.code}: ${m.mission.objective}`;
  if (m.project) return `Part of project ${m.project.name}.`;
  if (m.kind === "procedure") return m.verification === "verified" ? "A method agents reuse instead of working it out again." : "A method agents could reuse once you approve it.";
  if (m.kind === "lesson") return "Helps agents avoid repeating this failure.";
  return null;
}

const PERSON = new Map(DEPARTMENTS.flatMap((d) => d.leads.map((l) => [l.agentId, { person: l.person, department: d.name }] as const)));

/** Who learned it and their department. Unknown parts are null, never guessed. */
export function responsible(m: Pick<CenterMemory, "agent_id" | "created_by" | "department">): { agent: string; person: string | null; department: string | null } {
  const agent = m.agent_id ?? m.created_by;
  const p = PERSON.get(agent);
  const dept = (m.department && department(m.department)?.name) ?? p?.department ?? null;
  return { agent, person: agent === "owner" ? "Khaneil" : (p?.person ?? null), department: dept };
}

export type ConfidenceLevel = "high" | "medium" | "low" | "none";
export function confidence(m: MemoryRow, now: number): { score: number; level: ConfidenceLevel; why: string } {
  const score = confidenceOf(m, now);
  const level: ConfidenceLevel = m.verification === "disputed" ? "none" : score >= 0.8 ? "high" : score >= 0.45 ? "medium" : "low";
  const reasons = [
    m.verification === "verified" ? `verified${m.verified_by ? ` by ${m.verified_by}` : ""}` : m.verification === "disputed" ? "marked wrong" : "not verified",
    m.source_url ? "linked source" : `source: ${m.source_kind}`,
    m.review_at && Date.parse(m.review_at) <= now ? "past its review date" : null,
    m.suspicious ? "held: reads like an instruction" : null,
  ].filter(Boolean);
  return { score, level, why: reasons.join(" · ") };
}

// ---- Validate: duplicates, disagreements, outdated -----------------------------------------------

export type IssueKind = "duplicate" | "disagreement" | "outdated";
export interface MemoryIssue {
  kind: IssueKind;
  /** The memory the issue is about (for duplicates: the one to keep, the oldest). */
  memoryId: string;
  /** The other memories involved (duplicate copies, the memory it disagrees with). */
  others: string[];
  text: string;
}

const norm = (s: string) => s.toLowerCase().replace(CITATION, "").replace(/[^a-z0-9$]+/g, " ").trim();
const MONEY = /\$\s?(\d[\d,]*(?:\.\d+)?)/g;
const ENTITY = /\b([A-Z][a-zA-Z]{3,})\b/g;
const NOT_ENTITY = new Set(["Core", "Agency", "Another", "Professional", "Freelancer", "The", "This", "That", "Their", "There", "While", "Plan", "Pro", "Starter", "Business", "When", "With", "From", "Older", "Atlas", "Khaneil"]);

const amounts = (s: string) => [...s.matchAll(MONEY)].map((x) => Number(x[1].replace(/,/g, "")));
const entities = (s: string) => new Set([...s.matchAll(ENTITY)].map((x) => x[1]).filter((e) => !NOT_ENTITY.has(e)));

/** Where a memory came from, stable across attempts: "mission:<id>/task:<key>". */
export const sourceTaskOf = (ref: string) => /^(mission:[0-9a-f-]{36}\/task:[A-Za-z0-9._-]+)/.exec(ref)?.[1] ?? null;

/**
 * Finds what needs a person's eye:
 * - duplicate: same kind, agent and normalised title and text (the oldest is kept, the rest listed)
 * - disagreement: two facts from the same source task that name the same product or company first
 *   and give prices that don't overlap. Called "possible": Khaneil decides which is right.
 * - outdated: a failure lesson whose task finished successfully afterwards, a row past its review
 *   date, or one already replaced by a correction.
 */
export function findIssues(rows: readonly CenterMemory[], now: number): MemoryIssue[] {
  const out: MemoryIssue[] = [];
  const groups = new Map<string, CenterMemory[]>();
  for (const m of rows) {
    const key = `${m.kind}|${m.agent_id ?? m.created_by}|${norm(m.title)}|${norm(m.content)}`;
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const [keep, ...copies] = [...g].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
    out.push({ kind: "duplicate", memoryId: keep.id, others: copies.map((c) => c.id), text: `Saved ${g.length} times. Keep one and archive ${copies.length === 1 ? "the copy" : `the ${copies.length} copies`}.` });
  }
  const facts = rows.filter((m) => m.kind === "fact" && m.verification !== "disputed");
  const seen = new Set<string>();
  for (let i = 0; i < facts.length; i++)
    for (let j = i + 1; j < facts.length; j++) {
      const a = facts[i], b = facts[j];
      const sa = sourceTaskOf(a.source_ref) ?? a.task_key, sb = sourceTaskOf(b.source_ref) ?? b.task_key;
      if (!sa || sa !== sb) continue;
      const lead = (s: string) => [...entities(firstSentence(s, 400))][0];
      const ea = lead(a.content), eb = lead(b.content);
      if (!ea || ea !== eb) continue;
      const pa = amounts(a.content), pb = amounts(b.content);
      if (!pa.length || !pb.length || pa.some((x) => pb.includes(x))) continue;
      const pair = [a.id, b.id].sort().join("|");
      if (seen.has(pair)) continue;
      seen.add(pair);
      const [first, second] = a.created_at < b.created_at || (a.created_at === b.created_at && a.title <= b.title) ? [a, b] : [b, a];
      out.push({ kind: "disagreement", memoryId: first.id, others: [second.id], text: `Possible disagreement on ${ea}: ${pa.map((x) => `$${x}`).slice(0, 3).join(", ")} vs ${pb.map((x) => `$${x}`).slice(0, 3).join(", ")}. Keep the right one, or correct both.` });
    }
  for (const m of rows) {
    if (m.kind === "lesson" && m.sourceTask?.state === "completed" && m.sourceTask.finishedAt && m.sourceTask.finishedAt > m.created_at)
      out.push({ kind: "outdated", memoryId: m.id, others: [], text: `The task it describes ("${m.sourceTask.title}") succeeded later, on ${day(m.sourceTask.finishedAt)}.` });
    else if (m.review_at && Date.parse(m.review_at) <= now) out.push({ kind: "outdated", memoryId: m.id, others: [], text: `Past its review date (${day(m.review_at)}).` });
  }
  return out;
}

/** The single next step for one memory, given its issues. */
export function nextAction(m: CenterMemory, issues: readonly MemoryIssue[], titleOf: (id: string) => string): string {
  const dup = issues.find((x) => x.kind === "duplicate" && (x.memoryId === m.id || x.others.includes(m.id)));
  if (dup) return dup.memoryId === m.id ? `Archive the ${dup.others.length} ${dup.others.length === 1 ? "copy" : "copies"} of this memory` : "Archive this copy; an older one says the same";
  const dis = issues.find((x) => x.kind === "disagreement" && (x.memoryId === m.id || x.others.includes(m.id)));
  if (dis) return `Compare with "${titleOf(dis.memoryId === m.id ? dis.others[0] : dis.memoryId)}" and keep the right one`;
  if (issues.some((x) => x.kind === "outdated" && x.memoryId === m.id)) return m.verification === "verified" ? "Check it still holds, then approve it again or archive it" : "Archive it, or correct it if it still holds";
  if (m.suspicious) return "Read it carefully: it reads like an instruction and is held from agents";
  if (m.verification === "unverified") return m.source_url ? "Open the source and approve it if it's right" : "Approve it if it's right; it has no linked source";
  if (m.verification === "disputed") return "Correct it or archive it";
  if (!m.usage.handedOver) return "Nothing to do; no agent has used it yet";
  return "Nothing to do";
}

// ---- Overview and briefing ---------------------------------------------------------------------------

export interface CenterOverview {
  total: number;
  verified: number;
  pending: number;
  disputed: number;
  procedures: number;
  /** Memories handed to an agent at least once in the window, and the hand-overs in total. */
  reusedMemories: number;
  handOvers: number;
  /** Hand-overs followed by a recorded outcome. */
  outcomes: { succeeded: number; failed: number };
  byArea: Record<KnowledgeArea, number>;
  issues: Record<IssueKind, number>;
}

export function overviewOf(rows: readonly CenterMemory[], issues: readonly MemoryIssue[]): CenterOverview {
  const byArea = Object.fromEntries(KNOWLEDGE_AREAS.map((a) => [a, 0])) as Record<KnowledgeArea, number>;
  for (const m of rows) byArea[knowledgeArea(m)]++;
  const count = (k: IssueKind) => issues.filter((x) => x.kind === k).reduce((n, x) => n + (k === "duplicate" ? x.others.length : 1), 0);
  return {
    total: rows.length,
    verified: rows.filter((m) => m.verification === "verified").length,
    pending: rows.filter((m) => m.verification === "unverified").length,
    disputed: rows.filter((m) => m.verification === "disputed").length,
    procedures: rows.filter((m) => m.kind === "procedure" && m.verification === "verified").length,
    reusedMemories: rows.filter((m) => m.usage.handedOver > 0).length,
    handOvers: rows.reduce((n, m) => n + m.usage.handedOver, 0),
    outcomes: rows.reduce((o, m) => ({ succeeded: o.succeeded + m.usage.outcomes.succeeded, failed: o.failed + m.usage.outcomes.failed }), { succeeded: 0, failed: 0 }),
    byArea,
    issues: { duplicate: count("duplicate"), disagreement: count("disagreement"), outdated: count("outdated") },
  };
}

export interface Briefing {
  learned: { headline: string; detail: string } | null;
  attention: { headline: string; detail: string };
  use: { headline: string; detail: string };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The three plain answers on top: what Atlas learned lately, what needs Khaneil, whether it is used. */
export function briefingOf(rows: readonly CenterMemory[], issues: readonly MemoryIssue[], now: number, days = 14): Briefing {
  const since = now - days * 86_400_000;
  const recent = rows.filter((m) => Date.parse(m.created_at) >= since && m.kind !== "lesson");
  let learned: Briefing["learned"] = null;
  if (recent.length) {
    const bySource = new Map<string, CenterMemory[]>();
    for (const m of recent) {
      const k = m.mission?.code ?? m.agent_id ?? m.created_by;
      bySource.set(k, [...(bySource.get(k) ?? []), m]);
    }
    const [, top] = [...bySource.entries()].sort((a, b) => b[1].length - a[1].length)[0];
    const r = responsible(top[0]);
    const area = KNOWLEDGE_AREA_LABEL[knowledgeArea(top[0])].toLowerCase();
    const last = top.map((m) => m.created_at).sort().reverse()[0];
    learned = {
      headline: `${plural(top.length, `${area} fact`)}`,
      detail: `${day(last)}${top[0].mission ? `, from mission ${top[0].mission.code} ${top[0].mission.title}` : ""}${r.person ? ` (${r.person})` : ` (${r.agent})`}${bySource.size > 1 ? ` · ${plural(recent.length - top.length, "more")} from other sources` : ""}`,
    };
  }
  const o = overviewOf(rows, issues);
  const parts = [
    o.issues.duplicate ? plural(o.issues.duplicate, "repeat copy", "repeat copies") : null,
    o.issues.disagreement ? `${plural(o.issues.disagreement, "possible disagreement")}` : null,
    o.issues.outdated ? `${plural(o.issues.outdated, "outdated memory", "outdated memories")}` : null,
  ].filter(Boolean);
  const attention = o.pending || parts.length
    ? { headline: `${o.pending} to review`, detail: parts.length ? parts.join(" · ") : "Each waits for you to approve, reject, correct or archive it." }
    : { headline: "Nothing", detail: "No memory is waiting for you." };
  const use = o.handOvers
    ? { headline: `${plural(o.reusedMemories, "memory", "memories")} used`, detail: `Handed to agents ${plural(o.handOvers, "time")}${o.outcomes.succeeded + o.outcomes.failed ? `; ${o.outcomes.succeeded} of those runs succeeded, ${o.outcomes.failed} failed` : "; no outcome recorded yet"}.` }
    : { headline: "Not yet", detail: `0 of ${o.total} handed to an agent before a run. Nothing is trusted until you approve it.` };
  return { learned, attention, use };
}

// ---- Search and filters --------------------------------------------------------------------------

export interface CenterFilter {
  q: string;
  area: KnowledgeArea | "all";
  status: "all" | "verified" | "pending" | "issues";
}

export function filterMemories(rows: readonly CenterMemory[], f: CenterFilter, issues: readonly MemoryIssue[]): CenterMemory[] {
  const flagged = new Set(issues.flatMap((x) => [x.memoryId, ...x.others]));
  const want = terms(f.q);
  return rows.filter((m) => {
    if (f.area !== "all" && knowledgeArea(m) !== f.area) return false;
    if (f.status === "verified" && m.verification !== "verified") return false;
    if (f.status === "pending" && m.verification !== "unverified") return false;
    if (f.status === "issues" && !flagged.has(m.id)) return false;
    if (!want.length) return true;
    const r = responsible(m);
    const hay = new Set(terms([m.title, m.content, m.tags.join(" "), r.agent, r.person ?? "", r.department ?? "", m.mission?.code ?? "", m.mission?.title ?? "", m.goal?.title ?? "", m.source_ref].join(" ")));
    return want.every((t) => hay.has(t) || [...hay].some((h) => h.startsWith(t)));
  });
}

/** Memories that share the source task, the same agent and job, or several distinctive words. */
export function relatedTo(m: CenterMemory, rows: readonly CenterMemory[], limit = 4): CenterMemory[] {
  const mine = new Set(terms(`${m.title} ${m.content}`));
  const src = sourceTaskOf(m.source_ref);
  return rows
    .filter((x) => x.id !== m.id)
    .map((x) => {
      let s = 0;
      if (src && sourceTaskOf(x.source_ref) === src) s += 3;
      if (m.task_key && x.task_key === m.task_key) s += 2;
      if (m.mission_id && x.mission_id === m.mission_id) s += 1;
      s += terms(`${x.title} ${x.content}`).filter((t) => mine.has(t)).length / 6;
      return { x, s };
    })
    .filter((r) => r.s >= 1)
    .sort((a, b) => b.s - a.s || a.x.id.localeCompare(b.x.id))
    .slice(0, limit)
    .map((r) => r.x);
}

// ---- Ask Memory ------------------------------------------------------------------------------------

export interface AskHit {
  id: string;
  title: string;
  /** The sentences of the memory that match the question, as stored (no rewriting). */
  excerpt: string;
  verification: MemoryRow["verification"];
  confidence: number;
  source: string;
  score: number;
}
export interface AskAnswer {
  question: string;
  /** Verified memories first: these are Atlas's trusted knowledge. */
  verified: AskHit[];
  /** Unverified leads, clearly separate: nobody has checked them. */
  unverified: AskHit[];
  /** What Atlas can say in one line, built only from the hits (no model). */
  answer: string;
  /** strong: a hit covers the question's specific words; weak: only common words match; none: nothing matched. */
  evidence: Evidence;
  /** Why the evidence is weak, or how a disagreement was settled (assessEvidence). */
  reasons: string[];
}

export interface ScoredMemory {
  m: MemoryRow;
  score: number;
  /** Share of the question's weight this memory matches (0 to 1): rare words count more. */
  coverage: number;
  /** How many different words of the question this memory matches. */
  matchedTerms: number;
  /** The sentences that match, as stored. */
  matched: string[];
}

/**
 * When even the best match covers less than this share of the question's weight, the evidence is
 * weak: the memories share mostly common words with it and may not answer it. Measured on the RAG-001
 * eval (server/memory/ragEval): hiding weak matches cost more recall than it saved (best coverage of
 * answerable and unanswerable questions overlaps), so weak evidence is labeled, never hidden, and the
 * agent is told to say "insufficient evidence" rather than guess.
 */
export const WEAK_EVIDENCE_COVERAGE = 0.3;
/** A stale memory counts as current support only when a current one covers the question nearly as well. */
export const STALE_MARGIN = 0.1;
export type Evidence = "strong" | "weak" | "none";

/**
 * The deterministic evidence checks (RAG-001 Phase 3), each one a reason the agent can be told:
 * - anchor: a supporting memory matches at least two different words of the question, so one shared
 *   word ("risk", "Etsy", "migration") is never support on its own.
 * - outdated: the best supporting memory is past its review date and no current memory comes close.
 * - conflict: two supporting memories state different figures in the same unit ($, %, pages, days) in
 *   sentences that mostly say the same thing (half the shorter sentence's words shared), and neither
 *   is verified. A verified memory settles a disagreement with an unverified lead. Different figures
 *   about different things (two competitors' prices) are not a conflict.
 * - figure: the question asks how much or how many, and no supporting memory has a number in the
 *   sentences that match it (general knowledge never stands in for a live business figure).
 * No model is asked; the same question and memory always give the same label.
 */
export type EvidenceRule = "coverage" | "anchor" | "outdated" | "conflict" | "figure";
export const EVIDENCE_RULES: readonly EvidenceRule[] = ["coverage", "anchor", "outdated", "conflict", "figure"];
export interface EvidenceCheck {
  evidence: Evidence;
  /** Plain reasons the evidence is weak (or why a disagreement was settled); empty when strong without caveats. */
  reasons: string[];
}

const FIGURE = /(\$\s?\d[\d,]*(?:\.\d+)?)|(\d+(?:\.\d+)?)\s?(%|percent\b)|(\d+(?:\.\d+)?)[-\s](pages?|days?|hours?|minutes?|weeks?|months?|items?|orders?|tokens?|customers?|sales)\b/gi;
/** Figures in a text by unit: "$" -> {"0.20"}, "%" -> {"6.5"}, "page" -> {"3", "6"}. */
export function figuresOf(text: string): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const put = (unit: string, v: string) => (out.get(unit) ?? out.set(unit, new Set()).get(unit)!).add(String(Number(v.replace(/[$,\s]/g, ""))));
  for (const m of text.matchAll(FIGURE)) {
    if (m[1]) put("$", m[1]);
    else if (m[2]) put("%", m[2]);
    else if (m[4]) put(m[5].toLowerCase().replace(/s$/, ""), m[4]);
  }
  return out;
}
const disagree = (a: Map<string, Set<string>>, b: Map<string, Set<string>>) =>
  [...a].some(([unit, va]) => b.has(unit) && ![...va].some((v) => b.get(unit)!.has(v)));
const sentencesOf = (text: string) => text.match(/[^.!?]+(?:[.!?]+(?=\s|$)|$)/g) ?? [text];
const sameWord = (a: string, b: string) => a === b || (a.length >= 5 && b.length >= 5 && a.slice(0, 5) === b.slice(0, 5));
/** Share of the shorter sentence's words the other sentence also has. */
const overlap = (a: string, b: string) => {
  const [x, y] = [terms(a).filter((t) => !/^\d/.test(t)), terms(b).filter((t) => !/^\d/.test(t))];
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length ? short.filter((t) => long.some((u) => sameWord(t, u))).length / short.length : 0;
};
/** The two memories state different figures for the same thing. */
const conflicting = (a: string, b: string) => {
  const sa = sentencesOf(a).map((t) => [t, figuresOf(t)] as const).filter(([, f]) => f.size);
  const sb = sentencesOf(b).map((t) => [t, figuresOf(t)] as const).filter(([, f]) => f.size);
  return sa.some(([ta, fa]) => sb.some(([tb, fb]) => disagree(fa, fb) && overlap(ta, tb) >= 0.5));
};
const QUANTITY = /\bhow (much|many)\b|\bwhat (is|was|are|were) (the |our |its |\w+'s )?[\w\s-]{0,30}?\b(rate|count|total|number|revenue|percentage)\b/i;
const stale = (m: MemoryRow, now: number) => !!m.review_at && Date.parse(m.review_at) <= now;

export function assessEvidence(question: string, hits: readonly ScoredMemory[], now: number, rules: readonly EvidenceRule[] = EVIDENCE_RULES): EvidenceCheck {
  if (!hits.length) return { evidence: "none", reasons: ["No memory matches this."] };
  const on = new Set(rules);
  let support = hits.filter((h) => h.coverage >= WEAK_EVIDENCE_COVERAGE);
  if (!support.length) return { evidence: "weak", reasons: ["These share only common words with the question, so they may not answer it."] };
  if (on.has("anchor")) {
    support = support.filter((h) => h.matchedTerms >= 2);
    if (!support.length) return { evidence: "weak", reasons: ["Each memory shares only one word with the question, so it may be about something else."] };
  }
  if (on.has("figure") && QUANTITY.test(question)) {
    support = support.filter((h) => h.matched.some((s) => figuresOf(s).size));
    if (!support.length) return { evidence: "weak", reasons: ["The question asks for a figure and no memory gives one; use live Atlas data, not memory."] };
  }
  const reasons: string[] = [];
  if (on.has("outdated")) {
    const best = Math.max(...support.map((h) => h.coverage));
    if (!support.some((h) => !stale(h.m, now) && h.coverage >= best - STALE_MARGIN)) return { evidence: "weak", reasons: ["The best match is past its review date; check that it still holds."] };
  }
  if (on.has("conflict")) {
    for (let i = 0; i < support.length; i++)
      for (let j = i + 1; j < support.length; j++) {
        if (!conflicting(support[i].m.content, support[j].m.content)) continue;
        const [a, b] = [support[i].m, support[j].m];
        if (a.verification === "verified" && b.verification === "verified") return { evidence: "weak", reasons: [`Two verified memories disagree ("${a.title}" and "${b.title}"); ask Khaneil which holds.`] };
        if (a.verification !== "verified" && b.verification !== "verified") return { evidence: "weak", reasons: [`Two memories disagree ("${a.title}" and "${b.title}"); say so instead of picking one.`] };
        const v = a.verification === "verified" ? a : b;
        const msg = `An unverified lead disagrees with verified "${v.title}"; the verified one holds.`;
        if (!reasons.includes(msg)) reasons.push(msg);
      }
  }
  return { evidence: "strong", reasons };
}

/**
 * Memory that may be ranked or handed over: never disputed, and an unverified row whose text reads like
 * an instruction is held, as the write-time screen holds new ones (this catches rows written before a
 * pattern existed). Verified rows were read by Khaneil, so they stay.
 */
export const usableMemory = <T extends Pick<MemoryRow, "verification" | "title" | "content">>(rows: readonly T[]): T[] =>
  rows.filter((m) => m.verification !== "disputed" && (m.verification === "verified" || !injectionIn(`${m.title}\n${m.content}`)));

/**
 * Ranks memories against a question by word match: a word matches itself, a longer form ("charge" →
 * "charges") or one with the same first five letters ("priced" → "prices"); rare words count more;
 * title and tag words count double; verified × 1.3, unverified × 0.8. Disputed rows are never used.
 * Shared by Ask Memory and mission retrieval (server/memory/center.ts), so both rank the same way.
 */
export function rankByQuestion(question: string, rows: readonly MemoryRow[]): ScoredMemory[] {
  const want = terms(question);
  if (!want.length) return [];
  const usable = usableMemory(rows);
  const has = (set: Set<string>, t: string) => set.has(t) || (t.length >= 4 && [...set].some((x) => x.startsWith(t) || (t.length >= 5 && x.length >= 5 && x.slice(0, 5) === t.slice(0, 5))));
  const docs = usable.map((m) => new Set(terms(`${m.title} ${m.tags.join(" ")} ${m.content}`)));
  // A word no memory has gets the highest weight: a question about something Atlas never recorded
  // should not be answered by its common words alone.
  const weight = new Map(want.map((t) => [t, Math.log(1 + usable.length / Math.max(1, docs.filter((d) => has(d, t)).length))]));
  const total = want.reduce((a, t) => a + weight.get(t)!, 0);
  const out: ScoredMemory[] = [];
  usable.forEach((m, i) => {
    const title = new Set(terms(`${m.title} ${m.tags.join(" ")}`));
    const sentences = m.content.match(/[^.!?]+[.!?]*/g) ?? [m.content];
    let s = 0;
    const matched: string[] = [];
    for (const t of want) if (has(title, t)) s += 2 * weight.get(t)!;
    for (const sen of sentences) {
      const st = new Set(terms(sen));
      const n = want.filter((t) => has(st, t)).reduce((x, t) => x + weight.get(t)!, 0);
      if (n) {
        s += n;
        matched.push(sen.trim());
      }
    }
    if (!s) return;
    const covered = want.filter((t) => has(docs[i], t));
    const coverage = covered.reduce((x, t) => x + weight.get(t)!, 0) / total;
    s *= m.verification === "verified" ? 1.3 : 0.8;
    out.push({ m, score: Math.round(s * 100) / 100, coverage: Math.round(coverage * 100) / 100, matchedTerms: covered.length, matched });
  });
  return out.sort((a, b) => b.score - a.score || a.m.id.localeCompare(b.m.id));
}

/** Extractive answer over the memories the caller may read. Disputed rows are never used. */
export function askMemory(question: string, rows: readonly MemoryRow[], now: number, limit = 6): AskAnswer {
  const want = terms(question);
  const ranked = rankByQuestion(question, rows);
  const { evidence, reasons } = assessEvidence(question, ranked, now);
  const hits: AskHit[] = ranked.map(({ m, score, matched }) => {
    const sentences = m.content.match(/[^.!?]+[.!?]*/g) ?? [m.content];
    return { id: m.id, title: readableTitle(m).text, excerpt: (matched.length ? matched.slice(0, 2).join(" ") : sentences[0]).slice(0, 400), verification: m.verification, confidence: confidenceOf(m, now), source: m.source_url ?? `${m.source_kind}: ${m.source_ref}`, score };
  });
  hits.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const verified = hits.filter((h) => h.verification === "verified").slice(0, limit);
  const unverified = hits.filter((h) => h.verification !== "verified").slice(0, limit);
  const answer = !want.length
    ? "Ask a question with a few specific words."
    : verified.length
      ? `${plural(verified.length, "verified memory", "verified memories")} answer this${unverified.length ? `, plus ${plural(unverified.length, "unverified lead")}` : ""}. Start with "${verified[0].title}".`
      : unverified.length
        ? `No verified memory answers this. ${plural(unverified.length, "unverified lead")} might; check before relying on ${unverified.length === 1 ? "it" : "them"}.`
        : "Atlas has no memory about this yet.";
  const weak = evidence === "weak" && reasons.length ? ` ${reasons[0]}` : "";
  return { question: question.slice(0, 200), verified, unverified, answer: answer + weak, evidence, reasons };
}
