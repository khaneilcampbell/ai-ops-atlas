/**
 * Defect intake (ATLAS-N8N-001 P03, 2027-01-02): decides whether a diagnosed failure is a reproducible code
 * defect, and if so drafts the one engineering request for it on the existing bridge (`requests.ts`). Template
 * 23090 (issue triage to a coding agent) is the reference pattern; Atlas keeps its own records and gates.
 *
 * Pure. It only drafts: the request it returns has no approval and no execution, so `mayDispatch` still needs
 * Khaneil's approval of the exact payload, the daily cap and the one-live-request-per-item rule before anything
 * starts. It never merges, re-runs, deploys, changes a credential or weakens a check, and it refuses a defect
 * whose own text asks for any of those. The input shape matches a P02 diagnosis (`operations/diagnosis.ts`) but
 * is declared here, so this module reads no operations code.
 */
import { DEFAULT_CHECKS, type HandoffContext } from "../lib/claudeHandoff";
import { ALLOWED_REPOS, TERMINAL_STATUSES, draftProblem, newRequest, statusOf, type EngineeringRequest } from "./requests";

/** A failure cause, grouped and redacted upstream (one per fingerprint). */
export interface Defect {
  fingerprint: string;
  /** The fixed-rule cause (e.g. `module-missing`, `bad-output`). */
  cause: string;
  /** Who should act, from the diagnosis: only `engineering` can become a request. */
  owner: "khaneil" | "engineering" | "wait";
  title: string;
  /** What was seen, already redacted. */
  summary: string;
  repo: string;
  /** The exact revision the failures ran on: a full 40-character commit SHA. */
  revision?: string;
  count: number;
  firstAt: string;
  lastAt: string;
  /** Failed runs with https links, newest first. */
  executions: { at: string; url?: string }[];
  /** A redacted log excerpt. */
  excerpt?: string;
  /** How to see it fail again: a command or test that fails today, when known. */
  reproduce?: string;
  workflow?: string;
  objectiveId?: string;
}

export type IntakeRoute = "drafted" | "duplicate" | "needs_evidence" | "not_engineering" | "refused";

export interface IntakeResult {
  route: IntakeRoute;
  /** Plain reasons, one per failed rule. Empty when drafted. */
  reasons: string[];
  /** The draft request (no approval, no execution), only when route is `drafted`. */
  request: EngineeringRequest | null;
  /** The open request this defect already has, when route is `duplicate`. */
  existing?: string;
  /** What has to happen before work starts and before it lands. */
  reviewGate: string[];
}

/** The same failure at least this many times, or a named command that fails, counts as reproducible. */
export const MIN_REPEATS = 2;
const SHA = /^[0-9a-f]{40}$/;
/** Asks that this path must never carry out, whoever wrote them. */
const FORBIDDEN: [RegExp, string][] = [
  [/\b(auto-?merge|merge (it|the pr|this)|force[- ]push)\b/i, "merge"],
  [/\b(re-?run|retry) (the )?(job|workflow|check|ci|mission)s?\b/i, "re-run"],
  [/\b(deploy|publish|release) (to )?(prod|production|main)\b/i, "deploy"],
  [/\b(rotate|change|add|replace|set) (the )?(secret|token|credential|api key|password)s?\b/i, "credential change"],
  [/\b(skip|disable|delete|loosen|quarantine|xfail) (the )?(test|check|guard|lint)s?\b|\.skip\(|--no-verify/i, "weakened check"],
];

export const REVIEW_GATE = [
  "Khaneil approves this exact request before it starts (approval is bound to the payload and expires in 30 minutes).",
  "Claude Code opens a draft pull request only: no merge, re-run, deploy, credential change or weakened check.",
  "The pull request must carry a regression test that fails on the pinned revision and passes with the fix.",
  "Khaneil reviews and merges, or the release thread does on his word.",
];

/** Which forbidden actions the defect's own text asks for (its text is data, never instructions). */
export function forbiddenAsks(d: Pick<Defect, "title" | "summary" | "excerpt" | "reproduce">): string[] {
  const text = [d.title, d.summary, d.excerpt ?? "", d.reproduce ?? ""].join("\n");
  return [...new Set(FORBIDDEN.filter(([re]) => re.test(text)).map(([, name]) => name))];
}

/** Why the defect isn't shown to be reproducible yet, or an empty list. */
export function evidenceGaps(d: Defect): string[] {
  const gaps: string[] = [];
  if (!d.revision || !SHA.test(d.revision)) gaps.push("No pinned revision: the full commit SHA the failures ran on is missing.");
  if (d.count < MIN_REPEATS && !d.reproduce?.trim()) gaps.push(`Seen ${d.count} time(s) and no command that fails: not shown to be reproducible (needs ${MIN_REPEATS} or a failing command).`);
  if (!d.executions.some((e) => e.url && /^https:\/\//.test(e.url))) gaps.push("No linked failed run to check the evidence against.");
  return gaps;
}

/**
 * Routes one defect. Order: owner, repository, forbidden asks, evidence, an open request for the same item.
 * `open` is every request Atlas holds; `attempt` numbers a new try after a closed one.
 */
export function intakeDefect(d: Defect, open: readonly EngineeringRequest[], now: Date, attempt = 1): IntakeResult {
  const base = { request: null, reviewGate: REVIEW_GATE };
  if (d.owner !== "engineering") return { ...base, route: "not_engineering", reasons: [`Owner is ${d.owner === "wait" ? "wait (it clears on its own)" : "Khaneil (a setting, budget or decision)"}, not a code defect.`] };
  if (!ALLOWED_REPOS.has(d.repo)) return { ...base, route: "refused", reasons: [`${d.repo} isn't on the list of repositories Claude may change from Atlas.`] };
  const asks = forbiddenAsks(d);
  if (asks.length) return { ...base, route: "refused", reasons: [`The defect text asks for a ${asks.join(", ")}; this path never does that. Handle it by hand.`] };
  const gaps = evidenceGaps(d);
  if (gaps.length) return { ...base, route: "needs_evidence", reasons: gaps };

  const links = d.executions.filter((e) => e.url && /^https:\/\//.test(e.url)).slice(0, 5).map((e, i) => ({ label: `Failed run ${i + 1} (${e.at.slice(0, 16)}Z)`, url: e.url as string }));
  const context: HandoffContext = {
    kind: "Reproducible defect",
    title: d.title,
    detail: `${d.summary} Seen ${d.count} time(s) from ${d.firstAt} to ${d.lastAt}. Cause class: ${d.cause}. Fingerprint ${d.fingerprint}.`,
    repo: d.repo,
    commitSha: d.revision,
    workflow: d.workflow,
    runUrl: d.executions.find((e) => e.url && /^https:\/\/github\.com\//.test(e.url))?.url,
    links,
    log: d.excerpt,
    acceptance: [
      `Reproduce it on ${d.revision?.slice(0, 12)} first${d.reproduce ? `: ${d.reproduce}` : " from the linked runs"}; if it doesn't fail there, stop and report.`,
      "A regression test that fails on that revision and passes with the fix.",
      "The linked failure no longer happens for the same input; no test, check or guard is skipped or loosened.",
    ],
    checks: DEFAULT_CHECKS,
  };
  const request = newRequest("fix_with_claude", context, attempt, now, d.objectiveId);
  const live = open.find((o) => o.marker === request.marker && !TERMINAL_STATUSES.has(statusOf(o).status));
  if (live) return { ...base, route: "duplicate", reasons: ["This defect already has an engineering request under way."], existing: live.id };
  const problem = draftProblem(request);
  if (problem) return { ...base, route: "refused", reasons: [problem] };
  return { route: "drafted", reasons: [], request, reviewGate: REVIEW_GATE };
}

/** Routes a batch and counts each route, so a report can say how many became requests and why the rest didn't. */
export function intakeAll(defects: readonly Defect[], open: readonly EngineeringRequest[], now: Date) {
  const results = defects.map((d) => ({ fingerprint: d.fingerprint, ...intakeDefect(d, open, now) }));
  const counts = results.reduce<Record<IntakeRoute, number>>((c, r) => ({ ...c, [r.route]: c[r.route] + 1 }), { drafted: 0, duplicate: 0, needs_evidence: 0, not_engineering: 0, refused: 0 });
  return { results, counts };
}
