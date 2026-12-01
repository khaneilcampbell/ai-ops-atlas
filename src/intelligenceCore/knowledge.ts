import type { ContextItem, MemoryWrite } from "../data/memory";
import { injectionIn } from "../intelligence/guard";
import { score as deviceScore, terms } from "../intelligence/retrieval";
import type { MemoryRecord, Verification } from "../intelligence/types";
import { APPROVAL_LABEL, FORMAT_LABEL, type OutputSummary } from "../library/model";

// Organizational knowledge (Phase 4): one search across what Atlas already keeps, without copying it.
//   - Organization memory: PostgreSQL memory_items (migration 0003) through the site's memory search.
//   - This device: the agent-intelligence store (seeded knowledge plus memory written on this Mac or browser).
//   - Output Library: D1 metadata for reports and files agents produced (R2 holds the files).
// Ranking is fixed rules: verified first, then how many search words match, then the newest.
// Nothing found here is handed to a model. Text that reads like an instruction is shown with a
// warning and never counts as trusted until Khaneil verifies it.

export type KnowledgeOrigin = "organization" | "device" | "library";
export const ORIGIN_LABEL: Record<KnowledgeOrigin, string> = { organization: "Organization memory", device: "This device", library: "Output Library" };

export interface KnowledgeHit {
  key: string;
  origin: KnowledgeOrigin;
  id: string;
  title: string;
  snippet: string;
  /** Where it came from, in words or as an https link. */
  source: string;
  link: string | null;
  /** Memory verification; outputs use their approval instead. */
  trust: Verification | "approved" | "awaiting" | "rejected" | "not_required";
  trustLabel: string;
  at: string | null;
  matches: number;
  stale: boolean;
  /** Plain-words warnings, such as instruction-like text. */
  flags: string[];
  /** Keys of hits it is linked to (an output and the memory that cites it). */
  linked: string[];
  /** Development examples from the local preview server. */
  sample: boolean;
  output?: OutputSummary;
}

export type OriginLoad<T> = { kind: "ok"; items: readonly T[] } | { kind: "unavailable"; message: string } | { kind: "loading" } | { kind: "idle" };

const TRUST_LABEL: Record<Verification, string> = { verified: "Verified", unverified: "Not verified", disputed: "Marked wrong" };
const https = (s: string | null | undefined) => (s && /^https:\/\//.test(s) ? s : null);
const clip = (s: string, n = 220) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function matchCount(text: string, q: readonly string[]): number {
  const have = new Set(terms(text));
  return q.filter((t) => have.has(t)).length;
}

function flagsOf(text: string): string[] {
  const inj = injectionIn(text);
  return inj ? [`${inj}. Not trusted until you verify it.`] : [];
}

/** Organization memory rows from the site's memory search. The site already applied the access rules. */
export function fromOrganization(items: readonly (ContextItem & { taskKey?: string | null })[], q: readonly string[], now: number): KnowledgeHit[] {
  return items.map((m) => ({
    key: `organization:${m.id}`,
    origin: "organization" as const,
    id: m.id,
    title: m.title,
    snippet: clip(m.text),
    source: m.source,
    link: https(m.source),
    trust: m.verification,
    trustLabel: `${TRUST_LABEL[m.verification]} · ${m.category.replace("_", " ")}`,
    at: new Date(now - m.ageDays * 86_400_000).toISOString(),
    matches: matchCount(`${m.title} ${m.text}`, q),
    stale: m.stale,
    flags: flagsOf(`${m.title}\n${m.text}`),
    linked: [],
    sample: false,
  }));
}

/** Device memory, scored by the same retrieval rules agents use. Retired and disputed records are left out. */
export function fromDevice(records: readonly MemoryRecord[], q: readonly string[], now: number): KnowledgeHit[] {
  if (!q.length) return [];
  return records
    .filter((r) => !r.retiredAt && r.verification !== "disputed")
    .map((r) => ({ r, s: deviceScore(r, [...q], [], now) }))
    .filter((x) => x.s > 0)
    .map(({ r }) => ({
      key: `device:${r.id}`,
      origin: "device" as const,
      id: r.id,
      title: r.title,
      snippet: clip(r.content),
      source: r.source.url ?? `${r.source.kind}:${r.source.ref}`,
      link: https(r.source.url),
      trust: r.verification,
      trustLabel: `${TRUST_LABEL[r.verification]}${r.seeded ? " · kept in the repository" : ""}`,
      // Seeded records carry the build time, not when they were written: no date shown.
      at: r.seeded ? null : r.updatedAt,
      matches: matchCount(`${r.title} ${r.tags.join(" ")} ${r.content}`, q),
      stale: r.expiry.policy === "review" && !!r.expiry.reviewAt && Date.parse(r.expiry.reviewAt) <= now,
      flags: r.suspicious ? [`${r.suspicious}. Not trusted until you verify it.`] : flagsOf(`${r.title}\n${r.content}`),
      linked: [],
      sample: false,
    }));
}

/** Output Library results for the same words (the Library searched its own metadata). */
export function fromLibrary(outputs: readonly OutputSummary[], q: readonly string[]): KnowledgeHit[] {
  return outputs.map((o) => {
    const v = o.latest;
    return {
      key: `library:${o.id}`,
      origin: "library" as const,
      id: o.id,
      title: v.title,
      snippet: clip(v.summary ?? `${FORMAT_LABEL[v.format]} from ${v.agent}`),
      source: `${v.agent}${v.task ? ` · task ${v.task}` : ""} · v${v.version}`,
      link: https(v.sourceUrl) ?? https(v.runUrl),
      trust: v.approval,
      trustLabel: APPROVAL_LABEL[v.approval],
      at: o.updatedAt,
      matches: matchCount(`${v.title} ${v.summary ?? ""} ${v.agent}`, q),
      stale: false,
      flags: flagsOf(`${v.title}\n${v.summary ?? ""}`),
      linked: [],
      sample: v.sample,
      output: o,
    };
  });
}

/** The reference a memory item uses when it was made from an output. */
export const outputRef = (o: Pick<OutputSummary, "id">) => `output:${o.id}`;

/**
 * Links each output to the memory that cites it (by the output's reference, id or link), both ways,
 * so a report shows what was learned from it and a memory shows which report it came from.
 */
export function linkHits(hits: KnowledgeHit[]): KnowledgeHit[] {
  const outputs = hits.filter((h) => h.origin === "library" && h.output);
  const memory = hits.filter((h) => h.origin !== "library");
  const links = new Map<string, Set<string>>();
  const add = (a: string, b: string) => (links.get(a) ?? links.set(a, new Set()).get(a)!).add(b);
  for (const o of outputs) {
    const keys = [outputRef(o.output!), o.output!.id, o.output!.outputKey, o.output!.latest.sourceUrl].filter((k): k is string => !!k && k.length >= 6);
    for (const m of memory)
      if (keys.some((k) => m.source.includes(k))) {
        add(o.key, m.key);
        add(m.key, o.key);
      }
  }
  return hits.map((h) => (links.has(h.key) ? { ...h, linked: [...links.get(h.key)!] } : h));
}

const TRUST_RANK: Record<KnowledgeHit["trust"], number> = { verified: 0, approved: 0, not_required: 1, unverified: 2, awaiting: 2, disputed: 4, rejected: 4 };

/** One ranked list: trusted first, then the most matching words, then the newest; instruction-like text last. */
export function mergeKnowledge(lists: readonly KnowledgeHit[][]): KnowledgeHit[] {
  const seen = new Set<string>();
  const all = lists.flat().filter((h) => (seen.has(h.key) ? false : (seen.add(h.key), true)));
  return linkHits(all).sort(
    (a, b) =>
      Number(a.flags.length > 0) - Number(b.flags.length > 0) ||
      TRUST_RANK[a.trust] - TRUST_RANK[b.trust] ||
      b.matches - a.matches ||
      (b.at ?? "").localeCompare(a.at ?? "") ||
      a.key.localeCompare(b.key),
  );
}

export const searchTerms = (text: string) => terms(text).slice(0, 12);

/** Why an output can't be remembered, or null. */
export function rememberProblem(o: OutputSummary): string | null {
  const v = o.latest;
  if (v.sample) return "This is a development example, not a real output.";
  if (v.approval === "awaiting") return "Approve it in the Library first.";
  if (v.approval === "rejected") return "It was rejected, so it isn't kept as knowledge.";
  if (injectionIn(`${v.title}\n${v.summary ?? ""}`)) return "Its text reads like an instruction to a model; review it in the Library first.";
  return null;
}

/**
 * The memory item Khaneil saves from an output: project knowledge (his own writes are verified),
 * citing the output so the two stay linked. The site still refuses anything that looks like a secret.
 */
export function rememberDraft(o: OutputSummary): MemoryWrite {
  const v = o.latest;
  const content = [v.summary?.trim() || `${FORMAT_LABEL[v.format]} "${v.title}".`, `Produced by ${v.agent}${v.task ? ` for task ${v.task}` : ""}, version ${v.version}, ${APPROVAL_LABEL[v.approval].toLowerCase()}. Kept in the Output Library.`].join(" ");
  return {
    category: "project_knowledge",
    kind: "context",
    title: v.title.slice(0, 160),
    content: content.slice(0, 2000),
    tags: ["output-library", v.format, ...(v.project ? [v.project] : [])].map((t) => t.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^[^a-z0-9]+/, "").slice(0, 40)).filter(Boolean),
    area: "projects",
    private: false,
    projectId: null,
    goalId: null,
    workflowId: v.workflow?.slice(0, 120) ?? null,
    taskKey: null,
    errorClass: null,
    sensitivity: "internal",
    source: { kind: "document", ref: outputRef(o), url: https(v.sourceUrl) ?? https(v.runUrl) },
    runId: null,
    ttlDays: null,
  };
}
