#!/usr/bin/env node
// Why did CI fail? Prints the failed jobs and steps of a run and only the log lines around the errors,
// so nobody (person or Claude) downloads or reads a whole log. Uses `gh api` (REST) only.
//   npm run ci:diagnose               latest failed run on the current branch
//   npm run ci:diagnose -- 123456789  that run
//   npm run ci:diagnose -- --pr 571   latest failed run for that pull request's branch
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Infrastructure, not code: re-running after the cause clears is the fix.
const INFRA = [
  [/The operation was canceled|exceeded the maximum execution time|timed? ?out/i, "timeout or cancelled"],
  [/No space left on device/i, "runner disk full"],
  [/ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up|502 Bad Gateway|503 Service|504 Gateway/i, "network or GitHub outage"],
  [/rate limit/i, "API rate limit"],
  [/runner .*(lost|shutdown)|lost communication with the server/i, "runner lost"],
];
const ERROR = /##\[error\]|error(\[E\d+\])?:|\bERR!|\bFAIL\b|✗|×|failed|panicked|AssertionError|Expected|Received|Traceback|exit code [1-9]/i;

const stripTime = (line) => line.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z ?/, "");

/** Lines around error markers, deduplicated and capped. */
export function errorExcerpt(log, { context = 3, max = 80 } = {}) {
  const lines = log.split("\n").map(stripTime);
  const keep = new Set();
  lines.forEach((l, i) => {
    if (ERROR.test(l)) for (let j = Math.max(0, i - context); j <= Math.min(lines.length - 1, i + context); j++) keep.add(j);
  });
  const picked = [...keep].sort((a, b) => a - b);
  const tail = picked.slice(-max);
  const out = [];
  let prev = -2;
  for (const i of tail) {
    if (i !== prev + 1) out.push("  …");
    out.push(lines[i]);
    prev = i;
  }
  return out.join("\n");
}

/** "infra: <why>" when the log matches a known infrastructure failure, otherwise "code". */
export function classifyFailure(text) {
  const hit = INFRA.find(([re]) => re.test(text));
  return hit ? `infra: ${hit[1]}` : "code (or test) failure";
}

const gh = (path) => execFileSync("gh", ["api", path], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const ghJson = (path) => JSON.parse(gh(path));

function repo() {
  const url = execFileSync("git", ["remote", "get-url", "origin"], { encoding: "utf8" }).trim();
  const m = url.match(/github\.com[:/]([^/]+\/[^/.]+?)(\.git)?$/) ?? url.match(/\/git\/([^/]+\/[^/.]+?)(\.git)?$/);
  return m ? m[1] : "khaneilcampbell/ai-ops-atlas";
}

function findRun(r, args) {
  if (/^\d+$/.test(args[0] ?? "")) return ghJson(`repos/${r}/actions/runs/${args[0]}`);
  let branch;
  const pr = args.indexOf("--pr");
  if (pr >= 0) branch = ghJson(`repos/${r}/pulls/${args[pr + 1]}`).head.ref;
  else branch = execFileSync("git", ["branch", "--show-current"], { encoding: "utf8" }).trim();
  const runs = ghJson(`repos/${r}/actions/runs?branch=${encodeURIComponent(branch)}&per_page=30`).workflow_runs;
  const failed = runs.find((x) => x.conclusion === "failure");
  if (!failed) {
    const latest = runs[0];
    console.log(latest ? `No failed run on ${branch}. Latest: ${latest.name} ${latest.status} ${latest.conclusion ?? ""}` : `No runs on ${branch}.`);
    process.exit(0);
  }
  return failed;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = repo();
  const run = findRun(r, process.argv.slice(2));
  console.log(`${run.name} #${run.run_number} on ${run.head_branch} (${run.head_sha.slice(0, 7)}): ${run.conclusion}\n${run.html_url}`);
  const jobs = ghJson(`repos/${r}/actions/runs/${run.id}/jobs?per_page=100`).jobs.filter((j) => j.conclusion === "failure");
  if (!jobs.length) console.log("No failed jobs (cancelled or still running).");
  for (const job of jobs.slice(0, 3)) {
    const steps = (job.steps ?? []).filter((s) => s.conclusion === "failure").map((s) => s.name);
    console.log(`\n■ ${job.name}\n  failed step: ${steps.join(", ") || "(none recorded)"}`);
    let log = "";
    try {
      log = gh(`repos/${r}/actions/jobs/${job.id}/logs`);
    } catch {
      console.log("  (log not available yet)");
      continue;
    }
    console.log(`  looks like: ${classifyFailure(log)}\n${errorExcerpt(log)}`);
  }
  if (jobs.length > 3) console.log(`\n…and ${jobs.length - 3} more failed jobs. Fix these first.`);
  console.log("\nNext: fix the cause, run the same check locally (npm run check:changed), then push. Re-run only for infra failures.");
}
