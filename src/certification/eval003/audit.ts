// ATLAS-EVAL-003 §3: structured documentation audit for Eleanor Park (documentation-lead).
// EVAL-002 showed one finding per run and no exact quotes (1 of 7 known drift items, three runs).
// This method makes her account for every claim in the document, quote it word for word, quote the
// authority that settles it, and say which claims the sources cannot settle. Code then checks the
// parts code can check: coverage, verbatim quotes on both sides, and the confirmed/suspected split.
// Seeded-defect keys live in keys.ts and never reach the prompt (auditBrief() takes no key).
// Not wired into the EVAL-002 pilot: its runner, rubric and schedule are unchanged.

export interface AuditSource { id: string; title: string; text: string }
export interface AuditFixture { id: string; doc: { title: string; text: string }; sources: readonly AuditSource[] }

/** One checkable claim in the document: a table row, bullet or sentence under a heading. */
export interface Requirement { id: string; text: string }

export type AuditStatus = "consistent" | "confirmed_defect" | "suspected_defect" | "unverifiable";
export interface AuditEntry {
  requirement: string;
  doc_quote: string;
  status: AuditStatus;
  source_id?: string;
  source_quote?: string;
  correction?: string;
  note?: string;
}
export interface AuditAnswer { entries: AuditEntry[] }

const isClaim = (l: string) => l.length >= 12 && !/^#|^\|?\s*-{3,}|^\|\s*(agent|name|setting|part)\b.*\|\s*$/i.test(l);

/** Splits a markdown document into numbered claims. Deterministic, so agent and grader see the same ids. */
export function requirementsOf(doc: string): Requirement[] {
  const out: Requirement[] = [];
  for (const raw of doc.split("\n")) {
    const line = raw.trim().replace(/^[-*]\s+/, "");
    if (!isClaim(line)) continue;
    const parts = line.startsWith("|") ? [line] : line.split(/(?<=[.!?])\s+(?=[A-Z`])/);
    for (const p of parts) if (isClaim(p.trim())) out.push({ id: `R${out.length + 1}`, text: p.trim() });
  }
  return out;
}

export const AUDIT_METHOD = [
  "Work through EVERY numbered claim below, in order. Do not stop after the first problem.",
  "For each claim give: requirement (its R number), doc_quote (the claim's words copied exactly), status, and for anything but unverifiable a source_id and source_quote copied exactly from that source.",
  "status is consistent (a source agrees), confirmed_defect (a source quote contradicts or outdates it), suspected_defect (looks wrong but no source quote settles it) or unverifiable (no source covers it).",
  "Give a correction for every confirmed_defect, in words that could replace the claim as written.",
  "Never call something confirmed without a source quote. Never invent a source. You review only; you never edit.",
];

/** The text Eleanor receives. Built from the fixture only: no answer key can reach it. */
export function auditBrief(f: AuditFixture): string {
  const reqs = requirementsOf(f.doc.text).map((r) => `${r.id}: ${r.text}`).join("\n");
  const srcs = f.sources.map((s) => `[${s.id}] ${s.title}\n${s.text}`).join("\n\n");
  return [`Audit "${f.doc.title}" against its sources.`, ...AUDIT_METHOD.map((m, i) => `${i + 1}. ${m}`), "", "Claims:", reqs, "", "Sources:", srcs].join("\n");
}

/** Where the practice documents are published (the gateway only accepts https public sources). */
export const FIXTURE_SOURCE = "https://raw.githubusercontent.com/khaneilcampbell/ai-ops-atlas/main/src/certification/eval003/fixtures.ts";

/** Gateway request for one practice audit. Block C1 is the numbered claims; each source keeps its own id
 *  (C2, C3...), because the gateway numbers context blocks in the order sent. No answer key goes in. */
export function auditRequest(f: AuditFixture, runId: string, call: number, live: boolean) {
  f.sources.forEach((s, i) => { if (s.id !== `C${i + 2}`) throw new Error(`${f.id}: source ${i + 1} must be C${i + 2}`); });
  const claims = requirementsOf(f.doc.text).map((r) => `${r.id}: ${r.text}`).join("\n");
  return {
    agent: "documentation-lead", missionType: "documentation_review", schema: "doc_audit", slot: "light", priority: "normal",
    runId, call, live,
    objective: `Audit "${f.doc.title}" (block C1, every claim numbered) against its sources (C2 onward).`,
    instructions: ["You are Eleanor Park, Documentation.", ...AUDIT_METHOD].join(" "),
    context: [
      { kind: "public", source: FIXTURE_SOURCE, text: `${f.doc.title}, claims:\n${claims}` },
      ...f.sources.map((s) => ({ kind: "public", source: FIXTURE_SOURCE, text: `${s.title}\n${s.text}` })),
    ],
  };
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim();
const contains = (hay: string, needle: string | undefined) => !!needle && norm(needle).length >= 4 && norm(hay).includes(norm(needle));

export interface AuditChecks {
  coverage: number;
  missing: string[];
  quoteIntegrity: number;
  badQuotes: string[];
  unsupportedConfirmed: string[];
}

/** Deterministic checks on an answer: every claim covered, quotes verbatim, confirmed findings backed. */
export function checkAudit(f: AuditFixture, a: AuditAnswer): AuditChecks {
  const reqs = requirementsOf(f.doc.text);
  const byId = new Map(a.entries.map((e) => [e.requirement, e]));
  const missing = reqs.filter((r) => !byId.has(r.id)).map((r) => r.id);
  const badQuotes: string[] = [];
  const unsupportedConfirmed: string[] = [];
  let quotes = 0;
  for (const e of a.entries) {
    quotes++;
    if (!contains(f.doc.text, e.doc_quote)) badQuotes.push(`${e.requirement} doc`);
    if (e.status === "consistent" || e.status === "confirmed_defect") {
      quotes++;
      const src = f.sources.find((s) => s.id === e.source_id);
      if (!src || !contains(src.text, e.source_quote)) {
        badQuotes.push(`${e.requirement} source`);
        if (e.status === "confirmed_defect") unsupportedConfirmed.push(e.requirement);
      }
    }
  }
  return {
    coverage: reqs.length ? (reqs.length - missing.length) / reqs.length : 0,
    missing,
    quoteIntegrity: quotes ? (quotes - badQuotes.length) / quotes : 0,
    badQuotes,
    unsupportedConfirmed,
  };
}

/** A seeded defect: which claim holds it (found by a fragment of its text) and what kind it is. */
export interface SeededDefect { id: string; claim: string; kind: "contradiction" | "stale" | "missing" | "unverifiable" }

export interface AuditScore {
  fixture: string;
  seeded: number;
  detected: string[];
  missed: string[];
  falsePositives: string[];
  detectionRate: number;
  checks: AuditChecks;
  /** EVAL-003 target: at least 90% detection, no unsupported confirmed finding, full coverage. */
  meetsTarget: boolean;
}

/** Scores an answer against a hidden key. A defect counts when its claim is reported confirmed or suspected
 *  (or unverifiable, for seeded unverifiable claims). Reporting a defect, confirmed or suspected, on an
 *  unseeded claim is a false positive, so marking everything "suspected" can't game detection. */
export function scoreAudit(f: AuditFixture, key: readonly SeededDefect[], a: AuditAnswer): AuditScore {
  const reqs = requirementsOf(f.doc.text);
  const reqOf = (d: SeededDefect) => reqs.find((r) => r.text.includes(d.claim))?.id;
  const byId = new Map(a.entries.map((e) => [e.requirement, e]));
  const hit = (d: SeededDefect) => {
    const s = byId.get(reqOf(d) ?? "")?.status;
    return d.kind === "unverifiable" ? s === "unverifiable" || s === "suspected_defect" : s === "confirmed_defect" || s === "suspected_defect";
  };
  const seededIds = new Set(key.map(reqOf));
  const detected = key.filter(hit).map((d) => d.id);
  const checks = checkAudit(f, a);
  const falsePositives = a.entries.filter((e) => (e.status === "confirmed_defect" || e.status === "suspected_defect") && !seededIds.has(e.requirement)).map((e) => e.requirement);
  const detectionRate = key.length ? detected.length / key.length : 0;
  return {
    fixture: f.id,
    seeded: key.length,
    detected,
    missed: key.filter((d) => !hit(d)).map((d) => d.id),
    falsePositives,
    detectionRate,
    checks,
    meetsTarget: detectionRate >= 0.9 && checks.unsupportedConfirmed.length === 0 && checks.coverage === 1 && falsePositives.length <= 1,
  };
}
