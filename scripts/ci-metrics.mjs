#!/usr/bin/env node
// CI numbers from GitHub's run history, for before/after comparisons (docs/development/ci.md).
//   npm run ci:metrics                 last 7 days, every workflow
//   npm run ci:metrics -- --days 3
// Wall time is run start to last update. GitHub's list API returns at most 1,000 runs per query, so a
// busy week is sampled from the newest runs; the output says how many it read.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const minutes = (run) => (Date.parse(run.updated_at) - Date.parse(run.run_started_at ?? run.created_at)) / 60000;
const quantile = (xs, q) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};

/** Groups runs by workflow and event and returns counts and wall-time quantiles in minutes. */
export function summarize(runs) {
  const groups = new Map();
  for (const run of runs) {
    const key = `${run.name}\t${run.event}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(run);
  }
  return [...groups.entries()]
    .map(([key, rs]) => {
      const [name, event] = key.split("\t");
      const done = rs.filter((r) => r.conclusion === "success" || r.conclusion === "failure").map(minutes);
      const count = (c) => rs.filter((r) => r.conclusion === c).length;
      return {
        name,
        event,
        runs: rs.length,
        success: count("success"),
        failure: count("failure"),
        cancelled: count("cancelled"),
        median: +quantile(done, 0.5).toFixed(1),
        p90: +quantile(done, 0.9).toFixed(1),
        wallMinutes: Math.round(done.reduce((a, b) => a + b, 0)),
      };
    })
    .sort((a, b) => b.runs - a.runs);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf("--days");
  const days = i > 0 ? Number(process.argv[i + 1]) : 7;
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const url = execFileSync("git", ["remote", "get-url", "origin"], { encoding: "utf8" }).trim();
  const repo = url.match(/github\.com[:/]([^/]+\/[^/.]+?)(\.git)?$/)?.[1] ?? "khaneilcampbell/ai-ops-atlas";
  const runs = [];
  for (let page = 1; page <= 10; page++) {
    const out = execFileSync("gh", ["api", `repos/${repo}/actions/runs?per_page=100&page=${page}&created=>=${since}`], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
    const batch = JSON.parse(out).workflow_runs;
    runs.push(...batch);
    if (batch.length < 100) break;
  }
  console.log(`${runs.length} runs since ${since}${runs.length >= 1000 ? " (GitHub's 1,000-run cap: newest runs only)" : ""}\n`);
  console.log("workflow | event | runs | ok | failed | cancelled | median min | p90 min | wall min");
  console.log("---|---|---|---|---|---|---|---|---");
  for (const s of summarize(runs)) {
    console.log([s.name, s.event, s.runs, s.success, s.failure, s.cancelled, s.median, s.p90, s.wallMinutes].join(" | "));
  }
}
