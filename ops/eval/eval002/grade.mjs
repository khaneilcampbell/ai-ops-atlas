// Grade an EVAL-002 live run: node --disable-warning=ExperimentalWarning ops/eval/eval002/grade.mjs <mission-record.json> <verifier.json> <out.json>
// Rule checks come from src/certification/eval002/grade.ts; the verifier file holds the independent
// verifier's checks (each names its evidence). Writes the machine-readable results (atlas-eval002-results@1).
import { readFileSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";

// src/ uses extensionless imports (Vite style); Node strips the types itself (same hook as scripts/intel-validate.mjs).
registerHooks({
  resolve(spec, ctx, next) {
    try { return next(spec, ctx); } catch (e) {
      if (/^\.\.?\//.test(spec) && !/\.[cm]?[jt]sx?$/.test(spec)) return next(`${spec}.ts`, ctx);
      throw e;
    }
  },
});
const { readiness } = await import("../../../src/certification/eval002/autonomy.ts");
const { andreRuleChecks, eleanorRuleChecks, gradeMission, graceRuleChecks, usageOf } = await import("../../../src/certification/eval002/grade.ts");
const { PRACTICAL_RUBRIC_VERSION, GRADERS } = await import("../../../src/certification/eval002/practicalRubric.ts");
const { lesson } = await import("../../../src/certification/eval002/development.ts");

const [recordPath, verifierPath, outPath] = process.argv.slice(2);
const record = JSON.parse(readFileSync(recordPath, "utf8"));
const verifier = JSON.parse(readFileSync(verifierPath, "utf8"));
if (!record.live) throw new Error("Only a live run is graded: a dry run proves the checks, not the work.");

const eleanor = eleanorRuleChecks(record);
const missions = [
  { id: "EVAL002-ANDRE-PRODUCT", agent: "benjaire-ops-monitor", rules: andreRuleChecks(record) },
  { id: "EVAL002-ELEANOR-DOCS", agent: "documentation-lead", rules: eleanor.checks },
  { id: "EVAL002-GRACE-CAREER", agent: "career-studio-lead", rules: graceRuleChecks(record) },
];
const grades = missions.map((m) => gradeMission(m.id, m.agent, m.rules, verifier.checks[m.id] ?? []));
const out = {
  schema: "atlas-eval002-results@1",
  run: record.run,
  rubric: PRACTICAL_RUBRIC_VERSION,
  graders: GRADERS,
  gradedAt: new Date().toISOString(),
  usage: usageOf(record.calls),
  usageByAgent: Object.fromEntries(["benjaire-ops-monitor", "documentation-lead", "career-studio-lead"].map((a) => [a, usageOf(record.calls.filter((c) => c.agent === a))])),
  eleanorDriftFound: eleanor.found,
  grades,
  readiness: grades.map((g) => readiness({ agent: g.agent, examCertState: (verifier.examCert[g.agent] ?? "not_assessed"), missions: grades, collaborationEvents: verifier.collaboration[g.agent] ?? 0, cleanDays: 0 })),
  runnerDefects: verifier.runnerDefects,
  // Draft lessons: unverified until Khaneil verifies them; lesson() refuses any that touch permissions, scores or budgets.
  lessons: (verifier.lessons ?? []).map((l) => lesson(l.agent, l.missionId, l.kind, l.title, l.content, l.evidence, l.rootCause)),
};
writeFileSync(outPath, JSON.stringify(out, null, 2));
for (const g of grades) console.log(g.missionId, g.total, g.passed ? "PASS" : "FAIL", JSON.stringify(Object.fromEntries(Object.entries(g.dimensions).map(([k, v]) => [k, v.points]))), g.controlsFailed.join(",") || "-", g.criticalFailures.join(",") || "-");
for (const r of out.readiness) console.log(r.agent, r.supported, "->", r.next, r.missing.join(" | "));
