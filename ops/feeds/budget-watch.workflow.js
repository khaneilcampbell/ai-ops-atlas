// Priya · Daily budget and credit watch (n8n, unpublished draft until Khaneil publishes it). Autonomy upgrade D,
// 2026-12-06. No model. Reads the model usage every agent reports to Atlas (/api/hooks/usage, "Atlas Sync"
// credential, read only), adds up this month's spend per agent against its mission-contract cap and against
// the $40 Khaneil set for all agents, and lists keys and credits that run out soon. Writes one file to the
// Atlas Output Library when something needs Khaneil (or every Monday). Recorded usage is what agents
// reported; the Anthropic console stays the bill of record (reading it needs an Admin API key Atlas doesn't
// hold), and Canva has no credits API, so neither is guessed.
// CAPS comes from ops/feeds/budget-caps.json (regenerated from the catalog by src/missions/budgetCaps.test.ts).
import { workflow, node, trigger, ifElse, expr } from '@n8n/workflow-sdk';

const WATCH_CODE = `
const CAPS = __CAPS__;
const TOTAL_CAP = __TOTAL__;
const WARN = 0.8;
const DATES = [
  { what: 'n8n Claude key expiry (n8n "Anthropic (Benjaire)" credential, key n8n-flow-capped)', on: '2026-12-28', fix: 'Make a new key in the benjaire-flow workspace and paste it into that n8n credential.' },
  { what: 'n8n API key renewal (the reminder you asked for)', on: '2026-12-20', fix: 'Make a new n8n API key and update the Atlas N8N_API_KEY secret.' },
];
const NOTES = [
  'The n8n Claude key sits in the Anthropic workspace benjaire-flow, capped at $5 a month: most agent spend lands there first.',
  'Canva has no credits API, so Canva credits are not read here. When Canva is out, Sofia\\'s fallback is Orshot (free, 100 renders a month) once its key is in n8n.',
  'This is the usage agents reported to Atlas. The Anthropic console is the bill of record.',
];
const TZ = 'America/New_York';
const ymd = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const today = ymd(new Date()), month = today.slice(0, 7);
const usd = (n) => '$' + (Math.round(n * 100) / 100).toFixed(2);
let records = [], readError = null;
try {
  const res = $('Read reported usage').first().json;
  if (res && res.statusCode === 200 && res.body && Array.isArray(res.body.records)) records = res.body.records;
  else readError = 'Atlas usage answered ' + (res && res.statusCode ? 'HTTP ' + res.statusCode : 'nothing');
} catch (e) { readError = 'Atlas usage could not be read'; }
const per = {};
let total = 0, rows = 0;
for (const r of records) {
  if (!r || !r.at || ymd(new Date(r.at)).slice(0, 7) !== month) continue;
  const cost = Number(r.cost_usd) || 0;
  const owner = CAPS.owners[r.agent] || r.agent || 'unknown';
  per[owner] = (per[owner] || 0) + cost; total += cost; rows++;
}
const agents = Object.keys({ ...CAPS.caps, ...per }).map((id) => {
  const cap = CAPS.caps[id], spent = per[id] || 0;
  const state = cap === undefined ? (spent > 0 ? 'no cap' : 'ok') : cap === 0 ? (spent > 0 ? 'over' : 'ok') : spent >= cap ? 'over' : spent >= cap * WARN ? 'near' : 'ok';
  return { id, name: CAPS.names[id] || id, cap, spent, state };
}).sort((a, b) => b.spent - a.spent || a.id.localeCompare(b.id));
const dayMs = 86400000;
const soon = DATES.map((d) => ({ ...d, days: Math.round((Date.parse(d.on + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')) / dayMs) })).filter((d) => d.days <= 14);
const attention = [];
if (readError) attention.push(readError + ', so spend could not be checked today.');
for (const a of agents) if (a.state === 'over') attention.push(a.name + ' spent ' + usd(a.spent) + ' this month, at or over its ' + usd(a.cap || 0) + ' cap.');
for (const a of agents) if (a.state === 'near') attention.push(a.name + ' spent ' + usd(a.spent) + ', ' + Math.round(a.spent / a.cap * 100) + '% of its ' + usd(a.cap) + ' cap.');
for (const a of agents) if (a.state === 'no cap') attention.push(a.id + ' reported ' + usd(a.spent) + ' but has no contract cap.');
if (total >= TOTAL_CAP * WARN) attention.push('All agents together: ' + usd(total) + ' of the ' + usd(TOTAL_CAP) + ' a month you set.');
for (const d of soon) attention.push(d.what + (d.days < 0 ? ' was due ' + (-d.days) + ' days ago' : d.days === 0 ? ' is due today' : ' is due in ' + d.days + ' days') + ' (' + d.on + '). ' + d.fix);
const monday = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short' }).format(new Date()) === 'Mon';
const head = attention.length ? attention.length + (attention.length === 1 ? ' thing needs' : ' things need') + ' you: ' + attention[0] : 'Spend is inside every cap: ' + usd(total) + ' of ' + usd(TOTAL_CAP) + ' this month.';
const L = ['# Budget and credit watch · ' + today, '', 'Priya Raman, Atlas Health Monitor. No model was used. ' + rows + ' usage rows reported this month.', '', '**' + head + '**', ''];
if (attention.length) { L.push('## Needs you', ''); attention.forEach((a) => L.push('- ' + a)); L.push(''); }
L.push('## Spend this month by agent', '', '| Agent | Spent | Cap | |', '|---|---|---|---|');
for (const a of agents) if (a.spent > 0 || a.state !== 'ok') L.push('| ' + a.name + ' | ' + usd(a.spent) + ' | ' + (a.cap === undefined ? 'none' : usd(a.cap)) + ' | ' + (a.state === 'ok' ? '' : a.state) + ' |');
L.push('| **All agents** | **' + usd(total) + '** | **' + usd(TOTAL_CAP) + '** | |', '');
L.push('## Coming up', '');
DATES.forEach((d) => L.push('- ' + d.on + ': ' + d.what));
L.push('', '## Notes', '');
NOTES.forEach((n) => L.push('- ' + n));
const artifact = { id: 'budget-watch.md', outputKey: 'atlas-health-monitor:budget-watch', title: 'Budget and credit watch (daily)', mime: 'text/markdown', summary: head.slice(0, 2000), text: L.join('\\n') + '\\n' };
const body = { source: { agent: 'atlas-health-monitor', execution: 'budget-watch-' + $execution.id, workflow: $workflow.id, task: 'budget-watch', runUrl: 'https://khancam15.app.n8n.cloud/workflow/' + $workflow.id + '/executions/' + $execution.id, project: 'ai-ops-atlas', producedAt: new Date().toISOString(), via: 'n8n' }, artifacts: [artifact] };
return [{ json: { report: attention.length > 0 || monday || $('Run by hand').isExecuted, attention, total, rows, body } }];
`;

const schedule = trigger({ type: 'n8n-nodes-base.scheduleTrigger', version: 1.2, config: { name: 'Daily 8:15am', parameters: { rule: { interval: [{ field: 'cronExpression', expression: '15 8 * * *' }] } } } });
const byHand = trigger({ type: 'n8n-nodes-base.manualTrigger', version: 1, config: { name: 'Run by hand' } });
const readUsage = node({
  type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: { name: 'Read reported usage', onError: 'continueRegularOutput', parameters: { method: 'GET', url: 'https://ai-ops-atlas.pages.dev/api/hooks/usage', authentication: 'genericCredentialType', genericAuthType: 'httpBearerAuth', options: { response: { response: { fullResponse: true, neverError: true } }, timeout: 30000 } }, credentials: { httpBearerAuth: { id: 'UNXLgEDNnHMOKO4x', name: 'Atlas Sync' } } },
});
const watch = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Check caps and dates', parameters: { mode: 'runOnceForAllItems', jsCode: WATCH_CODE } } });
const worthReporting = ifElse({ version: 2.2, config: { name: 'Worth reporting?', parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' }, conditions: [{ leftValue: expr('{{ $json.report }}'), operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' } } } });
const saveLibrary = node({
  type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: { name: 'Save to Output Library', parameters: { method: 'POST', url: 'https://ai-ops-atlas.pages.dev/api/hooks/outputs', authentication: 'genericCredentialType', genericAuthType: 'httpBearerAuth', sendBody: true, specifyBody: 'json', jsonBody: expr('{{ JSON.stringify($json.body) }}'), options: { timeout: 60000 } }, credentials: { httpBearerAuth: { id: 'Hs3VBO57UfcebZux', name: 'Atlas reports' } }, retryOnFail: true, maxTries: 3, waitBetweenTries: 5000 },
});

export default workflow('budget-watch', 'Priya · Daily budget and credit watch')
  .add(schedule).to(readUsage).to(watch).to(worthReporting.onTrue(saveLibrary))
  .add(byHand).to(readUsage);
