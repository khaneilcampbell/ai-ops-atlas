// Atlas System Health Check: the logic of the daily n8n workflow "Atlas · System Health Check".
// A pure file with no imports: ops/health-check/build-n8n.mjs pastes it into the workflow's Code
// nodes, and the tests load the same file. Fixed rules find the issues from read-only answers
// (n8n executions, GitHub Actions runs, the site's own health report). Claude is asked only to
// explain the findings and order the next steps, under a dollar cap, and only when there is
// something to explain. Fixes are proposals for Khaneil to approve; nothing here changes anything.

const MISSION = 'atlas-system-health-check';
const OWNER = 'atlas-health-monitor';
const TZ = 'America/New_York';
const LIBRARY_BUILDING = 'service:financial:financial-planning';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** Claude Haiku 5.5, first-party prices per million tokens (prompts up to 100K tokens). */
const CLAUDE = { model: 'claude-haiku-5-5', inPerM: 0.1, outPerM: 0.5, maxTokens: 1500, capUsd: 0.05, maxInputChars: 24000 };
const N8N_FAILURES_DEGRADED = 3;
const DAY_MS = 86400000;
/**
 * Feeds that other agents depend on, read on their own (the shared execution list covers only about a
 * day and a half). maxAgeHours: how old the last successful run may be before it is overdue, with room
 * for weekends where the feed skips them.
 */
const WATCHED_FEEDS = [
  { id: '8L5mOUTNkcizMBcf', label: "Grace's job feed", owner: 'career-studio-lead', maxAgeHours: 80, feeds: 'Compass career mission (opportunities)' },
  { id: 'XnhPbcFa59gIhxJf', label: "Priya's budget watch", owner: 'atlas-health-monitor', maxAgeHours: 26, feeds: 'the $40 a month AI budget' },
];

/** The Output Library item each deliverable updates. Fixed keys, so every run adds a version. */
const FILES = {
  report: { id: 'atlas-system-health-report.pdf', outputKey: OWNER + ':system-health-report', mime: 'application/pdf', title: 'System Health Report' },
  issues: { id: 'atlas-system-health-issue-log.xlsx', outputKey: OWNER + ':system-health-issue-log', mime: XLSX_MIME, title: 'System Health Issue Log' },
  fixes: { id: 'atlas-system-health-fix-proposals.md', outputKey: OWNER + ':system-health-fixes', mime: 'text/markdown', title: 'Applied Fixes Summary' },
  recommendations: { id: 'atlas-system-health-recommendations.md', outputKey: OWNER + ':system-health-recommendations', mime: 'text/markdown', title: 'Optimization Recommendations' },
  nextSteps: { id: 'atlas-system-health-next-steps.md', outputKey: OWNER + ':system-health-next-steps', mime: 'text/markdown', title: 'Next Steps (Action Plan)' },
  run: { id: 'atlas-system-health-run.json', outputKey: OWNER + ':system-health-run', mime: 'application/json', title: 'System Health Check run' },
};

const SEVERITY = { High: 0, Medium: 1, Low: 2 };
const ok = (res) => !!res && res.statusCode === 200 && res.body != null;
const why = (res) => (res && res.statusCode ? 'HTTP ' + res.statusCode : 'no answer');
const FAILED = new Set(['error', 'crashed']);
const FINISHED = (s) => s !== 'running' && s !== 'waiting' && s !== 'new';

function zonedStamp(ms) {
  const d = new Date(ms);
  return new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d) + ' New York';
}

function countsOf(findings) {
  const by = (s) => findings.filter((f) => f.severity === s).length;
  return { total: findings.length, high: by('High'), medium: by('Medium'), low: by('Low') };
}

/** One proposal per finding that has a fix. None is ever applied here: each waits for Khaneil's OK. */
function proposalsOf(findings) {
  return findings.filter((f) => f.fix).map((f) => ({ finding: f.id, severity: f.severity, area: f.area, title: f.title, proposal: f.fix, status: 'Awaiting Khaneil\'s OK', applied: false }));
}

// @rules-start (Analyze gets the shared part above plus this part; Build Files the shared part plus the part after @rules-end)

// ---------------------------------------------------------------- Gather: what each source said

/** One row per source, read or not. A source that could not be read is "Not connected", never healthy. */
function sourcesOf(input) {
  const gh = input.github || [];
  const ghRead = gh.filter(ok).length;
  return [
    { id: 'n8n', label: 'n8n executions', state: ok(input.n8nWorkflows) && ok(input.n8nExecutions) ? 'read' : 'not-connected',
      detail: ok(input.n8nWorkflows) && ok(input.n8nExecutions) ? (input.n8nWorkflows.body.data || []).length + ' workflows, ' + (input.n8nExecutions.body.data || []).length + ' recent executions' : 'n8n API: ' + why(ok(input.n8nWorkflows) ? input.n8nExecutions : input.n8nWorkflows) },
    { id: 'github', label: 'GitHub CI', state: !gh.length ? 'not-connected' : ghRead === gh.length ? 'read' : ghRead ? 'partial' : 'not-connected',
      detail: gh.length ? ghRead + ' of ' + gh.length + ' repositories read' : 'No repositories listed' },
    { id: 'api', label: 'API health', state: ok(input.health) && Array.isArray(input.health.body.checks) ? 'read' : 'not-connected',
      detail: ok(input.health) ? 'Site health: ' + (input.health.body.overall || 'unknown') : 'Atlas site health: ' + why(input.health) },
    { id: 'db', label: 'Atlas DB', state: dbCheck(input) ? 'read' : 'not-connected',
      detail: dbCheck(input) ? 'Database check: ' + dbCheck(input).state : 'Read through the site health report, which was not available' },
  ];
}
const dbCheck = (input) => (ok(input.health) && Array.isArray(input.health.body.checks) ? input.health.body.checks.find((c) => /database|d1/i.test(c.id + ' ' + c.label)) || null : null);

// ---------------------------------------------------------------- Analyze: fixed rules

function finding(f) { return { status: 'Open', ...f }; }

/** Every issue the fixed rules find. Each names its rule, its evidence and a proposed fix. */
function findingsOf(input) {
  const out = [];
  const now = input.nowMs;
  // n8n
  if (ok(input.n8nWorkflows) && ok(input.n8nExecutions)) {
    const wfs = input.n8nWorkflows.body.data || [];
    const execs = input.n8nExecutions.body.data || [];
    const linked = new Set(input.catalogN8n || []);
    for (const w of wfs) {
      if (w.isArchived) continue;
      const mine = execs.filter((e) => String(e.workflowId) === String(w.id)).sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
      const last = mine.find((e) => FINISHED(e.status));
      const fails24 = mine.filter((e) => FAILED.has(e.status) && Date.parse(e.startedAt) >= now - DAY_MS).length;
      if (w.active && last && FAILED.has(last.status))
        out.push(finding({ rule: 'n8n-latest-failed', severity: 'High', area: 'n8n', subject: w.name, title: 'Latest run of "' + w.name + '" failed', evidence: 'Execution ' + last.id + ' ' + last.status + ' at ' + last.startedAt, fix: 'Open the failed execution in n8n, fix the failing node, then run it once by hand.', link: input.n8nBase ? input.n8nBase + '/workflow/' + w.id + '/executions/' + last.id : null }));
      else if (w.active && fails24 >= N8N_FAILURES_DEGRADED)
        out.push(finding({ rule: 'n8n-repeated-failures', severity: 'Medium', area: 'n8n', subject: w.name, title: '"' + w.name + '" failed ' + fails24 + ' times in 24 hours', evidence: fails24 + ' failed executions since ' + new Date(now - DAY_MS).toISOString(), fix: 'Look for a flaky step (timeouts, rate limits) and add a retry or a wait.', link: input.n8nBase ? input.n8nBase + '/workflow/' + w.id + '/executions' : null }));
      if (w.active && !linked.has(String(w.id)) && String(w.id) !== String(input.selfId || ''))
        out.push(finding({ rule: 'n8n-not-in-atlas', severity: 'Low', area: 'n8n', subject: w.name, title: '"' + w.name + '" is switched on but not in Atlas', evidence: 'Published in n8n; no catalog agent links workflow ' + w.id, fix: 'Add it to its agent\'s entry in catalog/*.yaml so every Atlas tab shows it.', link: input.n8nBase ? input.n8nBase + '/workflow/' + w.id : null }));
    }
  }
  // Watched feeds: switched on, ran recently, and the latest finished run succeeded.
  for (const w of WATCHED_FEEDS) {
    const r = (input.feeds || []).find((f) => String(f.id) === w.id);
    const link = input.n8nBase ? input.n8nBase + '/workflow/' + w.id + '/executions' : null;
    if (!r || !ok(r.workflow) || !ok(r.executions)) {
      out.push(finding({ rule: 'feed-unread', severity: 'Medium', area: 'n8n', subject: w.label, title: w.label + ' could not be checked', evidence: 'n8n API: ' + why(r && (ok(r.workflow) ? r.executions : r.workflow)), fix: 'Check the "n8n account" credential this step uses.', link }));
      continue;
    }
    if (!r.workflow.body.active) {
      out.push(finding({ rule: 'feed-off', severity: 'High', area: 'n8n', subject: w.label, title: w.label + ' is switched off', evidence: 'Workflow ' + w.id + ' is not published, so ' + w.feeds + ' gets nothing new', fix: 'Publish it again in n8n once Khaneil agrees.', link }));
      continue;
    }
    const runs = (r.executions.body.data || []).filter((e) => FINISHED(e.status)).sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
    const lastOk = runs.find((e) => e.status === 'success');
    const ageH = lastOk ? (now - Date.parse(lastOk.startedAt)) / 3600000 : null;
    if (runs[0] && FAILED.has(runs[0].status))
      out.push(finding({ rule: 'feed-failed', severity: 'High', area: 'n8n', subject: w.label, title: 'Latest run of ' + w.label + ' failed', evidence: 'Execution ' + runs[0].id + ' ' + runs[0].status + ' at ' + runs[0].startedAt, fix: 'Open the failed execution, fix the step, run it once by hand.', link }));
    else if (ageH == null || ageH > w.maxAgeHours)
      out.push(finding({ rule: 'feed-overdue', severity: 'Medium', area: 'n8n', subject: w.label, title: w.label + (lastOk ? ' last succeeded ' + Math.round(ageH) + ' hours ago' : ' has never succeeded'), evidence: 'Expected a successful run at least every ' + w.maxAgeHours + ' hours' + (lastOk ? '; last was ' + lastOk.startedAt : ''), fix: 'Check its schedule trigger in n8n and run it once by hand.', link }));
  }
  // GitHub CI: the latest run of each workflow on the default branch.
  for (const g of input.github || []) {
    if (!ok(g)) continue;
    const latest = new Map();
    for (const r of g.body.workflow_runs || []) {
      if (r.head_branch !== (g.branch || 'main')) continue;
      const prev = latest.get(r.name);
      if (!prev || String(r.created_at) > String(prev.created_at)) latest.set(r.name, r);
    }
    for (const r of latest.values()) {
      if (r.status !== 'completed' || !['failure', 'timed_out', 'startup_failure'].includes(r.conclusion)) continue;
      out.push(finding({ rule: 'ci-failing', severity: 'High', area: 'GitHub', subject: g.repo, title: r.name + ' is failing on ' + (g.branch || 'main') + ' in ' + g.repo, evidence: 'Run ' + r.id + ' ' + r.conclusion + ' at ' + r.created_at, fix: 'Read the failing job log. For a flaky failure, approve "Re-run failed jobs" in the Atlas Approvals inbox where it is switched on.', link: r.html_url || null }));
    }
  }
  // Site health: every check that is not healthy, and every credential that is not set.
  if (ok(input.health) && Array.isArray(input.health.body.checks)) {
    for (const c of input.health.body.checks) {
      if (c.state === 'healthy') continue;
      const sev = c.state === 'unavailable' ? (c.critical ? 'High' : 'Medium') : c.state === 'degraded' ? 'Medium' : 'Low';
      const area = /database|d1/i.test(c.id + ' ' + c.label) ? 'Atlas DB' : 'API';
      out.push(finding({ rule: 'site-check-' + c.state, severity: sev, area, subject: c.label, title: c.label + ' is ' + (c.state === 'unknown' ? 'not verified' : c.state), evidence: c.detail + ' (checked ' + c.checkedAt + ')', fix: c.state === 'unknown' ? 'Set up what this check needs so Atlas can verify it.' : 'See Mission Control > Production health for this check.', link: null }));
    }
    for (const k of input.health.body.credentials || []) {
      if (k.configured) continue;
      out.push(finding({ rule: 'credential-missing', severity: 'Low', area: 'API', subject: k.label, title: k.label + ' is not set on the site', evidence: 'Scope: ' + k.scope, fix: 'Only Khaneil can add this secret in Cloudflare Pages, if the feature that needs it should be on.', link: null }));
    }
  }
  // Sources that could not be read are findings too, so a quiet report never hides a blind spot.
  for (const s of sourcesOf(input)) if (s.state !== 'read') out.push(finding({ rule: 'source-unavailable', severity: 'Medium', area: s.label, subject: s.label, title: s.label + ' could not be fully read', evidence: s.detail, fix: 'Check the credential this step uses in n8n.', link: null }));
  return out.sort((a, b) => SEVERITY[a.severity] - SEVERITY[b.severity] || a.area.localeCompare(b.area) || a.title.localeCompare(b.title)).map((f, i) => ({ id: 'F' + String(i + 1).padStart(2, '0'), ...f }));
}

// ---------------------------------------------------------------- Report: Claude, capped

function claudeBrief(findings, sources) {
  const lines = findings.map((f) => f.id + ' [' + f.severity + '] ' + f.area + ': ' + f.title + ' | evidence: ' + f.evidence + ' | proposed fix: ' + f.fix);
  const src = sources.map((s) => s.label + ': ' + s.state + ' (' + s.detail + ')');
  let text = 'Sources\n' + src.join('\n') + '\n\nFindings from fixed rules\n' + lines.join('\n');
  if (text.length > CLAUDE.maxInputChars) text = text.slice(0, CLAUDE.maxInputChars) + '\n[Cut: ' + (text.length - CLAUDE.maxInputChars) + ' characters left out to keep the run under its cap]';
  return text;
}

/** Worst-case cost of one call, from the input size and max_tokens, before it is sent. */
function estimateUsd(chars) { return (Math.ceil(chars / 3) + 600) / 1e6 * CLAUDE.inPerM + CLAUDE.maxTokens / 1e6 * CLAUDE.outPerM; }

const CLAUDE_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['summary', 'recommendations', 'next_steps'],
  properties: {
    summary: { type: 'string' },
    recommendations: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['title', 'why', 'findings'], properties: { title: { type: 'string' }, why: { type: 'string' }, findings: { type: 'array', items: { type: 'string' } } } } },
    next_steps: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['step', 'owner'], properties: { step: { type: 'string' }, owner: { type: 'string', enum: ['Khaneil', 'Atlas'] } } } },
  },
};

/** The Messages request, or why it is skipped. No findings means no call at all. */
function claudeRequest(findings, sources) {
  if (!findings.length) return { skip: 'No findings, so Claude was not called ($0).' };
  const brief = claudeBrief(findings, sources);
  const est = estimateUsd(brief.length);
  if (est > CLAUDE.capUsd) return { skip: 'Estimated $' + est.toFixed(4) + ' is over the $' + CLAUDE.capUsd + ' cap, so Claude was not called.' };
  return {
    estimateUsd: est,
    body: {
      model: CLAUDE.model, max_tokens: CLAUDE.maxTokens,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: CLAUDE_SCHEMA } },
      system: 'You write the daily Atlas System Health Check for Khaneil, who owns Atlas. Use only the findings and sources given; never add a fact, number or system that is not in them. Plain words, short sentences, no jargon. Refer to the owner only as Khaneil. summary: 3 to 5 sentences on overall health, worst issues first, and which sources could not be read. recommendations: at most 5, each grouping related findings by their ids. next_steps: at most 6, in order; owner "Khaneil" for anything that needs Khaneil\'s approval, a secret or a merge, otherwise "Atlas". Fixes are proposals only; never say anything was fixed or changed.',
      messages: [{ role: 'user', content: brief }],
    },
  };
}

/** Gather + analyze in one call: what the Analyze node hands to Claude and to Build Files. */
function analyze(input) {
  const sources = sourcesOf(input), findings = findingsOf(input);
  const workflowsAnalyzed = ok(input.n8nWorkflows) ? (input.n8nWorkflows.body.data || []).filter((w) => !w.isArchived).length : 0;
  return { sources, findings, workflowsAnalyzed, claude: claudeRequest(findings, sources) };
}

// @rules-end (the Analyze node gets the file up to here; Build Files gets all of it)

/** Claude's answer as report text plus the tokens and cost it used, or why it failed. */
function claudeResult(res) {
  if (!res || res.statusCode !== 200 || !res.body) return { ok: false, error: 'Claude: ' + why(res) + (res && res.body && res.body.error ? ' ' + String(res.body.error.message || '').slice(0, 160) : '') };
  const b = res.body;
  if (b.stop_reason === 'refusal') return { ok: false, error: 'Claude declined the request' };
  const text = (b.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
  let parsed;
  try { parsed = JSON.parse(text); } catch (e) { return { ok: false, error: 'Claude answer was not JSON' }; }
  const u = b.usage || {};
  const cost = (Number(u.input_tokens) || 0) / 1e6 * CLAUDE.inPerM + (Number(u.output_tokens) || 0) / 1e6 * CLAUDE.outPerM;
  return { ok: true, summary: String(parsed.summary || ''), recommendations: (parsed.recommendations || []).slice(0, 5), nextSteps: (parsed.next_steps || []).slice(0, 6), usage: { model: b.model || CLAUDE.model, inputTokens: u.input_tokens || 0, outputTokens: u.output_tokens || 0, costUsd: Math.round(cost * 1e6) / 1e6 } };
}

/** Plain-rules text when Claude is skipped or fails, so the report is never empty or invented. */
function fallbackNarrative(findings, sources) {
  const k = countsOf(findings);
  const blind = sources.filter((s) => s.state !== 'read').map((s) => s.label);
  const summary = !findings.length ? 'Every check that could be read was healthy, and every source was read.' :
    k.total + ' findings: ' + k.high + ' high, ' + k.medium + ' medium, ' + k.low + ' low.' + (blind.length ? ' Not read: ' + blind.join(', ') + '.' : '') + ' Written by fixed rules; Claude did not write this summary.';
  const areas = [...new Set(findings.map((f) => f.area))];
  const recommendations = areas.map((a) => { const fs = findings.filter((f) => f.area === a); return { title: a + ': ' + fs.length + ' finding' + (fs.length === 1 ? '' : 's'), why: fs[0].fix, findings: fs.map((f) => f.id) }; });
  const nextSteps = findings.filter((f) => f.severity === 'High').slice(0, 6).map((f) => ({ step: f.fix + ' (' + f.id + ')', owner: 'Khaneil' }));
  return { summary, recommendations, nextSteps };
}

// ---------------------------------------------------------------- The run summary Atlas reads

/**
 * What the Command Center shows for a run (src/commandCenter/mission.ts parses it). Each step says
 * done, partial, skipped or failed from what this run actually did.
 */
function runSummary(o) {
  const k = countsOf(o.findings);
  const read = o.sources.filter((s) => s.state === 'read').length;
  return {
    schema: 'atlas/system-health-run-v1', mission: MISSION, execution: String(o.execution), startedAt: o.startedAt, finishedAt: o.finishedAt, mode: o.mode,
    steps: {
      trigger: { state: 'done', detail: o.mode === 'manual' ? 'Run by hand' : 'Daily schedule' },
      gather: { state: read === o.sources.length ? 'done' : read ? 'partial' : 'failed', detail: read + ' of ' + o.sources.length + ' sources read' },
      analyze: { state: 'done', detail: k.total + ' findings (' + k.high + ' high)' },
      fix: { state: 'done', detail: o.proposals.length + ' proposals awaiting Khaneil\'s OK, 0 applied' },
      report: { state: o.files.report ? (o.claude.ok ? 'done' : 'partial') : 'failed', detail: o.claude.ok ? 'Claude ' + o.claude.usage.model + ', $' + o.claude.usage.costUsd.toFixed(4) : o.claude.skip || o.claude.error || 'Fixed-rules text' },
      complete: { state: o.uploadFailures.length ? 'partial' : 'done', detail: o.uploadFailures.length ? o.uploadFailures.join('; ') : 'All deliverables sent to the Output Library' },
    },
    sources: o.sources,
    counts: { ...k, workflowsAnalyzed: o.workflowsAnalyzed, proposals: o.proposals.length, applied: 0, recommendations: o.narrative.recommendations.length },
    claude: o.claude.ok ? { used: true, ...o.claude.usage, capUsd: CLAUDE.capUsd } : { used: false, reason: o.claude.skip || o.claude.error || null, capUsd: CLAUDE.capUsd },
  };
}

// ---------------------------------------------------------------- Files

function markdownFixes(findings, proposals, stamp) {
  const lines = ['# Applied Fixes Summary', '', 'Atlas System Health Check, ' + stamp + '.', '', '**Applied: 0.** Fixes are proposals. Nothing is changed, merged or re-run until Khaneil approves it.', ''];
  if (!proposals.length) lines.push('No fixes proposed in this run.');
  for (const p of proposals) lines.push('- **' + p.finding + ' · ' + p.severity + ' · ' + p.area + '**: ' + p.title, '  - Proposal: ' + p.proposal, '  - Status: ' + p.status);
  return lines.join('\n') + '\n';
}
function markdownRecommendations(n, findings, stamp, byClaude) {
  const lines = ['# Optimization Recommendations', '', 'Atlas System Health Check, ' + stamp + '. ' + (byClaude ? 'Written by Claude from the findings below.' : 'Grouped by fixed rules.'), ''];
  if (!n.recommendations.length) lines.push('No recommendations: nothing needed attention.');
  for (const r of n.recommendations) lines.push('## ' + r.title, '', r.why, '', 'Findings: ' + (r.findings || []).join(', '), '');
  return lines.join('\n') + '\n';
}
function markdownNextSteps(n, stamp) {
  const lines = ['# Next Steps (Action Plan)', '', 'Atlas System Health Check, ' + stamp + '.', ''];
  if (!n.nextSteps.length) lines.push('Nothing to do today.');
  n.nextSteps.forEach((s, i) => lines.push((i + 1) + '. ' + s.step + ' (' + s.owner + ')'));
  return lines.join('\n') + '\n';
}

/** A small A4-ish text PDF in the two built-in Helvetica faces. */
function buildPdf(r) {
  const W = 612, H = 792, X0 = 48, X1 = W - 48;
  const pages = []; let ops = [], y = 0;
  const lat = (s) => String(s == null ? '' : s).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/→/g, '->').replace(/·/g, '-').replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
  const esc = (s) => lat(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const rgb = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');
  const widthOf = (s, size, bold) => lat(s).length * size * (bold ? 0.56 : 0.5);
  const text = (x, yy, s, size, bold, color) => ops.push('BT /' + (bold ? 'F2' : 'F1') + ' ' + size + ' Tf ' + rgb(color || '#1F2933') + ' rg ' + x.toFixed(1) + ' ' + yy.toFixed(1) + ' Td (' + esc(s) + ') Tj ET');
  const rect = (x, yy, w, h, color) => ops.push(rgb(color) + ' rg ' + [x, yy, w, h].map((v) => v.toFixed(1)).join(' ') + ' re f');
  const wrap = (s, size, maxW, bold) => { const words = lat(s).split(/\s+/), lines = []; let cur = ''; for (const w of words) { const t = cur ? cur + ' ' + w : w; if (widthOf(t, size, bold) > maxW && cur) { lines.push(cur); cur = w; } else cur = t; } if (cur) lines.push(cur); return lines.length ? lines : ['']; };
  const footer = () => { text(X0, 24, 'Atlas Command Center - System Health Check - ' + r.stamp + '. Fixes are proposals; nothing was changed.', 7, false, '#6B7280'); text(X1 - 30, 24, 'Page ' + (pages.length + 1), 7, false, '#6B7280'); };
  const newPage = () => { if (ops.length) { footer(); pages.push(ops.join('\n')); } ops = []; y = H - 52; };
  const need = (h) => { if (y - h < 50) newPage(); };
  const para = (s, size, bold, color, x) => { size = size || 9.5; x = x == null ? X0 : x; for (const l of wrap(s, size, X1 - x, bold)) { need(size * 1.4); text(x, y, l, size, bold, color); y -= size * 1.4; } };
  const heading = (s) => { need(32); y -= 10; para(s, 13, true, '#0B2545'); y -= 4; };
  newPage();
  rect(0, H - 116, W, 116, '#0B2545');
  text(X0, H - 60, 'Atlas System Health Check', 24, true, '#FFFFFF');
  text(X0, H - 82, 'Atlas Command Center - AI Agent Operations', 11, false, '#BFDBFE');
  text(X0, H - 100, r.stamp + ' - ' + (r.mode === 'manual' ? 'Run by hand' : 'Daily schedule') + ' - n8n execution ' + r.execution, 8, false, '#93C5FD');
  y = H - 146;
  const k = r.counts;
  const tiles = [['Findings', k.total], ['High', k.high], ['Medium', k.medium], ['Low', k.low], ['Fixes applied', 0]];
  const tw = (X1 - X0 - 32) / 5;
  tiles.forEach(([label, v], i) => { const x = X0 + i * (tw + 8); rect(x, y - 44, tw, 50, '#EFF6FF'); text(x + 10, y - 14, String(v), 18, true, '#0B2545'); text(x + 10, y - 32, label, 8, false, '#4B5563'); });
  y -= 70;
  heading('Summary');
  para(r.narrative.summary);
  para(r.claudeNote, 7.5, false, '#6B7280');
  heading('Sources');
  for (const s of r.sources) para(s.label + ': ' + (s.state === 'read' ? 'Read' : s.state === 'partial' ? 'Partly read' : 'Not connected') + ' - ' + s.detail, 9, s.state !== 'read', s.state === 'read' ? '#1F2933' : '#B45309');
  heading('Findings');
  if (!r.findings.length) para('No findings.');
  for (const f of r.findings) {
    need(40);
    const col = f.severity === 'High' ? '#B91C1C' : f.severity === 'Medium' ? '#B45309' : '#1D4ED8';
    text(X0, y, f.id + '  ' + f.severity, 8.5, true, col); y -= 2;
    para(f.area + ': ' + f.title, 9.5, true, '#1F2933', X0 + 70);
    para('Evidence: ' + f.evidence, 8, false, '#4B5563', X0 + 70);
    para('Proposed fix (not applied): ' + f.fix, 8, false, '#0B2545', X0 + 70);
    y -= 4;
  }
  heading('Optimization recommendations');
  if (!r.narrative.recommendations.length) para('None.');
  for (const x of r.narrative.recommendations) { para(x.title, 9.5, true); para(x.why + (x.findings && x.findings.length ? ' (' + x.findings.join(', ') + ')' : ''), 8.5, false, '#374151'); y -= 3; }
  heading('Next steps');
  if (!r.narrative.nextSteps.length) para('Nothing to do today.');
  r.narrative.nextSteps.forEach((s, i) => para((i + 1) + '. ' + s.step + ' (' + s.owner + ')', 9));
  footer(); pages.push(ops.join('\n'));
  const objs = [];
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  const kids = [];
  pages.forEach((p, i) => { const pid = 5 + i * 2, cid = pid + 1; kids.push(pid + ' 0 R');
    objs[pid] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + cid + ' 0 R >>';
    objs[cid] = '<< /Length ' + Buffer.byteLength(p, 'latin1') + ' >>\nstream\n' + p + '\nendstream'; });
  objs[2] = '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + pages.length + ' >>';
  let out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'; const offs = [];
  for (let i = 1; i < objs.length; i++) { offs[i] = Buffer.byteLength(out, 'latin1'); out += i + ' 0 obj\n' + objs[i] + '\nendobj\n'; }
  const xref = Buffer.byteLength(out, 'latin1');
  out += 'xref\n0 ' + objs.length + '\n0000000000 65535 f \n' + offs.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += 'trailer\n<< /Size ' + objs.length + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return Buffer.from(out, 'latin1');
}

const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
/** A zip with no compression: enough for a valid .xlsx without a library. */
function zipStored(files) {
  const locals = [], centrals = []; let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8'), data = Buffer.from(f.data, 'utf8'), crc = crc32(data);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(0x5b21, 12);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(0x5b21, 14);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, name, data); centrals.push(ch, name); offset += 30 + name.length + data.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
const xmlText = (s) => String(s).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = (i) => String.fromCharCode(65 + i);
/** A workbook from [{ name, columns: [{ key, title, width }], rows }]. Style 1 is the bold header. */
function buildXlsx(sheets) {
  const sheetXml = (s) => {
    const cell = (v, ref, st) => (v === '' || v == null ? '<c r="' + ref + '" s="' + st + '"/>' : typeof v === 'number' ? '<c r="' + ref + '" s="' + st + '"><v>' + v + '</v></c>' : '<c r="' + ref + '" t="inlineStr" s="' + st + '"><is><t xml:space="preserve">' + xmlText(String(v).slice(0, 32000)) + '</t></is></c>');
    const head = '<row r="1">' + s.columns.map((c, i) => cell(c.title, colName(i) + 1, 1)).join('') + '</row>';
    const body = s.rows.map((r, ri) => '<row r="' + (ri + 2) + '">' + s.columns.map((c, i) => cell(r[c.key], colName(i) + (ri + 2), 2)).join('') + '</row>').join('');
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'
      + s.columns.map((c, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + (c.width || 18) + '" customWidth="1"/>').join('') + '</cols><sheetData>' + head + body + '</sheetData></worksheet>';
  };
  const ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
    + sheets.map((_, i) => '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') + '</Types>';
  const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
  const wb = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
    + sheets.map((s, i) => '<sheet name="' + xmlText(s.name.slice(0, 31)) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') + '</sheets></workbook>';
  const wbRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + sheets.map((_, i) => '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('')
    + '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
  const styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>'
    + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0B2545"/><bgColor indexed="64"/></patternFill></fill></fills>'
    + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs></styleSheet>';
  return zipStored([{ name: '[Content_Types].xml', data: ct }, { name: '_rels/.rels', data: rels }, { name: 'xl/workbook.xml', data: wb }, { name: 'xl/_rels/workbook.xml.rels', data: wbRels }, { name: 'xl/styles.xml', data: styles }, ...sheets.map((s, i) => ({ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', data: sheetXml(s) }))]);
}
const COL = (key, title, width) => ({ key, title, width });
function issueLogSheets(findings, proposals, sources) {
  return [
    { name: 'Issues', columns: [COL('id', 'Id', 6), COL('severity', 'Severity', 10), COL('area', 'Area', 12), COL('title', 'Issue', 50), COL('evidence', 'Evidence', 50), COL('fix', 'Proposed fix (not applied)', 50), COL('status', 'Status', 10), COL('rule', 'Rule', 22), COL('link', 'Link', 40)], rows: findings },
    { name: 'Fix proposals', columns: [COL('finding', 'Finding', 8), COL('severity', 'Severity', 10), COL('title', 'Issue', 50), COL('proposal', 'Proposal', 60), COL('status', 'Status', 22)], rows: proposals },
    { name: 'Sources', columns: [COL('label', 'Source', 18), COL('state', 'State', 14), COL('detail', 'Detail', 60)], rows: sources },
  ];
}

/**
 * Everything one run makes, from the gathered answers and Claude's result. Each file is built on its
 * own, so one failing never stops the others.
 */
function buildRun(analysis, claude, meta) {
  const { sources, findings, workflowsAnalyzed } = analysis;
  const proposals = proposalsOf(findings);
  const narrative = claude && claude.ok ? claude : fallbackNarrative(findings, sources);
  const stamp = zonedStamp(meta.nowMs);
  const claudeNote = claude && claude.ok ? 'Summary, recommendations and next steps written by ' + claude.usage.model + ' from the findings ($' + claude.usage.costUsd.toFixed(4) + ', cap $' + CLAUDE.capUsd + ').' : 'Written by fixed rules. ' + ((claude && (claude.skip || claude.error)) || '');
  const report = { stamp, mode: meta.mode, execution: meta.execution, counts: countsOf(findings), findings, sources, narrative, claudeNote };
  const attempt = (make) => { try { return { ok: true, data: make() }; } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 200) }; } };
  const files = {
    report: attempt(() => buildPdf(report).toString('base64')),
    issues: attempt(() => buildXlsx(issueLogSheets(findings, proposals, sources)).toString('base64')),
    fixes: attempt(() => markdownFixes(findings, proposals, stamp)),
    recommendations: attempt(() => markdownRecommendations(narrative, findings, stamp, !!(claude && claude.ok))),
    nextSteps: attempt(() => markdownNextSteps(narrative, stamp)),
  };
  return { sources, findings, proposals, narrative, stamp, files, workflowsAnalyzed, counts: report.counts,
    summary: (o) => runSummary({ execution: meta.execution, startedAt: meta.startedAt, finishedAt: new Date(meta.nowMs).toISOString(), mode: meta.mode, findings, sources, proposals, narrative, workflowsAnalyzed,
      files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.ok])), claude: claude || { ok: false, skip: 'Not called' }, uploadFailures: (o && o.uploadFailures) || [] }) };
}

/** Output Library bodies for /api/hooks/outputs, one per file, plus the run summary. */
function libraryBodies(run, meta) {
  const source = (file) => ({ agent: OWNER, execution: 'n8n-' + meta.execution + '-' + file, workflow: MISSION, task: 'system-health-check', runUrl: meta.runUrl || null, project: 'ai-ops-atlas', building: LIBRARY_BUILDING, producedAt: new Date(meta.nowMs).toISOString(), via: 'n8n' });
  const k = run.counts;
  const line = k.total + ' findings (' + k.high + ' high, ' + k.medium + ' medium, ' + k.low + ' low). ' + run.proposals.length + ' fixes proposed, 0 applied.';
  const items = [], failures = [];
  for (const [key, f] of Object.entries(run.files)) {
    const meta2 = FILES[key];
    if (!f.ok) { failures.push(meta2.title + ' not built: ' + f.error); continue; }
    const binary = meta2.mime === 'application/pdf' || meta2.mime === XLSX_MIME;
    items.push({ file: key, body: { source: source(key), artifacts: [{ id: meta2.id, outputKey: meta2.outputKey, title: meta2.title, mime: meta2.mime, summary: (meta2.title + ' · ' + run.stamp + '. ' + line).slice(0, 2000), ...(binary ? { base64: f.data } : { text: f.data }), requiresApproval: key === 'fixes' && run.proposals.length > 0 }] } });
  }
  return { items, failures };
}

// @export-start (left out when pasted into n8n)
module.exports = { MISSION, OWNER, CLAUDE, WATCHED_FEEDS, FILES, LIBRARY_BUILDING, analyze, sourcesOf, findingsOf, countsOf, proposalsOf, claudeBrief, estimateUsd, claudeRequest, claudeResult, fallbackNarrative, runSummary, buildPdf, buildXlsx, buildRun, libraryBodies, issueLogSheets };
// @export-end
