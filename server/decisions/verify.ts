// Independent verification of a decision's actions (docs/decision-action-outcome.md, step 3).
//
// n8n's report only says "reported succeeded". This module reads GitHub itself, with the site's
// read-only GITHUB_TOKEN (GET only, the draft-PR repositories only), and records what it found in
// atlas.action_verifications:
//   state_confirmed  the draft pull request exists on the approved branch, against main, changes
//                    exactly the one approved file (added), whose content hashes to the approved
//                    sha-256, and the site's checks on its head commit did not fail
//   accepted         Khaneil merged it (passed) or closed it without merging (not passed)
// Then it moves the decision along: all actions confirmed -> executed -> outcome under evaluation;
// every action accepted or turned down -> the outcome (from that evidence only) and a lesson
// marked unverified are written, and the decision closes. Nothing here writes to GitHub.

import type { Db } from "../data/db";
import { githubGetJson, GithubReadError, type GithubReadEnv } from "../engineering/github";
import { DRAFT_PR_REPOS } from "../../src/decisions/actions";
import { markExecution, recordOutcome } from "./engine";
import { sha256Hex, verification } from "./actions";

export const CHECKER = "atlas:github-read";
const OWNER_LOGIN = "khaneilcampbell";
const SHA = /^[0-9a-f]{40}$/;

export interface DraftPrParams {
  repo: string;
  base: string;
  branch: string;
  path: string;
  content_sha256: string;
}

/** What GitHub said, already reduced to the fields the judgment needs. */
export interface DraftPrFacts {
  pull: { number: number; state: string; draft: boolean; merged: boolean; mergedBy: string | null; headRef: string; headSha: string; baseRef: string; url: string } | null;
  files: { filename: string; status: string }[];
  contentSha256: string | null;
  checks: { name: string; status: string; conclusion: string | null }[];
}

export interface Judgment {
  /** true: confirmed; false: the change isn't what was approved; "pending": checks still running. */
  confirmed: boolean | "pending";
  failures: string[];
  checks: { passed: number; failed: string[]; pending: number };
  /** Khaneil's verdict on the result, read from GitHub: merged, closed unmerged, or not yet. */
  accepted: boolean | null;
}

const BAD_CONCLUSIONS = new Set(["failure", "timed_out", "cancelled", "action_required", "startup_failure", "stale"]);

/** Pure: compares GitHub's facts with the approved parameters. */
export function judgeDraftPr(p: DraftPrParams, reportedHeadSha: string | null, f: DraftPrFacts): Judgment {
  const failures: string[] = [];
  const pr = f.pull;
  if (!pr) failures.push("No pull request with the reported number.");
  else {
    if (pr.headRef !== p.branch) failures.push(`The pull request is from ${pr.headRef}, not the approved branch ${p.branch}.`);
    if (pr.baseRef !== p.base) failures.push(`The pull request targets ${pr.baseRef}, not ${p.base}.`);
    if (!pr.merged && pr.state === "open" && !pr.draft) failures.push("The pull request is not a draft.");
    if (reportedHeadSha && pr.headSha !== reportedHeadSha && !pr.merged) failures.push("The pull request's head commit has changed since n8n reported it.");
  }
  if (f.files.length !== 1) failures.push(`The pull request changes ${f.files.length} files; exactly one was approved.`);
  else {
    if (f.files[0].filename !== p.path) failures.push(`It changes ${f.files[0].filename}, not the approved ${p.path}.`);
    if (f.files[0].status !== "added") failures.push(`The file was ${f.files[0].status}, not added.`);
  }
  if (f.contentSha256 == null) failures.push("The page's content could not be read at the pull request's head.");
  else if (f.contentSha256 !== p.content_sha256) failures.push("The page's content is not the content Khaneil approved.");
  const failed = f.checks.filter((c) => c.status === "completed" && c.conclusion && BAD_CONCLUSIONS.has(c.conclusion)).map((c) => c.name);
  const pending = f.checks.filter((c) => c.status !== "completed").length;
  const passed = f.checks.length - failed.length - pending;
  if (failed.length) failures.push(`Site checks failed: ${failed.join(", ")}.`);
  const confirmed = failures.length ? false : pending ? "pending" : true;
  const accepted = pr && pr.merged ? pr.mergedBy === OWNER_LOGIN : pr && pr.state === "closed" ? false : null;
  return { confirmed, failures, checks: { passed, failed, pending }, accepted };
}

function str(v: unknown, max = 200): string {
  return typeof v === "string" ? v.slice(0, max) : "";
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/\s+/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Reads the four GitHub answers the judgment needs. Every field is parsed, nothing is trusted. */
export async function readDraftPr(env: GithubReadEnv, fetcher: typeof fetch, p: DraftPrParams, prNumber: number): Promise<DraftPrFacts> {
  if (!DRAFT_PR_REPOS.includes(p.repo)) throw new GithubReadError(`${p.repo} isn't a repository decisions may open pull requests on.`);
  if (!Number.isSafeInteger(prNumber) || prNumber <= 0) throw new GithubReadError("Bad pull request number.");
  const get = (path: string) => githubGetJson(env, fetcher, p.repo, path, "atlas-decisions");
  const raw = (await get(`/pulls/${prNumber}`)) as Record<string, unknown>;
  const head = (raw.head ?? {}) as Record<string, unknown>;
  const base = (raw.base ?? {}) as Record<string, unknown>;
  const headSha = str(head.sha, 40);
  const pull = {
    number: Number(raw.number) || prNumber,
    state: str(raw.state, 20),
    draft: raw.draft === true,
    merged: raw.merged === true || typeof raw.merged_at === "string",
    mergedBy: raw.merged_by && typeof raw.merged_by === "object" ? str((raw.merged_by as Record<string, unknown>).login, 80) || null : null,
    headRef: str(head.ref),
    headSha: SHA.test(headSha) ? headSha : "",
    baseRef: str(base.ref),
    url: /^https:\/\/github\.com\//.test(str(raw.html_url, 300)) ? str(raw.html_url, 300) : "",
  };
  const filesRaw = (await get(`/pulls/${prNumber}/files?per_page=30`)) as unknown[];
  const files = (Array.isArray(filesRaw) ? filesRaw : []).flatMap((x) =>
    x && typeof x === "object" ? [{ filename: str((x as Record<string, unknown>).filename, 300), status: str((x as Record<string, unknown>).status, 20) }] : [],
  );
  let contentSha256: string | null = null;
  if (pull.headSha && /^case-studies\/[a-z0-9][a-z0-9-]{2,79}\.(html|md)$/.test(p.path)) {
    try {
      const c = (await get(`/contents/${p.path}?ref=${pull.headSha}`)) as Record<string, unknown>;
      if (c.encoding === "base64" && typeof c.content === "string") contentSha256 = await sha256Hex(base64ToBytes(c.content));
    } catch (e) {
      if (!(e instanceof GithubReadError)) throw e;
    }
  }
  let checks: DraftPrFacts["checks"] = [];
  if (pull.headSha) {
    const cr = (await get(`/commits/${pull.headSha}/check-runs?per_page=50`)) as Record<string, unknown>;
    checks = (Array.isArray(cr.check_runs) ? cr.check_runs : []).flatMap((x) => {
      if (!x || typeof x !== "object") return [];
      const o = x as Record<string, unknown>;
      return [{ name: str(o.name, 120), status: str(o.status, 20), conclusion: typeof o.conclusion === "string" ? o.conclusion.slice(0, 30) : null }];
    });
  }
  return { pull, files, contentSha256, checks };
}

interface PendingRow {
  id: string;
  decision_id: string;
  mission_id: string | null;
  action_key: string;
  operation: string;
  state: string;
  params: unknown;
  result: unknown;
  confirmed: boolean;
  accepted: boolean;
}

const json = <T>(v: unknown, fallback: T): T => (v == null ? fallback : typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

export interface VerifyDeps {
  db: Db;
  env: GithubReadEnv;
  fetcher?: typeof fetch;
  now: number;
}

export type VerifyOutcome = { action: string; result: "confirmed" | "not_confirmed" | "pending" | "accepted" | "turned_down" | "unreadable"; detail?: string };

/**
 * Checks every reported action that isn't settled yet, and moves decisions along. Safe to run on
 * every tick: GitHub is read outside any transaction, and each write re-checks the action's state.
 */
export async function verifyPending(d: VerifyDeps, limit = 10): Promise<VerifyOutcome[]> {
  const [has] = await d.db.query<{ ok: boolean }>("SELECT to_regclass('atlas.action_verifications') IS NOT NULL AS ok");
  if (!has?.ok) return [];
  const rows = await d.db.query<PendingRow>(
    `SELECT a.id, a.decision_id, a.mission_id, a.action_key, a.operation, a.state, a.params, a.result,
            EXISTS (SELECT 1 FROM atlas.action_verifications v WHERE v.action_id = a.id AND v.level = 'state_confirmed' AND v.passed) AS confirmed,
            EXISTS (SELECT 1 FROM atlas.action_verifications v WHERE v.action_id = a.id AND v.level = 'accepted') AS accepted
       FROM atlas.mission_actions a
      WHERE a.operation = 'open_draft_pr' AND (a.state = 'reported' OR (a.state = 'verified' AND NOT EXISTS (
            SELECT 1 FROM atlas.action_verifications v WHERE v.action_id = a.id AND v.level = 'accepted')))
      ORDER BY a.updated_at LIMIT $1`,
    [Math.min(Math.max(limit, 1), 50)],
  );
  const out: VerifyOutcome[] = [];
  const touched = new Set<string>();
  for (const a of rows) {
    const p = json<DraftPrParams>(a.params, {} as DraftPrParams);
    const rep = json<{ prNumber?: number; headSha?: string | null }>(a.result, {});
    let facts: DraftPrFacts;
    try {
      facts = await readDraftPr(d.env, d.fetcher ?? fetch, p, Number(rep.prNumber));
    } catch (e) {
      out.push({ action: a.id, result: "unreadable", detail: e instanceof Error ? e.message : String(e) });
      continue;
    }
    const j = judgeDraftPr(p, rep.headSha ?? null, facts);
    const evidence = {
      repo: p.repo,
      prNumber: facts.pull?.number ?? null,
      prUrl: facts.pull?.url ?? null,
      headSha: facts.pull?.headSha ?? null,
      path: p.path,
      contentSha256: facts.contentSha256,
      checks: j.checks,
      failures: j.failures.slice(0, 10),
    };
    const result = await d.db.tx(async (t) => {
      const [cur] = await t.query<{ state: string }>("SELECT state FROM atlas.mission_actions WHERE id = $1 FOR UPDATE", [a.id]);
      if (!cur) return null;
      if (cur.state === "reported") {
        if (j.confirmed === "pending") return "pending" as const;
        await verification(t, a, "state_confirmed", j.confirmed, "github_read", evidence, CHECKER, j.confirmed ? "Atlas read GitHub: the draft pull request is exactly what was approved." : j.failures.join(" ").slice(0, 1000));
        await t.query("UPDATE atlas.mission_actions SET state = $2, finished_at = $3, error = $4, version = version + 1 WHERE id = $1", [
          a.id,
          j.confirmed ? "verified" : "verification_failed",
          new Date(d.now).toISOString(),
          j.confirmed ? null : j.failures.join(" ").slice(0, 900),
        ]);
        if (!j.confirmed) return "not_confirmed" as const;
      }
      if (j.accepted == null) return cur.state === "reported" ? ("confirmed" as const) : ("pending" as const);
      await verification(
        t,
        a,
        "accepted",
        j.accepted,
        "github_read",
        { ...evidence, merged: facts.pull?.merged ?? false, mergedBy: facts.pull?.mergedBy ?? null },
        CHECKER,
        j.accepted ? "Khaneil merged the pull request." : facts.pull?.merged ? "Merged, but not by Khaneil." : "Closed without merging.",
      );
      return j.accepted ? ("accepted" as const) : ("turned_down" as const);
    });
    if (result) {
      out.push({ action: a.id, result });
      touched.add(a.decision_id);
    }
  }
  for (const id of touched) await advanceDecision(d, id);
  return out;
}

/** Moves one decision along from its actions' verifications. */
export async function advanceDecision(d: VerifyDeps, decisionId: string): Promise<void> {
  const [dec] = await d.db.query<{ state: string; code: string; proposal_version: number; success_criteria: unknown }>(
    "SELECT state, code, proposal_version, success_criteria FROM atlas.decisions WHERE id = $1",
    [decisionId],
  );
  if (!dec || !["executing", "executed", "outcome_evaluation"].includes(dec.state)) return;
  const acts = await d.db.query<{ state: string; confirmed: boolean; accepted: boolean | null; pr: string | null }>(
    `SELECT a.state,
            EXISTS (SELECT 1 FROM atlas.action_verifications v WHERE v.action_id = a.id AND v.level = 'state_confirmed' AND v.passed) AS confirmed,
            (SELECT v.passed FROM atlas.action_verifications v WHERE v.action_id = a.id AND v.level = 'accepted' ORDER BY v.checked_at DESC LIMIT 1) AS accepted,
            (SELECT v.evidence->>'prUrl' FROM atlas.action_verifications v WHERE v.action_id = a.id AND v.level = 'state_confirmed' ORDER BY v.checked_at DESC LIMIT 1) AS pr
       FROM atlas.mission_actions a
      WHERE a.decision_id = $1 AND a.state <> 'cancelled' AND a.idempotency_key LIKE $2`,
    [decisionId, `${dec.code}:v${dec.proposal_version}:%`],
  );
  if (!acts.length || !acts.every((a) => a.confirmed)) return;
  if (dec.state === "executing") await markExecution(d.db, decisionId, "executed", CHECKER, "Atlas confirmed every action on GitHub.");
  if (dec.state !== "outcome_evaluation") await markExecution(d.db, decisionId, "outcome_evaluation", CHECKER, "Waiting for Khaneil to accept or turn down the result.");
  if (!acts.every((a) => a.accepted != null)) return;
  const accepted = acts.filter((a) => a.accepted).length;
  const prs = acts.map((a) => a.pr).filter(Boolean).join(", ");
  const outcome =
    accepted === acts.length
      ? `Accepted: Khaneil merged ${accepted === 1 ? "the pull request" : `all ${accepted} pull requests`} (${prs}). Verified on GitHub by Atlas; the success criteria beyond the merge are not measured yet.`
      : `Turned down: ${acts.length - accepted} of ${acts.length} pull requests closed without Khaneil merging them (${prs}).`;
  const lesson =
    accepted === acts.length
      ? "An approved, hash-bound draft pull request reached Khaneil and was accepted. Whether the page helped the career goal is not measured."
      : "The approved change was made as specified but not accepted. Ask Khaneil why before proposing a similar page.";
  await recordOutcome(d.db, decisionId, outcome, lesson, CHECKER, d.now);
}
