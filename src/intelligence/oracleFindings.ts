// Oracle job results into memory, behind a free accuracy filter (Khaneil, 2026-12-31: "Choose B but add
// like a filter process to determine its accuracy", then "Use the 6 rules as proposed"). A finding that
// passes every rule is saved as trusted memory; one that fails any rule goes to Knowledge review,
// unverified, for Khaneil to approve or reject. Only a finding holding a credential is never stored.
// No model is called.
//
//   1 rechecked  the job finished, and (for the readiness review) Atlas's own rerun of the rules agreed
//   2 grounded   code computed it from Atlas's records, or it cites a source a fact check supported
//   3 clean      no credential, no instruction-like text, no claim of spend, publishing or outside contact
//   4 new        the same text isn't already in memory (the caller's hash check; a repeat refreshes it)
//   5 dated      a finding with a count expires after 7 days, so agents don't lean on old numbers
//   6 private    a private topic, or a confidential or restricted job, always goes to Khaneil's review

import { screenPassage, type KnowledgeDomain } from "./knowledgeIntake";

/**
 * Cloud jobs whose findings are computed by code from Atlas's records (a model at most ranks them).
 * engineering.repo_health is left out: its list mixes code findings with Claude's recommendations.
 */
export const CODE_COMPUTED_WORK: ReadonlySet<string> = new Set(["operations.cloud_review", "operations.executive_assessment"]);

export const DATED_DAYS = 7;
export const MAX_FINDINGS = 20;
// Any count (a number standing alone, not part of a date, id or name like n8n) describes the state at one moment: it expires.
const DATED = /(?<![\w-])\d+(?![\w-])/;
const ACTED = /\b(I|we|Atlas|the agent) (spent|paid|bought|published|posted|emailed|messaged|deployed|changed the price|sent)\b/i;
const CITED = /\[S\d+\]/;

export interface FindingInput {
  text: string;
  work: string;
  /** The job reported "completed". */
  completed: boolean;
  /** Atlas's rerun of the same rules (recheck.ts): true or false where one applies, undefined where none does. */
  recheckAgreed?: boolean;
  /** For a finding a model wrote: whether a fact check supported its cited sources. */
  factCheckSupported?: boolean;
  /** The job's classification. Confidential and restricted results always go to review. */
  classification?: string;
}

export type FilterResult =
  /** Never stored anywhere: it holds a credential. */
  | { kind: "refused"; reason: string }
  | { kind: "trusted" | "review"; text: string; domain: KnowledgeDomain; failed: string[]; expiresInDays: number | null; held: boolean };

/** Rules 1, 2, 3, 5 and 6. Rule 4 (already in memory) is the caller's hash check. */
export function filterFinding(f: FindingInput): FilterResult {
  const raw = f.text.trim();
  if (!raw) return { kind: "refused", reason: "empty" };
  // The same screen Knowledge intake uses: credentials are never kept; private topics and
  // instruction-like text are kept only for Khaneil.
  const open = screenPassage(raw, false);
  if (open.kind === "drop" && /^holds /.test(open.reason)) return { kind: "refused", reason: open.reason };
  const kept = screenPassage(raw, true);
  const text = kept.kind === "keep" ? kept.text : raw.slice(0, 1200);
  const domain: KnowledgeDomain = kept.kind === "keep" ? kept.domain : "operational_lessons";

  const failed: string[] = [];
  let held = false;
  if (!f.completed) failed.push("rechecked: the job didn't finish");
  else if (f.recheckAgreed === false) failed.push("rechecked: Atlas's own rerun reached a different result");
  if (!CODE_COMPUTED_WORK.has(f.work) && !(CITED.test(raw) && f.factCheckSupported === true)) failed.push("grounded: written by a model without a fact-checked source");
  if (open.kind === "quarantine") {
    failed.push(`clean: ${open.reason}`);
    held = true;
  }
  if (ACTED.test(raw)) failed.push("clean: claims money was spent, something was sent or something was published");
  if (open.kind === "drop") {
    failed.push(`private: ${open.reason}`);
    held = true;
  }
  if (f.classification === "confidential" || f.classification === "restricted") {
    failed.push(`private: ${f.classification} results go to your review`);
    held = true;
  }
  return { kind: failed.length ? "review" : "trusted", text, domain, failed, expiresInDays: DATED.test(raw) ? DATED_DAYS : null, held };
}
