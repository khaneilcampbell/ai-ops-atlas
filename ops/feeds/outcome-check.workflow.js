// Priya · Weekly outcome check (n8n, unpublished draft until Khaneil publishes it). Outcome intelligence
// Phase 1, 2026-12-07 (docs/outcomes/phase-1-outcome-intelligence.md). No model. Every Monday it asks Atlas to
// check last week's mission outcomes (POST /api/hooks/data/outcomes/evaluate): Atlas reads the counts itself
// and applies fixed rules (src/outcomes/ladder.ts), so this workflow only starts the check and files a short
// note in the Output Library. A run of this workflow is never an outcome; only Khaneil's verified numbers are.
// Needs the "outcome-evaluator" key in the site's ATLAS_DATA_KEYS and the n8n credential "Atlas outcome checks key".
import { workflow, node, trigger, expr } from '@n8n/workflow-sdk';

const NOTE_CODE = `
const TZ = 'America/New_York';
const ymd = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const res = $('Check last week').first().json;
const ok = res && res.statusCode === 200 && res.body && Array.isArray(res.body.evaluations);
const evals = ok ? res.body.evaluations : [];
const STEP = { proven: 'yes', not_proven: 'no', unverified: 'unverified' };
const L = ['# Weekly outcome check · ' + ymd(new Date()), '', 'Priya Raman, Atlas Health Monitor. Fixed rules, no model. Runs, drafts and deliverables never count as an outcome; only numbers Khaneil verified do.', ''];
if (!ok) L.push('**Atlas did not answer the check (' + (res && res.statusCode ? 'HTTP ' + res.statusCode : 'no answer') + '), so last week stays unverified.**', '');
for (const e of evals) {
  L.push('## ' + e.goalCode + ' · ' + e.missionKey, '');
  L.push('**' + (e.outcome === 'achieved' ? 'Achieved' : e.outcome === 'short' ? 'Short' : 'Unverified') + '**: ' + (e.actual === null ? 'no verified number' : e.actual + ' of ' + e.target) + ' (confidence ' + e.confidence + ').', '');
  L.push('| Step | Proof | Why |', '|---|---|---|');
  for (const l of e.levels) L.push('| ' + l.label + ' | ' + STEP[l.status] + ' | ' + l.reason.replace(/\\|/g, '/') + ' |');
  L.push('', 'Spent: ' + e.resources.runs + ' runs, $' + Number(e.resources.costUsd).toFixed(4) + (e.resources.costedRuns < e.resources.runs ? ' reported (' + (e.resources.runs - e.resources.costedRuns) + ' runs reported no cost: unknown, not free)' : '') + (e.resources.activityWithoutOutcome ? ' (activity without a verified outcome)' : '') + '.', '');
  L.push('Next: ' + e.nextAction, '');
  for (const f of e.feedback) L.push('- For ' + (f.to === 'agent-operations-lead' ? 'Yusuf' : 'the Executive') + ': ' + f.signal + '. ' + f.reason);
  L.push('');
}
const head = ok ? evals.map((e) => e.goalCode + ' ' + e.outcome + (e.actual === null ? '' : ' (' + e.actual + '/' + e.target + ')')).join('; ') : 'Outcome check failed; nothing verified.';
const artifact = { id: 'outcome-check.md', outputKey: 'atlas-health-monitor:outcome-check', title: 'Weekly outcome check', mime: 'text/markdown', summary: head.slice(0, 2000), text: L.join('\\n') + '\\n' };
const body = { source: { agent: 'atlas-health-monitor', execution: 'outcome-check-' + $execution.id, workflow: $workflow.id, task: 'outcome-check', runUrl: 'https://khancam15.app.n8n.cloud/workflow/' + $workflow.id + '/executions/' + $execution.id, project: 'ai-ops-atlas', producedAt: new Date().toISOString(), via: 'n8n' }, artifacts: [artifact] };
return [{ json: { ok, head, body } }];
`;

const schedule = trigger({ type: 'n8n-nodes-base.scheduleTrigger', version: 1.2, config: { name: 'Mondays 9:05am', parameters: { rule: { interval: [{ field: 'cronExpression', expression: '5 9 * * 1' }] } } } });
const byHand = trigger({ type: 'n8n-nodes-base.manualTrigger', version: 1, config: { name: 'Run by hand' } });
const check = node({
  type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: {
    name: 'Check last week', onError: 'continueRegularOutput',
    parameters: {
      method: 'POST', url: 'https://ai-ops-atlas.pages.dev/api/hooks/data/outcomes/evaluate', authentication: 'genericCredentialType', genericAuthType: 'httpBearerAuth',
      sendHeaders: true, headerParameters: { parameters: [{ name: 'Idempotency-Key', value: expr("{{ 'outcome-check-' + $now.toFormat('yyyy-MM-dd') }}") }] },
      sendBody: true, specifyBody: 'json', jsonBody: expr("{{ JSON.stringify({ at: $now.minus({ hours: 12 }).toISO(), correlationId: 'outcome-check-' + $execution.id }) }}"),
      options: { response: { response: { fullResponse: true, neverError: true } }, timeout: 30000 },
    },
    retryOnFail: true, maxTries: 3, waitBetweenTries: 5000,
  },
});
const note = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Write the weekly note', parameters: { mode: 'runOnceForAllItems', jsCode: NOTE_CODE } } });
const saveLibrary = node({
  type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: { name: 'Save to Output Library', parameters: { method: 'POST', url: 'https://ai-ops-atlas.pages.dev/api/hooks/outputs', authentication: 'genericCredentialType', genericAuthType: 'httpBearerAuth', sendBody: true, specifyBody: 'json', jsonBody: expr('{{ JSON.stringify($json.body) }}'), options: { timeout: 60000 } }, credentials: { httpBearerAuth: { id: 'Hs3VBO57UfcebZux', name: 'Atlas reports' } }, retryOnFail: true, maxTries: 3, waitBetweenTries: 5000 },
});

export default workflow('outcome-check', 'Priya · Weekly outcome check')
  .add(schedule).to(check).to(note).to(saveLibrary)
  .add(byHand).to(check);
