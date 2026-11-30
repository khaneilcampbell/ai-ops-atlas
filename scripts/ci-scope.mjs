#!/usr/bin/env node
// Which checks a change needs. Used by CI (.github/workflows/ci.yml, codeql.yml) and by
// `npm run check:changed`, so a laptop and GitHub decide the same way.
//
// It only ever narrows work when it is sure. Anything unknown, a failed git call, a deleted or renamed
// file, or a change to the build or CI setup itself means "full": every check runs.
// No dependencies, so CI can run it before `npm ci`.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Changing any of these can change what every check does, so they always mean a full run.
const FULL = [
  /^\.github\/workflows\/(ci|codeql)\.yml$/,
  /^scripts\/ci-scope\.mjs$/,
  /^package(-lock)?\.json$/,
  /^(tsconfig[^/]*|vite\.config|vitest\.config|eslint\.config)\.[a-z]+$/,
];

// Words people read and nothing imports. Only added or edited files count: a deleted or renamed doc
// can break a test that checks a linked file exists (src/modules/modules.test.ts).
// changelog.d is read by scripts/release-notes.test.mjs, which the docs check still runs.
const DOCS = [/\.md$/i, /^docs\/.*\.(png|jpe?g|gif|svg|webp|txt)$/i, /^LICENSE$/];
const NOT_DOCS = [/^(src|server|functions|catalog|ops|apps|public)\//, /^docs\/intelligence-hub\//];

// What the Rust desktop shell is built from. src/manage/agents.json is compiled in with include_str!.
const RUST = [
  /^src-tauri\//,
  /^ops\/security\/glib-regression\//,
  /^src\/manage\/agents\.json$/,
  /^rust-toolchain(\.toml)?$/,
  /\.rs$/,
  /(^|\/)Cargo\.(toml|lock)$/,
];

const WORKFLOWS = [/^\.github\//];

const any = (patterns, file) => patterns.some((p) => p.test(file));

/**
 * @param {{status: string, file: string}[]} entries  `git diff --name-status` rows (status A, M, D, R…, C…)
 * @returns {{full: boolean, docsOnly: boolean, web: boolean, rust: boolean, workflows: boolean, reason: string}}
 */
export function classify(entries) {
  const all = { full: true, docsOnly: false, web: true, rust: true, workflows: true };
  if (!Array.isArray(entries)) return { ...all, reason: "no file list" };
  if (entries.length === 0) return { ...all, reason: "no changed files found" };
  if (entries.length > 300) return { ...all, reason: `${entries.length} files changed` };
  const fullHit = entries.find((e) => any(FULL, e.file));
  if (fullHit) return { ...all, reason: `${fullHit.file} changes how checks run` };

  const isDoc = (e) => /^[AM]$/.test(e.status) && any(DOCS, e.file) && !any(NOT_DOCS, e.file);
  const docsOnly = entries.every(isDoc);
  return {
    full: false,
    docsOnly,
    web: !docsOnly,
    rust: entries.some((e) => any(RUST, e.file)),
    workflows: entries.some((e) => any(WORKFLOWS, e.file)),
    reason: docsOnly ? "documentation only" : `${entries.length} files changed`,
  };
}

/** Parses `git diff --name-status` output. Renames and copies keep both paths. */
export function parseNameStatus(text) {
  const out = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const [status, ...paths] = line.split("\t");
    for (const file of paths) out.push({ status: status[0], file });
  }
  return out;
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });

/**
 * The changed files to classify.
 * - CI on a pull request: actions/checkout makes a merge commit, so HEAD^1 is the base branch and the
 *   diff is exactly what the pull request changes (checkout needs fetch-depth: 2).
 * - Locally: everything since the merge base with origin/main, committed or not, plus new files.
 */
export function changedEntries({ ci = !!process.env.GITHUB_ACTIONS, base } = {}) {
  if (ci) return parseNameStatus(git("diff", "--name-status", "-M", base ?? "HEAD^1", "HEAD"));
  const from = base ?? git("merge-base", "origin/main", "HEAD").trim();
  const tracked = parseNameStatus(git("diff", "--name-status", "-M", from));
  const untracked = git("ls-files", "--others", "--exclude-standard")
    .split("\n")
    .filter(Boolean)
    .map((file) => ({ status: "A", file }));
  return [...tracked, ...untracked];
}

export function scope({ event = process.env.GITHUB_EVENT_NAME, base } = {}) {
  // Only pull requests are narrowed. main, releases, schedules and manual runs check everything.
  if (process.env.GITHUB_ACTIONS && event !== "pull_request") {
    return { ...classify(null), reason: `${event || "unknown"} event checks everything` };
  }
  try {
    return classify(changedEntries({ base }));
  } catch (err) {
    return { ...classify(null), reason: `could not list changed files (${err.message.split("\n")[0]})` };
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const baseArg = process.argv.indexOf("--base");
  const result = scope({ base: baseArg > 0 ? process.argv[baseArg + 1] : undefined });
  const lines = [
    `full=${result.full}`,
    `docs_only=${result.docsOnly}`,
    `web=${result.web}`,
    `rust=${result.rust}`,
    `workflows=${result.workflows}`,
  ];
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines.join("\n") + "\n");
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `Change scope: ${lines.join(", ")} (${result.reason})\n`);
  }
  if (process.argv.includes("--json")) console.log(JSON.stringify(result));
  else console.log(`${lines.join(" ")}  # ${result.reason}`);
}
