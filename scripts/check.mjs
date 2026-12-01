#!/usr/bin/env node
// Local checks that match CI, so problems show up before a push.
//   npm run check:fast     lint + types + tests affected by your changes (about 1 minute)
//   npm run check:changed  what CI will run for your changes (scripts/ci-scope.mjs decides)
//   npm run check:full     everything the required CI jobs run, Rust included when cargo is installed
// Stops at the first failure and prints how long each step took.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { scope } from "./ci-scope.mjs";

const mode = process.argv[2] ?? "fast";
const hasCargo = spawnSync("cargo", ["--version"], { stdio: "ignore" }).status === 0;
const base = () => {
  const r = spawnSync("git", ["merge-base", "origin/main", "HEAD"], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : "HEAD";
};

const npx = (...args) => ["npx", ...args];
const STEPS = {
  lint: ["Lint", npx("eslint", ".")],
  types: ["Type check", ["npm", "run", "typecheck"]],
  affected: ["Tests affected by your changes", () => npx("vitest", "run", "--changed", base(), "--passWithNoTests")],
  tests: ["All tests", npx("vitest", "run")],
  changelog: ["Changelog files", npx("vitest", "run", "scripts/release-notes.test.mjs")],
  python: ["Benjaire production tests", ["python3", "-m", "unittest", "discover", "-s", "ops/benjaire-production", "-p", "test_*.py"]],
  build: ["App bundle", npx("vite", "build")],
  web: ["Web bundle", npx("vite", "build"), { VITE_ATLAS_WEB: "1" }],
  rustFmt: ["Rust format", ["cargo", "fmt", "--manifest-path", "src-tauri/Cargo.toml", "--check"]],
  clippy: ["Rust lint", ["cargo", "clippy", "--manifest-path", "src-tauri/Cargo.toml", "--all-targets", "--", "-D", "warnings"]],
  rustTest: ["Rust tests", ["cargo", "test", "--manifest-path", "src-tauri/Cargo.toml"]],
};
const RUST = hasCargo ? ["rustFmt", "clippy", "rustTest"] : [];

function plan() {
  if (mode === "fast") return ["lint", "types", "affected"];
  if (mode === "full") return ["lint", "types", "tests", "python", "build", "web", ...RUST];
  if (mode === "changed") {
    const s = scope();
    console.log(`Change scope: ${s.reason}${s.rust ? ", Rust" : ""}`);
    if (s.docsOnly) return ["changelog"];
    const steps = ["lint", "types", s.full ? "tests" : "affected"];
    if (s.rust && !hasCargo) console.log("Rust changed but cargo is not installed; CI will run the Rust checks.");
    return s.rust ? [...steps, ...RUST] : steps;
  }
  console.error(`Unknown mode "${mode}". Use fast, changed or full.`);
  process.exit(2);
}

const results = [];
for (const key of plan()) {
  const [label, cmdOrFn, env] = STEPS[key];
  const [cmd, ...args] = typeof cmdOrFn === "function" ? cmdOrFn() : cmdOrFn;
  console.log(`\n▶ ${label}: ${cmd} ${args.join(" ")}`);
  const start = Date.now();
  // The Tauri build script expects the web bundle folder; CI makes an empty one the same way.
  if (key === "rustFmt" && !existsSync("dist/index.html")) {
    mkdirSync("dist", { recursive: true });
    writeFileSync("dist/index.html", "");
  }
  const r = spawnSync(cmd, args, { stdio: "inherit", env: { ...process.env, ...env } });
  const secs = ((Date.now() - start) / 1000).toFixed(1);
  results.push(`${r.status === 0 ? "✓" : "✗"} ${label} (${secs}s)`);
  if (r.status !== 0) {
    console.log(`\n${results.join("\n")}\n\n${label} failed. Fix it, then re-run only this step.`);
    process.exit(r.status ?? 1);
  }
}
console.log(`\n${results.join("\n")}`);
