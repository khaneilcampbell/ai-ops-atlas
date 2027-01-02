// Yusuf Demir's executive assessment (ATLAS-EXEC-002, YUSUF-001 step 2), run on the cloud worker so it needs no
// Mac. The worker holds no database credential or model key: the site runs Yusuf's read-only tools, computes the
// gaps, makes the one reasoning call through the intelligence gateway (Claude Haiku, then Gemini's free tier), checks
// the answer against the gaps, and answers here. This module only asks for that answer and writes it up.
// It changes nothing: no task, mission, approval or setting.

const SEV = { high: "High", medium: "Medium", low: "Low" };
const usd = (v) => `$${(typeof v === "number" && Number.isFinite(v) ? v : 0).toFixed(4)}`;
const list = (items, fmt) => (Array.isArray(items) && items.length ? items.flatMap(fmt) : ["- None."]);
const approvalText = (a) => (a === "khaneil" ? "Khaneil approves" : "No approval needed (recommendation only)");

/** Turns the site's answer into the report the worker hands back. Pure, so it can be tested offline. */
/** One finding as a mission finding line. Yusuf's profile (src/executive/yusufProfile.ts parseExecFinding) reads this shape back. */
const flat = (v) => String(v ?? "").replace(/\s+/g, " ").trim();
export const findingLine = (x) => `${x.id} · ${x.severity} · ${x.approval === "khaneil" ? "needs Khaneil" : "no approval"}: ${flat(x.problem)} (owner ${x.owner})`;

export function toExecReport(answer, meta = {}) {
  const calls = answer?.state === "dry_run" || answer?.state === "refused" || !answer?.model ? 0 : 1;
  if (answer?.state !== "answered") {
    return { error: `Yusuf's assessment didn't finish (${answer?.state ?? "no answer"}): ${answer?.reason ?? "the site gave no reason."}`, model_calls: calls };
  }
  const f = answer.facts ?? {};
  const a = answer.assessment ?? {};
  const u = answer.usage ?? {};
  const findings = Array.isArray(a.findings) ? a.findings : [];
  const tools = Array.isArray(f.tools) ? f.tools : [];
  const lines = [
    "# Executive assessment: Atlas production gaps",
    "",
    a.summary ?? "",
    "",
    `Read from Atlas's records at ${f.collectedAt ?? "an unrecorded time"} by ${tools.filter((t) => t.state === "read").length} of ${tools.length} read-only tools. Run on cloud worker ${meta.workerId ?? "?"}, execution ${meta.executionId ?? "?"}, never on Khaneil's computers. Nothing was changed.`,
    "",
    "## Findings, most important first",
    ...list(findings, (x) => [
      `### ${x.rank}. ${x.id} · ${SEV[x.severity] ?? x.severity}`,
      `- Problem: ${x.problem}`,
      `- Evidence: ${(x.evidence ?? []).map((e) => `${e.id} (${e.label}: ${e.value})`).join("; ") || "none"}`,
      `- Impact: ${x.impact}`,
      `- Recommended action: ${x.action}`,
      ...(x.advice ? [`- Yusuf's note (model wording, not a fact): ${flat(x.advice)}`] : []),
      `- Owner: ${x.owner}`,
      `- Approval: ${approvalText(x.approval)}`,
      `- Done when: ${x.acceptance}`,
      ...(x.dependsOn?.length ? [`- Blocked by: ${x.dependsOn.join(", ")}`] : []),
      `- Ranked by: ${x.rankedBy === "model" ? "Yusuf's reasoning call" : "Atlas (not ranked by the model)"}`,
      "",
    ]),
    "## Decisions for Khaneil",
    ...list(a.decisions, (d) => [`- ${d.text} _(${d.gap})_`]),
    "",
    "## Tools read",
    ...list(tools, (t) => [`- ${t.name} (${t.source}): ${t.state}${t.note ? `, ${t.note}` : ""}, ${t.ms} ms${t.facts?.length ? `, facts ${t.facts.join(", ")}` : ""}`]),
    "",
    "## Facts from Atlas's records",
    ...list(f.facts, (x) => [`- **${x.id}** ${x.label}: ${x.value}`]),
    "",
    "## Unknowns",
    ...list(a.unknowns, (t) => [`- ${t}`]),
    ...(a.dropped || a.duplicates ? ["", `${a.dropped ?? 0} ranked item(s) named a gap Atlas didn't compute and ${a.duplicates ?? 0} repeated one; they were left out.`] : []),
    "",
    "## Model and cost",
    ...(Array.isArray(answer.fallback) && answer.fallback.length ? [`Tried first: ${answer.fallback.join(" ")}`] : []),
    answer.model
      ? `Model ${answer.model}: ${u.input_tokens ?? 0} input and ${u.output_tokens ?? 0} output tokens, ${usd(u.cost_usd)} (gateway record ${answer.log_id ?? "?"}).`
      : "No model call: Atlas computed no gaps to rank.",
  ];
  const high = findings.filter((x) => x.severity === "high").length;
  const ranked = findings.filter((x) => x.rankedBy === "model").length;
  const summary = `Executive assessment: ${findings.length} finding(s) (${high} high), ${ranked} ranked by ${answer.model ?? "no model"}, ${usd(u.cost_usd)}, on cloud worker ${meta.workerId ?? "?"}. ${answer.model ? "Confidence: medium (Atlas computed the gaps from its records; a model only ranked them)." : "Confidence: high (Atlas computed the gaps from its records; no model)."}`;
  return { summary, findings: findings.slice(0, 20).map(findingLine), markdown: lines.join("\n"), model_calls: answer.model ? 1 : 0 };
}

export async function executiveAssessment({ job, api, meta }) {
  await api("context", { job_id: job.job_id });
  // attempts 1: a retry could make a second model call. The mission engine retries the whole task instead.
  const answer = await api("infer", { job_id: job.job_id, live: true }, { attempts: 1 });
  return toExecReport(answer, meta);
}
