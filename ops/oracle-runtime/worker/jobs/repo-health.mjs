// Samuel Asante's repository health report (ENG-REPO-001, Khaneil 2026-12-21), run on the cloud worker so it
// needs no Mac. The worker holds no GitHub or model key: the site reads GitHub with its read-only key, makes the
// one Claude call through the intelligence gateway, checks every claim against the facts, and answers here.
// This module only asks for that answer and writes it up.

const SEV = { high: "High", medium: "Medium", low: "Low", info: "Info" };
const usd = (v) => `$${(typeof v === "number" && Number.isFinite(v) ? v : 0).toFixed(4)}`;
const cites = (c) => (Array.isArray(c?.cites) && c.cites.length ? ` _(${c.cites.join(", ")})_` : "");
const list = (items, fmt) => (Array.isArray(items) && items.length ? items.map(fmt) : ["- None."]);

/** Turns the site's answer into the report the worker hands back. Pure, so it can be tested offline. */
export function toRepoReport(answer, meta = {}) {
  const calls = answer?.state === "dry_run" || answer?.state === "refused" || !answer?.model ? 0 : 1;
  if (answer?.state !== "answered") {
    return { error: `Samuel's report didn't finish (${answer?.state ?? "no answer"}): ${answer?.reason ?? "the site gave no reason."}`, model_calls: calls };
  }
  const f = answer.facts ?? {};
  const a = answer.assessment ?? {};
  const u = answer.usage ?? {};
  const findings = Array.isArray(f.findings) ? f.findings : [];
  const lines = [
    `# Repository health: ${answer.repo}`,
    "",
    `**${a.maturity ?? "Maturity not stated"}.** ${a.summary ?? ""}`.trim(),
    "",
    `Read from GitHub at ${f.collectedAt ?? "an unrecorded time"} (${f.requests ?? 0} requests, read-only). Run on cloud worker ${meta.workerId ?? "?"}, execution ${meta.executionId ?? "?"}, never on Khaneil's computers.`,
    "",
    "## Facts from GitHub",
    ...list(f.facts, (x) => `- **${x.id}** ${x.label}: ${x.value}`),
    ...(Array.isArray(f.unavailable) && f.unavailable.length ? ["", `Not readable this run: ${f.unavailable.join(", ")}.`] : []),
    "",
    "## Findings computed in code",
    ...list(findings, (x) => `- **${x.id}** ${SEV[x.severity] ?? x.severity}: ${x.title}. ${x.detail}`),
    "",
    "## Claude's assessment (every claim cites a fact or finding)",
    "### Strengths",
    ...list(a.strengths, (c) => `- ${c.text}${cites(c)}`),
    "### Risks",
    ...list(a.risks, (c) => `- ${c.severity ? `${SEV[c.severity] ?? c.severity}: ` : ""}${c.text}${cites(c)}`),
    "### Recommendations, most important first",
    ...list(a.recommendations, (c) => `- ${c.text}${c.effort ? ` (effort: ${c.effort})` : ""}${cites(c)}`),
    "### Unknowns",
    ...list(a.unknowns, (t) => `- ${t}`),
    ...(a.dropped ? ["", `${a.dropped} claim(s) cited nothing Atlas read and were left out.`] : []),
    "",
    "## Cost",
    `Model ${answer.model ?? "?"}: ${u.input_tokens ?? 0} input and ${u.output_tokens ?? 0} output tokens, ${usd(u.cost_usd)} (gateway record ${answer.log_id ?? "?"}).`,
  ];
  const high = findings.filter((x) => x.severity === "high").length;
  const recs = Array.isArray(a.recommendations) ? a.recommendations : [];
  const summary = `${answer.repo}: ${a.maturity ?? "health report"}. ${findings.length} code finding(s) (${high} high), ${recs.length} recommendation(s). One Claude call, ${usd(u.cost_usd)}, on cloud worker ${meta.workerId ?? "?"}.`;
  const out = [
    ...findings.filter((x) => x.severity === "high" || x.severity === "medium").map((x) => `${x.title} (${x.id})`),
    ...recs.map((c) => c.text),
  ];
  return { summary, findings: out.slice(0, 20), markdown: lines.join("\n"), model_calls: 1 };
}

export async function repoHealth({ job, api, meta }) {
  await api("context", { job_id: job.job_id });
  // attempts 1: a retry could pay for a second Claude call. The mission engine retries the whole task instead.
  const answer = await api("infer", { job_id: job.job_id, live: true }, { attempts: 1 });
  return toRepoReport(answer, meta);
}
