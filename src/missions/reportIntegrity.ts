/**
 * Report integrity: two checks Atlas runs on a step's completion report before it files deliverables
 * (Khaneil, 2026-12-22, "fix gaps and failures", from the ATLAS-008 organization report sample).
 *
 * 1. One report, several deliverables. A step that promises four deliverables used to file its whole report
 *    under each of them, so every copy then failed the reviewer's "distinct" check (ATLAS-008's costing:
 *    unit economics, break-even, revenue scenarios and start-up costs were one text filed four times).
 *    `deliverableSections` finds each deliverable's own section in the report, by a heading that names its
 *    label or key. Only when every promised deliverable has its own non-empty section does Atlas split; anything
 *    less files the whole report as before, and the reviewer's check still says so. Nothing is invented: text
 *    is only ever cut along the report's own headings.
 *
 * 2. A recommendation that contradicts an earlier ranking. ATLAS-008's final step picked the creator media kit,
 *    which Andre's go/no-go ranking two steps earlier had marked NO-GO, and nothing caught it.
 *    `noGoContradictions` reads the NO-GO candidates named in earlier results and flags a recommendation in
 *    this report that names one of them. It doesn't decide who is right: the result stays unverified and the
 *    contradiction is written into it, so Khaneil sees the disagreement instead of a quiet pick.
 *
 * Pure functions, no I/O. Logic only: screens never import from here directly.
 */

export interface DeliverableHead {
  key: string;
  label: string;
}

/** Words that don't identify a product. */
const FILLER = new Set(["a", "an", "the", "of", "for", "and", "or", "on", "at", "in", "to", "with", "is", "pack", "template", "templates", "kit", "set", "bundle", "etsy", "digital", "product", "products", "generic", "niche", "themed", "small"]);

const norm = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[\u2010-\u2015-]/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** A line that is a heading for this deliverable: "## Break-even analysis", "Break-even analysis:", "[break-even-analysis]". */
function headingIndex(lines: readonly string[], d: DeliverableHead): number {
  const names = [d.label, d.key, d.key.replace(/-/g, " ")].map(norm).filter(Boolean);
  return lines.findIndex((raw) => {
    const line = raw.trim();
    if (!line || line.length > 140) return false;
    const bare = norm(line.replace(/^#{1,6}\s*/, "").replace(/^\*\*|\*\*$/g, "").replace(/^\[|\]$/g, "").replace(/:\s*$/, ""));
    const marked = /^#{1,6}\s/.test(line) || /:\s*$/.test(line) || /^\[[^\]]+\]$/.test(line) || /^\*\*.+\*\*:?$/.test(line);
    return marked && names.some((n) => bare === n);
  });
}

/**
 * Each promised deliverable's own text, cut along the report's headings, or null when the report doesn't have
 * a non-empty section for every one of them. Text before the first heading is shared context (sources,
 * assumptions) and goes on top of every section, so no section loses the inputs its figures rest on.
 */
export function deliverableSections(summary: string, promised: readonly DeliverableHead[]): Record<string, string> | null {
  if (promised.length < 2) return null;
  const lines = summary.split("\n");
  const found = promised.map((d) => ({ d, at: headingIndex(lines, d) }));
  if (found.some((f) => f.at < 0)) return null;
  const starts = [...new Set(found.map((f) => f.at))];
  if (starts.length !== found.length) return null;
  const sorted = [...found].sort((a, b) => a.at - b.at);
  const preamble = lines.slice(0, sorted[0].at).join("\n").trim();
  const out: Record<string, string> = {};
  for (let i = 0; i < sorted.length; i++) {
    const end = i + 1 < sorted.length ? sorted[i + 1].at : lines.length;
    const body = lines.slice(sorted[i].at, end).join("\n").trim();
    // A heading with nothing under it isn't a deliverable.
    if (body.split("\n").slice(1).join("\n").trim().length < 20) return null;
    out[sorted[i].d.key] = preamble ? `${preamble}\n\n${body}` : body;
  }
  return out;
}

export interface EarlierResult {
  task_key: string;
  agent_id: string;
  summary: string;
}

/** Candidates an earlier result marked NO-GO: "2) creator media kit: NO-GO for now", "Stream overlays - no-go". */
export function noGoCandidates(text: string): string[] {
  const out: string[] = [];
  // "2) creator media kit: NO-GO", "(3) automation workflow template pack on Etsy at $19, no-go for now".
  const re = /(?:^|[\n;.]|\(?\d\)|\d\.)\s*([A-Za-z][A-Za-z0-9 '’\-/&$.]{2,90}?)\s*(?::|,|—|–|-|\bis\b|=)\s*no[\s-]?go\b/gi;
  for (const m of text.matchAll(re)) {
    const name = norm(m[1]).replace(/^(?:\d+\s+)?(?:candidate|option)\s+/, "");
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}

/** The words that name a candidate, without filler such as "pack" or "template". */
const keyWords = (name: string): string[] => norm(name).split(" ").filter((w) => w.length > 1 && !FILLER.has(w) && !/^\d+$/.test(w));

/** The report's recommendation: lines or sentences that say what it recommends, picks or would test. */
function recommendationText(summary: string): string {
  const sentences = summary.split(/(?<=[.!?])\s+|\n+/);
  const picks = sentences.filter((s) => /\b(recommend(?:ation|ed|s)?|we pick|pick(?:ed)?|run one test|go with|choose|chosen|launch|top pick)\b/i.test(s));
  return picks.join(" ");
}

/**
 * Plain-language contradictions between this report's recommendation and NO-GO calls in earlier results.
 * Empty when it agrees, names no NO-GO candidate, or says it is overriding the ranking on purpose (it then has to
 * name the ranking: "despite Andre's NO-GO", "overrides the ranking").
 */
export function noGoContradictions(summary: string, earlier: readonly EarlierResult[]): string[] {
  const rec = norm(recommendationText(summary));
  if (!rec) return [];
  const explained = /\b(despite|overrid\w*|against the ranking|disagree\w*)\b/i.test(summary) && /\bno[\s-]?go\b/i.test(summary);
  if (explained) return [];
  const out: string[] = [];
  for (const e of earlier) {
    for (const cand of noGoCandidates(e.summary)) {
      const words = keyWords(cand);
      if (!words.length) continue;
      const recWords = new Set(rec.split(" "));
      if (words.every((w) => recWords.has(w)))
        out.push(`The recommendation picks "${cand}", which the earlier ${e.task_key} result (${e.agent_id}) marked NO-GO, and doesn't say why it overrides that call.`);
    }
  }
  return [...new Set(out)];
}
