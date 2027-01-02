// Operation Cloud Independence: Andre's operational readiness review, run on the cloud worker with no model
// call. Works only from the records Atlas hands over for this job (server/runtime/api.ts context) and the
// worker's own measurements. Rules, not guesses: every finding names the record it came from.

const BAD = new Set(["degraded", "unavailable"]);
const n = (v) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const pct = (a, b) => (b > 0 ? Math.round((100 * a) / b) : 0);

export function review(ctx, host, meta) {
  const r = ctx?.records ?? {};
  const findings = [];
  const blockers = [];
  const recs = [];

  // Integrations and credentials (site health)
  const checks = Array.isArray(r.health?.checks) ? r.health.checks : [];
  for (const c of checks) if (BAD.has(c.state)) blockers.push(`${c.label}: ${c.state}. ${c.detail}`);
  const unknown = checks.filter((c) => c.state === "unknown").map((c) => c.label);
  if (r.health?.unavailable) blockers.push(`Site health couldn't be read: ${r.health.unavailable}`);
  const creds = Array.isArray(r.health?.credentials) ? r.health.credentials : [];
  const missingCreds = creds.filter((c) => c && c.configured === false).map((c) => c.label ?? c.id).filter(Boolean);
  const m = r.health?.metrics ?? {};
  if (typeof m.workflowSuccessRate === "number") findings.push(`n8n: ${Math.round(m.workflowSuccessRate * 100)}% of recent runs succeeded; ${n(m.workflowFailures24h)} failure(s) in 24 h.`);
  if (n(m.workflowFailures24h) > 0) recs.push(`Look at the ${n(m.workflowFailures24h)} n8n workflow failure(s) from the last 24 hours before starting new missions.`);

  // Database
  const missing = r.data?.schema?.missing;
  if (Array.isArray(missing) && missing.length) blockers.push(`Database migrations not applied: ${missing.join(", ")}.`);
  if (r.data?.unavailable) blockers.push(`Database health couldn't be read: ${r.data.unavailable}`);

  // Missions and the task queue
  const tasks = Array.isArray(r.open_tasks) ? r.open_tasks : [];
  const blocked = tasks.find((t) => t.state === "blocked");
  const waiting = tasks.filter((t) => ["pending", "ready", "awaiting_approval"].includes(t.state)).reduce((a, t) => a + n(t.n), 0);
  if (blocked) blockers.push(`${n(blocked.n)} mission task(s) are blocked.`);
  findings.push(`Open mission tasks: ${tasks.map((t) => `${t.state} ${n(t.n)}`).join(", ") || "none"}.`);
  if (waiting) recs.push(`${waiting} mission task(s) are waiting; clear approvals in Mission Control so work can move.`);
  const missions = Array.isArray(r.missions) ? r.missions : [];
  findings.push(`Missions by state: ${missions.map((x) => `${x.state} ${n(x.n)}`).join(", ") || "none recorded"}.`);

  // The runtime itself
  const rt = r.runtime ?? {};
  const online = (rt.workers ?? []).filter((w) => w.online).length;
  findings.push(`Cloud workers online: ${online}. Jobs queued ${n(rt.jobs?.queued)}, running ${n(rt.jobs?.running)}, failed in 24 h ${n(rt.jobs?.failed24h)}, expired in 24 h ${n(rt.jobs?.expired24h)}.`);
  if (n(rt.jobs?.expired24h) > 0) recs.push("Some cloud jobs expired without a report: check the worker's logs and the Oracle instance state.");

  // Host resources (measured)
  if (host.mem_total_mb) findings.push(`Worker host: memory ${Math.round(host.mem_used_mb)} of ${Math.round(host.mem_total_mb)} MB (${pct(host.mem_used_mb, host.mem_total_mb)}%), disk ${host.disk_used_gb?.toFixed?.(1) ?? "?"} of ${host.disk_total_gb?.toFixed?.(1) ?? "?"} GB, load ${host.load_1m ?? "?"}.`);
  if (host.disk_total_gb && pct(host.disk_used_gb, host.disk_total_gb) > 80) recs.push("Worker disk is over 80% full: prune Docker images (docker image prune).");

  if (unknown.length) recs.push(`Not yet proven (no recent evidence): ${unknown.join(", ")}.`);
  if (missingCreds.length) recs.push(`Credentials not set on the site: ${missingCreds.join(", ")}.`);
  if (!blockers.length) recs.unshift("No blockers found in the site's records: Atlas can take on its next mission.");

  const status = blockers.length ? "Blocked" : unknown.length ? "Ready with gaps" : "Ready";
  const summary = `Operational readiness: ${status}. ${blockers.length} blocker(s), ${recs.length} recommendation(s). Run entirely on cloud worker ${meta.workerId} (execution ${meta.executionId}), no model call, $0. Confidence: high (rules over Atlas's own records and the worker's measurements; no model).`;
  const lines = [
    `# ${meta.missionCode}: Operational readiness review`,
    "",
    `Prepared by Andre Thompson (Business Performance Analyst) on the Atlas cloud worker. No AI model was used.`,
    "",
    `| | |`,
    `| --- | --- |`,
    `| Status | **${status}** |`,
    `| Worker | ${meta.workerId} (Oracle Cloud, Always Free) |`,
    `| Execution | ${meta.executionId} |`,
    `| Started | ${meta.startedAt} |`,
    `| Finished | ${meta.finishedAt} |`,
    `| Records from | Atlas site, ${ctx?.generated_at ?? "unknown time"} |`,
    "",
    "## Blockers",
    ...(blockers.length ? blockers.map((b) => `- ${b}`) : ["- None found."]),
    "",
    "## Recommendations",
    ...recs.map((x, i) => `${i + 1}. ${x}`),
    "",
    "## What was checked",
    ...findings.map((f) => `- ${f}`),
    "",
    "## Evidence",
    `- Site health checks: ${checks.length}; database schema expected ${r.data?.schema?.expected ?? "?"}.`,
    `- Host measurements: ${Object.keys(host).sort().join(", ") || "none"}.`,
  ];
  return { summary, findings: [...blockers, ...recs].slice(0, 20), markdown: lines.join("\n") };
}
