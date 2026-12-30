// Yusuf Demir's executive assessment (ATLAS-EXEC-002, YUSUF-001; Khaneil's card 2026-12-30: Claude Haiku), run on
// the cloud worker so it needs no Mac. The worker holds no database credential or model key: the site reads
// Atlas's records, computes the gaps, makes the one Claude Haiku call through the intelligence gateway, checks
// every priority against the facts, and answers here. This module only asks for that answer and writes it up.
// It changes nothing: no task, mission, approval or setting.

const SEV = { high: "High", medium: "Medium", low: "Low" };
const usd = (v) => `$${(typeof v === "number" && Number.isFinite(v) ? v : 0).toFixed(4)}`;
const cites = (c) => (Array.isArray(c?.cites) && c.cites.length ? ` _(${c.cites.join(", ")})_` : "");
const list = (items, fmt) => (Array.isArray(items) && items.length ? items.map(fmt) : ["- None."]);

/** Turns the site's answer into the report the worker hands back. Pure, so it can be tested offline. */
export function toExecReport(answer, meta = {}) {
  const calls = answer?.state === "dry_run" || answer?.state === "refused" || !answer?.model ? 0 : 1;
  if (answer?.state !== "answered") {
    return { error: `Yusuf's assessment didn't finish (${answer?.state ?? "no answer"}): ${answer?.reason ?? "the site gave no reason."}`, model_calls: calls };
  }
  const f = answer.facts ?? {};
  const a = answer.assessment ?? {};
  const u = answer.usage ?? {};
  const gaps = Array.isArray(f.gaps) ? f.gaps : [];
  const priorities = Array.isArray(a.priorities) ? a.priorities : [];
  const lines = [
    "# Executive assessment: Atlas production gaps",
    "",
    a.summary ?? "",
    "",
    `Read from Atlas's records at ${f.collectedAt ?? "an unrecorded time"} (read-only). Run on cloud worker ${meta.workerId ?? "?"}, execution ${meta.executionId ?? "?"}, never on Khaneil's computers. Nothing was changed.`,
    "",
    "## Priorities, most important first (Yusuf's ranking; every one cites a fact or gap)",
    ...list(priorities, (p) => `- ${SEV[p.severity] ?? p.severity}: ${p.text} Owner: ${p.owner}.${p.nextAction ? ` Next: ${p.nextAction}` : ""}${cites(p)}`),
    "",
    "## Decisions for Khaneil",
    ...list(a.decisions, (d) => `- ${d.text}${cites(d)}`),
    "",
    "## Gaps computed in code",
    ...list(gaps, (g) => `- **${g.id}** ${SEV[g.severity] ?? g.severity}: ${g.title}. ${g.detail}`),
    "",
    "## Facts from Atlas's records",
    ...list(f.facts, (x) => `- **${x.id}** ${x.label}: ${x.value}`),
    ...(Array.isArray(f.unavailable) && f.unavailable.length ? ["", `Not readable this run: ${f.unavailable.join(", ")}.`] : []),
    "",
    "## Unknowns",
    ...list(a.unknowns, (t) => `- ${t}`),
    ...(a.dropped ? ["", `${a.dropped} item(s) cited nothing Atlas read, or named an owner Atlas doesn't have, and were left out.`] : []),
    "",
    "## Cost",
    `Model ${answer.model ?? "?"}: ${u.input_tokens ?? 0} input and ${u.output_tokens ?? 0} output tokens, ${usd(u.cost_usd)} (gateway record ${answer.log_id ?? "?"}).`,
  ];
  const high = gaps.filter((g) => g.severity === "high").length;
  const summary = `Executive assessment: ${gaps.length} gap(s) found in code (${high} high), ${priorities.length} ranked priorit${priorities.length === 1 ? "y" : "ies"}. One Claude call, ${usd(u.cost_usd)}, on cloud worker ${meta.workerId ?? "?"}.`;
  const findings = [...priorities.map((p) => `${p.text} (owner ${p.owner})`), ...gaps.filter((g) => g.severity !== "low").map((g) => `${g.title} (${g.id})`)];
  return { summary, findings: findings.slice(0, 20), markdown: lines.join("\n"), model_calls: 1 };
}

export async function executiveAssessment({ job, api, meta }) {
  await api("context", { job_id: job.job_id });
  // attempts 1: a retry could pay for a second Claude call. The mission engine retries the whole task instead.
  const answer = await api("infer", { job_id: job.job_id, live: true }, { attempts: 1 });
  return toExecReport(answer, meta);
}
