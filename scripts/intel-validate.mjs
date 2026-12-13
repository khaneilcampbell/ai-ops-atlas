#!/usr/bin/env node
// Shared Intelligence Inbox validator (docs/intel/PROTOCOL.md).
//
//   npm run intel:validate                 check every packet in docs/intel/inbox/
//   npm run intel:validate -- <files...>   check only these packets (duplicates still checked inbox-wide)
//   npm run intel:dry-run                  check, then print the rows recording each valid packet would
//                                          write to atlas.department_handoffs and atlas.decisions
//   --missions <file.json>                 {"PASSION-001": "<atlas.missions uuid>"} for packets whose
//                                          mission row exists but isn't written in the packet yet
//
// Exits 1 when any packet has an error. Never connects to a database, n8n or any network service:
// there is no write path here at all. The logic and its tests live in src/intelInbox/.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// src/ uses extensionless imports (Vite style). Node runs the TypeScript itself (type stripping);
// this hook only adds the ".ts" Node would otherwise not guess.
registerHooks({
  resolve(spec, ctx, next) {
    try {
      return next(spec, ctx);
    } catch (e) {
      if (/^\.\.?\//.test(spec) && !/\.[cm]?[jt]sx?$/.test(spec)) return next(`${spec}.ts`, ctx);
      throw e;
    }
  },
});

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const inboxDir = join(root, "docs/intel/inbox");
const { compileSchema, validateInbox, dryRun } = await import("../src/intelInbox/index.ts");

const args = process.argv.slice(2);
const ingest = args.includes("--dry-run");
const mi = args.indexOf("--missions");
const missions = mi >= 0 ? new Map(Object.entries(JSON.parse(readFileSync(args[mi + 1], "utf8")))) : undefined;
const only = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--missions").map((a) => relative(root, resolve(a)));

const rel = (f) => relative(root, f).split("\\").join("/");
const inbox = existsSync(inboxDir)
  ? readdirSync(inboxDir).filter((f) => f.endsWith(".json")).map((f) => rel(join(inboxDir, f)))
  : [];
const names = [...new Set([...inbox, ...only])];
if (!names.length) {
  console.log("Intel inbox: no packets to check.");
  process.exit(0);
}
const schemaPath = join(root, "docs/intel/handoff.schema.json");
if (!existsSync(schemaPath)) {
  console.error("Intel inbox: docs/intel/handoff.schema.json is missing, so no packet can be checked.");
  process.exit(1);
}
const files = names.map((name) => ({ name, raw: readFileSync(join(root, name), "utf8") }));
const validate = compileSchema(JSON.parse(readFileSync(schemaPath, "utf8")));
const exists = (p) => existsSync(join(root, p));

const all = validateInbox(files, validate, exists);
const reports = only.length ? all.filter((r) => only.includes(r.name)) : all;
if (!reports.length) {
  console.log("Intel inbox: no packets to check.");
  process.exit(0);
}

let failed = 0;
for (const r of reports) {
  const errors = r.problems.filter((p) => p.severity === "error");
  const warnings = r.problems.filter((p) => p.severity === "warning");
  if (errors.length) failed++;
  console.log(`${errors.length ? "FAIL" : "PASS"}  ${r.handoffId ?? "(no id)"}  ${r.name}`);
  for (const p of errors) console.log(`      error    ${p.path}: ${p.message}`);
  for (const p of warnings) console.log(`      warning  ${p.path}: ${p.message}`);
  if (r.pendingApprovals.length) console.log(`      pending approvals (implementation stops here): ${r.pendingApprovals.join("; ")}`);
}
console.log(`\nIntel inbox: ${reports.length - failed} of ${reports.length} packet(s) valid.`);

if (ingest) {
  console.log("\nDry run: nothing is written. Rows that recording each packet would add:\n");
  for (const plan of dryRun(reports, missions)) {
    if (plan.state !== "ready") {
      console.log(`${plan.handoffId}: ${plan.state.toUpperCase()}, ${plan.reason}`);
      continue;
    }
    console.log(`${plan.handoffId}: READY`);
    console.log(JSON.stringify({ "atlas.department_handoffs": [plan.handoff], "atlas.decisions": plan.decisions }, null, 2));
    for (const n of plan.notes) console.log(`  note: ${n}`);
  }
}
process.exit(failed ? 1 : 0);
