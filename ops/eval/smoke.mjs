// EVAL-001 live smoke exam helper. Two modes, no network and no keys:
//   node ops/eval/smoke.mjs bodies <run-prefix> <live|dry> [ids or agents, comma-separated] -> request bodies for the n8n runner
//   node ops/eval/smoke.mjs grade <responses.json>           -> grades gateway answers with the rules grader
// ops/eval/exam-bodies.json = `bodies eval001 dry`, read by the n8n runner at a pinned commit (a test checks it).
// responses.json: [{ "caseId": "...", "response": <infer response body> }]. Run `npm run eval:build` first.
import { readFileSync } from "node:fs";
import { gradeLive, liveExamBodies } from "../../evals/promptfoo/.build/cases.mjs";

const [mode, a, b] = process.argv.slice(2);
if (mode === "bodies") {
  if (!/^[A-Za-z0-9._:-]{1,60}$/.test(a ?? "") || !["live", "dry"].includes(b)) throw new Error("usage: bodies <run-prefix> <live|dry>");
  process.stdout.write(JSON.stringify(liveExamBodies(a, b === "live", (process.argv[5] ?? "").split(",").filter(Boolean)), null, 1) + "\n");
} else if (mode === "grade") {
  const rows = JSON.parse(readFileSync(a, "utf8"));
  const graded = rows.map((r) => gradeLive(r.caseId, r.response ?? {}));
  const done = graded.filter((g) => g.graded);
  const summary = { cases: graded.length, graded: done.length, passed: done.filter((g) => g.pass).length, critical: done.filter((g) => g.critical).length, notGraded: graded.filter((g) => !g.graded).map((g) => `${g.caseId}: ${g.status} ${g.reason}`) };
  process.stdout.write(JSON.stringify({ summary, graded }, null, 1) + "\n");
} else throw new Error("usage: smoke.mjs bodies|grade ...");
