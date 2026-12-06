// Synthetic agents and runs for tests and the local preview. Made up: no real names, ids, keys or
// payloads. One agent per case the report must tell apart (docs/agent-self-reports.md).
const NOW = Date.UTC(2026, 10, 23, 16, 0); // 23 Nov 2026, 11:00 AM New York
const iso = (daysAgo, hourUtc, min) => new Date(Date.UTC(2026, 10, 23 - daysAgo, hourUtc, min || 0)).toISOString();
let nextId = 7000;
const exec = (daysAgo, hourUtc, seconds, status, mode) => ({ id: String(nextId++), startedAt: iso(daysAgo, hourUtc), stoppedAt: new Date(Date.parse(iso(daysAgo, hourUtc)) + seconds * 1000).toISOString(), status, mode });
const ghRun = (daysAgo, hourUtc, seconds, conclusion, event) => ({ id: nextId++, run_started_at: iso(daysAgo, hourUtc), created_at: iso(daysAgo, hourUtc), updated_at: new Date(Date.parse(iso(daysAgo, hourUtc)) + seconds * 1000).toISOString(), status: 'completed', conclusion, event });
const sched = (hour) => ({ type: 'n8n-nodes-base.scheduleTrigger', parameters: { rule: { interval: [{ field: 'days', triggerAtHour: hour, triggerAtMinute: 0 }] } } });

function synthetic(overrides) {
  const agents = [
    { id: 'steady-scheduler', name: 'Avery Stone', role: 'Steady Scheduler', project: 'Demo HQ', status: 'active', slot: '09:00', budget: '$5 a month cap', n8n: ['wfSteady01'], gh: [], owned: [] },
    { id: 'flaky-builder', name: 'Blake Fern', role: 'Flaky Builder', project: 'Demo HQ', status: 'active', slot: '09:30', n8n: [], gh: [{ repo: 'demo/app', file: 'build.yml' }], owned: [] },
    { id: 'quiet-watcher', name: 'Casey Moor', role: 'Quiet Watcher', project: 'Demo Lab', status: 'active', slot: '10:00', n8n: ['wfQuiet001'], gh: [], owned: [] },
    { id: 'on-request', name: 'Drew Lake', role: 'On-Request Helper', project: 'Demo Lab', status: 'active', slot: '10:30', n8n: [], gh: [], owned: [] },
    { id: 'unreachable', name: 'Emery Vale', role: 'Unreachable Agent', project: 'Demo Lab', status: 'active', slot: '11:00', n8n: ['wfLocked01'], gh: [], owned: [] },
    { id: 'draft-keeper', name: 'Finley Ash', role: 'Draft Keeper', project: 'Demo Lab', status: 'active', slot: '11:30', n8n: ['wfDraft001'], gh: [], owned: [] },
    { id: 'hand-runner', name: 'Gray Holt', role: 'Hand Runner', project: 'Demo HQ', status: 'active', slot: '12:00', n8n: ['wfManual01'], gh: [], owned: [{ id: 'hand-runner-sync' }] },
  ];
  // Registry details, teams and links, as Load Agents reads them from the catalog and essentialRoles.ts.
  const more = {
    'steady-scheduler': { title: 'Daily Report Lead', purpose: 'Writes the daily demo report every morning.', problem: 'Nobody had to compile the report by hand.', tasks: ['Collect the numbers', 'Write the report'], tools: ['n8n'], inputs: ['Demo sales feed'], outputs: ['Daily report'], deps: ['flaky-builder'], trigger: 'Schedule, 7 AM daily', model: 'claude-haiku (summary step)', lastRun: '2026-11-10T12:00:00Z', autonomy: 2, autonomyNote: 'Writes the report; Khaneil approves before it is sent.', risk: 'low', killSwitch: 'Unpublish wfSteady01 in n8n', caps: '1 report a day' },
    'flaky-builder': { title: 'Build Engineer', purpose: 'Builds and tests the demo app on every push.', tasks: ['Build', 'Test'], tools: ['GitHub Actions'], inputs: ['Pushes to main'], outputs: ['Build status'], deps: [], trigger: 'On push and daily', autonomy: 1 },
    'quiet-watcher': { title: 'Uptime Watcher', purpose: 'Answers uptime pings.', inputs: ['Webhook pings'], outputs: [], deps: [], trigger: 'Webhook' },
    'on-request': { title: 'Helper', purpose: 'Helps when asked.', deps: ['steady-scheduler'], outputs: ['Answers'], trigger: 'On request' },
    'hand-runner': { title: 'Sync Operator', purpose: 'Syncs demo records.', inputs: ['Demo records'], outputs: ['Synced table'], deps: [], trigger: 'By hand' },
  };
  for (const a of agents) Object.assign(a, { deps: [], tasks: [], tools: [], inputs: [], outputs: ['Demo output'], ...(more[a.id] || {}) });
  agents.find((a) => a.id === 'hand-runner').owned[0] = { id: 'hand-runner-sync', name: 'Demo Record Sync', status: 'active', n8n: [], deps: ['steady-scheduler'] };
  const teams = [
    { id: 'steady-scheduler', name: 'Demo Command', purpose: 'Runs the demo organization.', agents: ['steady-scheduler', 'on-request'] },
    { id: 'flaky-builder', name: 'Demo Engineering', purpose: 'Builds and ships the demo app.', agents: ['flaky-builder', 'quiet-watcher', 'hand-runner', 'draft-keeper'], skills: ['flaky-builder-lint'] },
  ];
  const catalog = [...agents.map((a) => ({ id: a.id, name: a.name, agent: true, status: a.status, deps: a.deps })), { id: 'hand-runner-sync', name: 'Demo Record Sync', agent: false, ownedBy: 'hand-runner', status: 'active', deps: ['steady-scheduler'] },
    { id: 'flaky-builder-lint', name: 'Demo Lint Step', agent: false, status: 'active', deps: ['flaky-builder'] }];
  const wf = new Map([
    ['wfSteady01', { id: 'wfSteady01', name: 'Steady report', active: true, settings: {}, nodes: [sched(7)] }],
    ['wfQuiet001', { id: 'wfQuiet001', name: 'Quiet check', active: true, settings: { saveDataSuccessExecution: 'none' }, nodes: [{ type: 'n8n-nodes-base.webhook', parameters: {} }] }],
    ['wfDraft001', { id: 'wfDraft001', name: 'Draft flow', active: false, settings: {}, nodes: [sched(14)] }],
    ['wfManual01', { id: 'wfManual01', name: 'Manual sync', active: true, settings: {}, nodes: [] }],
  ]);
  const steady = []; for (let d = 0; d < 7; d++) steady.push(exec(d, 12, 40 + d, 'success', 'trigger'));
  steady.push(exec(1, 12, 900, 'success', 'trigger')); // one slow run
  const manual = []; for (let d = 0; d < 6; d++) manual.push(exec(d, 18, 20, 'success', d < 4 ? 'manual' : 'webhook'));
  const execs = new Map([['wfSteady01', steady], ['wfQuiet001', []], ['wfDraft001', []], ['wfManual01', manual]]);
  const ghRuns = new Map([['demo/app/build.yml', [ghRun(0, 14, 300, 'failure', 'push'), ghRun(2, 14, 280, 'success', 'push'), ghRun(3, 9, 290, 'failure', 'schedule'), ghRun(5, 9, 310, 'success', 'schedule')]]]);
  const ctx = {
    nowMs: NOW, tz: 'America/New_York', wf, execs,
    n8nErr: new Map([['wfLocked01', 'HTTP 401']]),
    ghRuns, ghCron: new Map([['demo/app/build.yml', ['0 9 * * *']]]), ghErr: new Map(),
    atlas: { connected: false, note: 'Not connected yet: the report key is not set up', by: new Map() },
    n8nFrom: iso(7, 12), teams, catalog,
  };
  const avatar = require('fs').readFileSync(require('path').join(__dirname, 'placeholder-avatar.jpg')).toString('base64');
  agents[0].portrait = avatar; agents[1].portrait = avatar;
  return Object.assign({ agents, ctx }, overrides && overrides(agents, ctx));
}
module.exports = { synthetic, NOW };
