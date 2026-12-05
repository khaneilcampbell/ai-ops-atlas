// Execution bundles: the outputs one agent produced in one workflow run, shown as one entry instead
// of several unrelated rows. A bundle is formed ONLY from a relationship the Library recorded:
//   1. the run link (n8n `/workflow/<id>/executions/<n>`, GitHub `/actions/runs/<n>`), which every
//      artifact of a run carries even when n8n gave each file its own execution id (n8n-1625-report,
//      n8n-1625-issues...), or
//   2. the same execution id, which artifacts sent in one ingest call share.
// Nothing is grouped by time, title or guesswork. Outputs without either stay single.

import type { OutputSummary, OutputVersion } from "./model";

/** The run a version came from, or null when nothing reliable was recorded. */
export function runOf(v: Pick<OutputVersion, "runUrl" | "execution">): { key: string; label: string; runUrl: string | null } | null {
  const url = v.runUrl ?? "";
  const n8n = /\/workflow\/([A-Za-z0-9]+)\/executions\/(\d+)/.exec(url);
  if (n8n) return { key: `n8n:${n8n[1]}:${n8n[2]}`, label: `n8n execution ${n8n[2]}`, runUrl: url };
  const gh = /github\.com\/[^/]+\/[^/]+\/actions\/runs\/(\d+)/.exec(url);
  if (gh) return { key: `gh:${gh[1]}`, label: `GitHub run ${gh[1]}`, runUrl: url };
  return v.execution ? { key: `exec:${v.execution}`, label: v.execution, runUrl: v.runUrl } : null;
}

/** The bundle key: one agent's outputs from one run. */
export function bundleKeyOf(v: Pick<OutputVersion, "runUrl" | "execution" | "agent">): string | null {
  const run = runOf(v);
  return run ? `${run.key}|${v.agent}` : null;
}

export interface Bundle {
  kind: "bundle";
  key: string;
  agent: string;
  workflow: string | null;
  task: string | null;
  runLabel: string;
  runUrl: string | null;
  producedAt: string;
  outputs: OutputSummary[];
  /** How many outputs in the bundle still wait for a person's approval. */
  awaiting: number;
}
export type LibraryEntry = { kind: "single"; output: OutputSummary } | Bundle;

/**
 * Groups a list into bundles where two or more outputs share a recorded run, keeping the list's
 * order (a bundle takes the place of its first member). Each output appears exactly once.
 */
export function groupBundles(outputs: OutputSummary[]): LibraryEntry[] {
  const byKey = new Map<string, OutputSummary[]>();
  for (const o of outputs) {
    const k = bundleKeyOf(o.latest);
    if (k) byKey.set(k, [...(byKey.get(k) ?? []), o]);
  }
  const placed = new Set<string>();
  const out: LibraryEntry[] = [];
  for (const o of outputs) {
    const k = bundleKeyOf(o.latest);
    const members = k ? byKey.get(k)! : [];
    if (!k || members.length < 2) {
      out.push({ kind: "single", output: o });
      continue;
    }
    if (placed.has(k)) continue;
    placed.add(k);
    const v = o.latest;
    const run = runOf(v)!;
    out.push({
      kind: "bundle",
      key: k,
      agent: v.agent,
      workflow: members.find((m) => m.latest.workflow)?.latest.workflow ?? null,
      task: members.find((m) => m.latest.task)?.latest.task ?? null,
      runLabel: run.label,
      runUrl: run.runUrl,
      producedAt: members.map((m) => m.latest.producedAt).sort().reverse()[0],
      outputs: members,
      awaiting: members.filter((m) => m.latest.approval === "awaiting").length,
    });
  }
  return out;
}

/**
 * Renditions: the same document in more than one format. Producers name them `<key>-pdf`,
 * `<key>-xlsx`, `<key>-sheet`, `<key>-workbook` (the self-reports do), so the family is the output
 * key without that format suffix. Only exact suffixes count; nothing else is merged.
 */
const RENDITION = /[-_](pdf|xlsx|xls|csv|json|md|markdown|sheet|workbook|spreadsheet|docx|html)$/i;
export const renditionFamily = (outputKey: string): string | null => (RENDITION.test(outputKey) ? outputKey.replace(RENDITION, "") : null);

/** Other outputs in the list that are renditions of this one. */
export function renditionsOf(o: OutputSummary, all: readonly OutputSummary[]): OutputSummary[] {
  const fam = renditionFamily(o.outputKey);
  return fam ? all.filter((x) => x.id !== o.id && renditionFamily(x.outputKey) === fam) : [];
}

/** Versions whose stored bytes are identical (same SHA-256): the duplicate the producer re-sent. */
export function duplicateOf(v: Pick<OutputVersion, "version" | "checksum">, history: readonly Pick<OutputVersion, "version" | "checksum">[]): number | null {
  if (!v.checksum) return null;
  const earlier = history.filter((h) => h.version < v.version && h.checksum === v.checksum).map((h) => h.version);
  return earlier.length ? Math.max(...earlier) : null;
}
