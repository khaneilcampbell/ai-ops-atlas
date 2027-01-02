#!/usr/bin/env node
// Engineering queue check (ATLAS-BRIDGE-001, docs/engineering-queue/README.md).
//
//   npm run eng:next -- rows.json [--platform claude_code] [--claim <prompt-id> --session <https link>]
//   npm run eng:next -- rows.json --approve <prompt-id> --revision <rev>   (the atlas-approve skill)
//   npm run eng:next -- rows.json --verify <prompt-id> --revision <rev>    (read-back after the write)
//
// rows.json is what the n8n connector's get_data_table_rows returned for `atlas_prompt_inbox_pilot`
// ({"rows":[...]} or a bare array). Prints every problem, why each task waits, and the next task. With
// --claim it prints the conditional update to send back through the connector. Never connects to n8n
// or any network service: the session that read the rows does the writing. Logic: src/engineering/queue.ts.
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";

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

const { planQueue, claimUpdate, approvalCheck, approvalPersisted } = await import("../src/engineering/queue.ts");
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const file = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
if (!file) {
  console.error("Usage: npm run eng:next -- rows.json [--platform claude_code] [--claim <prompt-id> --session <https link>]");
  process.exit(2);
}
const raw = JSON.parse(readFileSync(file, "utf8"));
const rows = Array.isArray(raw) ? raw : raw.rows;
if (!Array.isArray(rows)) { console.error("No rows in that file."); process.exit(2); }
const verify = opt("--verify");
if (verify) {
  const ok = approvalPersisted(rows, verify, opt("--revision") ?? "");
  console.log(ok ? `VERIFIED  ${verify} is approved at ${opt("--revision")}.` : `NOT VERIFIED  ${verify} doesn't carry approval ${opt("--revision")}.`);
  process.exit(ok ? 0 : 1);
}
const approve = opt("--approve");
if (approve) {
  const d = approvalCheck(rows, approve, opt("--revision") ?? "");
  if (d.kind === "rejected") { console.log(`REJECTED  ${approve}`); for (const r of d.reasons) console.log(`  - ${r}`); process.exit(1); }
  const waits = d.waitsOn.length ? `Still waits on: ${d.waitsOn.join("; ")}.` : "No open dependencies.";
  if (d.kind === "already") { console.log(`ALREADY APPROVED  ${approve} at ${d.task.revision}. Nothing to write. ${waits}`); process.exit(0); }
  console.log(`APPROVABLE  ${approve} · ${d.task.title} · ${d.task.revision}. ${waits}`);
  console.log(`Write (status sync workflow batch item):\n${JSON.stringify({ prompt_id: d.update.match.prompt_id, old_status: d.update.match.status, ...d.update.set }, null, 2)}`);
  process.exit(0);
}
const plan = planQueue(rows, opt("--platform") ?? "claude_code");

for (const t of plan.tasks) for (const p of t.problems) console.log(`${p.severity === "error" ? "error  " : "warning"}  ${t.promptId || "(no id)"} ${p.field}: ${p.message}`);
for (const p of plan.problems) console.log(`${p.severity === "error" ? "error  " : "warning"}  ${p.promptId} ${p.field}: ${p.message}`);
console.log("");
for (const w of plan.waiting) console.log(`waits    ${w.promptId}: ${w.reason}`);
console.log("");
if (!plan.next) console.log("Next: nothing is approved and ready.");
else {
  const n = plan.next;
  console.log(`Next: ${n.promptId} · ${n.title} · revision ${n.revision} · priority ${n.priority}`);
  if (n.acceptanceCriteria.length) console.log(`Acceptance: ${n.acceptanceCriteria.join("; ")}`);
}
const claim = opt("--claim");
if (claim) {
  const t = plan.next?.promptId === claim ? plan.next : null;
  if (!t) { console.error(`\n${claim} isn't the next eligible task; nothing to claim.`); process.exit(1); }
  console.log(`\nClaim (send through the n8n connector, update rows matching all conditions):\n${JSON.stringify(claimUpdate(t, opt("--session") ?? ""), null, 2)}`);
}
process.exit(plan.problems.some((p) => p.severity === "error") ? 1 : 0);
