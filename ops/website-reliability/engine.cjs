// NINA-001 Website Reliability Monitor: the logic of the n8n workflow "Nina · Website Reliability Monitor".
// A pure file with no imports: build-sdk.mjs pastes it into the workflow's "Decide" Code node and the tests
// load the same file. The verdict itself comes from Atlas (GET /api/hooks/website-health, server/websiteHealth.ts);
// this part only decides what to record. It records a run when the set of open incidents changes, when the
// verdict changes, and once a day as a heartbeat, so a 30-minute schedule doesn't flood the Output Library.
// No model calls, nothing is changed anywhere.

const AGENT = 'site-builder';
const WORKFLOW = 'nina-website-reliability';
const DOMAIN = 'khaneilcampbell.com';
const BUILDING = 'portfolio-site';
const HEARTBEAT_MS = 24 * 3600 * 1000;

/** What the Atlas hook answered, or why there is no verdict. A failed read is "unknown", never healthy. */
function readVerdict(res) {
  if (res && res.statusCode === 200 && res.body && typeof res.body.verdict === 'string') return res.body;
  // A 200 without a verdict is the web app's page, not the hook: the hook isn't on the live site yet.
  const page = res && res.statusCode === 200;
  const why = !res ? 'no answer' : page ? 'Atlas answered with a page instead of a verdict, so the website-health hook is not live yet (it ships when PR #628 merges)' : res.statusCode ? 'Atlas answered HTTP ' + res.statusCode + (res.body && res.body.message ? ': ' + res.body.message : '') : 'no answer from Atlas';
  return { domain: DOMAIN, verdict: 'unknown', fingerprint: page ? 'atlas-hook-missing' : 'atlas-unreachable', incidents: [], checks: [], summary: 'The health check could not run: ' + why + '.', checkedAt: null };
}

/**
 * prev: the workflow's saved state ({ fingerprint, verdict, recordedAt, openedAt }) or {}.
 * Returns whether to record, the incidents that opened and closed, and the next state to save.
 */
function decide(health, prev, nowMs) {
  prev = prev || {};
  const keys = (health.incidents || []).map((i) => i.key);
  const before = prev.keys || [];
  const opened = (health.incidents || []).filter((i) => !before.includes(i.key));
  const closed = before.filter((k) => !keys.includes(k));
  const changed = health.fingerprint !== prev.fingerprint || health.verdict !== prev.verdict;
  const heartbeat = !prev.recordedAt || nowMs - Date.parse(prev.recordedAt) >= HEARTBEAT_MS;
  const record = changed || heartbeat;
  const critical = opened.filter((i) => i.severity === 'critical');
  const recovered = prev.verdict && prev.verdict !== 'healthy' && health.verdict === 'healthy';
  const state = { fingerprint: health.fingerprint, verdict: health.verdict, keys, recordedAt: record ? new Date(nowMs).toISOString() : prev.recordedAt || null };
  return { record, reason: changed ? 'change' : heartbeat ? 'heartbeat' : 'unchanged', opened, closed, critical, recovered: !!recovered, state };
}

/** The Output Library body for this run: one JSON run record, versioned under a fixed key. */
function runRecord(health, d, meta) {
  const line = health.summary + (d.opened.length ? ' Opened: ' + d.opened.map((i) => i.title).join('; ') + '.' : '') + (d.closed.length ? ' Closed ' + d.closed.length + '.' : '') + (d.recovered ? ' Recovered.' : '');
  return {
    source: { agent: AGENT, execution: 'n8n-' + meta.execution, workflow: WORKFLOW, task: 'website-reliability', runUrl: meta.runUrl || null, project: BUILDING, building: BUILDING, producedAt: new Date(meta.nowMs).toISOString(), via: 'n8n' },
    artifacts: [{
      id: 'website-reliability-run.json',
      outputKey: AGENT + ':website-reliability',
      title: 'Website reliability · ' + DOMAIN,
      mime: 'application/json',
      summary: line.slice(0, 2000),
      text: JSON.stringify({ domain: health.domain, verdict: health.verdict, reason: d.reason, opened: d.opened, closed: d.closed, recovered: d.recovered, incidents: health.incidents, checks: health.checks, checkedAt: health.checkedAt }, null, 2),
      // A new critical incident waits in the Library for Khaneil to see; nothing is fixed automatically.
      requiresApproval: d.critical.length > 0,
    }],
  };
}

// @export-start
module.exports = { readVerdict, decide, runRecord, HEARTBEAT_MS, AGENT, WORKFLOW, DOMAIN };
// @export-end
