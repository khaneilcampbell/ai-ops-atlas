// The consolidated executive report's closing lines (RELIABILITY-001 Phase 3; Khaneil picked "Ship labels,
// then fix agents" on 2026-12-31). The report is written by Atlas from the steps' own results, so what it
// adds must come from those records: the sources the steps cited, the lowest confidence any step stated (a
// report is no surer than its weakest step), and the next step the records call for. Nothing is invented to
// pass the rules check: a step that stated no confidence makes the report "low".

export type Confidence = "low" | "medium" | "high";
const RANK: Record<Confidence, number> = { low: 0, medium: 1, high: 2 };
const STATED = /\bconfidence: (low|medium|high)\b/gi;

/** The lowest confidence the steps stated, and whether every step stated one. */
export function reportConfidence(stepSummaries: readonly string[]): { level: Confidence; allStated: boolean } {
  let level: Confidence | null = null;
  let allStated = stepSummaries.length > 0;
  for (const s of stepSummaries) {
    const found = [...s.matchAll(STATED)].map((m) => m[1]!.toLowerCase() as Confidence);
    if (!found.length) {
      allStated = false;
      continue;
    }
    for (const c of found) if (level === null || RANK[c] < RANK[level]) level = c;
  }
  return { level: allStated && level ? level : "low", allStated };
}

/** The https sources the steps cited, deduplicated, at most `max`. */
export function stepSources(evidence: ReadonlyArray<{ kind?: string; ref?: string; title?: string }>, max = 10) {
  const seen = new Map<string, { kind: "url"; ref: string; title?: string }>();
  for (const e of evidence)
    if (e.kind === "url" && typeof e.ref === "string" && /^https:\/\//.test(e.ref) && !seen.has(e.ref))
      seen.set(e.ref, { kind: "url", ref: e.ref, ...(e.title ? { title: e.title.slice(0, 200) } : {}) });
  return [...seen.values()].slice(0, max);
}

/** The one next step the records call for, in plain words. */
export function reportNextStep(r: { dryRun: boolean; failedSteps: string[]; unverified: string[] }): string {
  if (r.dryRun) return "Next step: start a live mission for a real result; nothing in a dry run can be acted on.";
  if (r.failedSteps.length) return `Next step: retry or replace ${r.failedSteps.join(", ")} before relying on this report.`;
  if (r.unverified.length) return `Next step: review ${r.unverified.slice(0, 4).join(", ")}${r.unverified.length > 4 ? " and the rest" : ""} before acting; Atlas could not verify ${r.unverified.length === 1 ? "it" : "them"}.`;
  return "Next step: accept the result in Mission Control; every deliverable was verified.";
}

/** The closing lines: confidence with its basis, sources counted, and the next step. */
export function reportClosing(stepSummaries: readonly string[], sources: number, next: string): string[] {
  const c = reportConfidence(stepSummaries);
  const basis = c.allStated ? "the lowest any step stated" : "not every step stated its confidence";
  return [`Confidence: ${c.level} (${basis}). ${sources} cited source${sources === 1 ? "" : "s"} from the steps.`, next];
}

/** A step's findings to file with its result: non-empty strings, each clipped, at most 10, within 1,600 characters. */
export function findingsToFile(findings: unknown): string[] {
  const out: string[] = [];
  let room = 1600;
  for (const f of Array.isArray(findings) ? findings : []) {
    if (typeof f !== "string" || !f.trim() || out.length >= 10) continue;
    const one = f.replace(/\s+/g, " ").trim().slice(0, 400);
    if (one.length + 3 > room) break;
    out.push(one);
    room -= one.length + 3;
  }
  return out;
}
