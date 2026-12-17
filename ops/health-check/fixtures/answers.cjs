// Made-up read answers for the health check tests: no network, no keys.
const NOW = Date.parse('2026-11-29T12:15:00Z');
const ago = (h) => new Date(NOW - h * 3600000).toISOString();
function answers(over = {}) {
  return {
    nowMs: NOW, n8nBase: 'https://n8n.example', selfId: 'SELF', catalogN8n: ['WF_OK', 'WF_FAIL'],
    health: { statusCode: 200, body: { overall: 'degraded', checkedAt: ago(0), checks: [
      { id: 'database', label: 'Atlas database (D1)', state: 'healthy', detail: '12 ms', critical: true, checkedAt: ago(0) },
      { id: 'github', label: 'GitHub API', state: 'degraded', detail: '4% of hourly allowance left', checkedAt: ago(0) },
      { id: 'cloudflare', label: 'Cloudflare deploys', state: 'unknown', detail: 'CLOUDFLARE_API_TOKEN not set', checkedAt: ago(0) },
    ], credentials: [{ id: 'n8n', label: 'n8n API key', configured: true, scope: 'read' }, { id: 'slack', label: 'Slack webhook', configured: false, scope: 'alerts' }] } },
    n8nWorkflows: { statusCode: 200, body: { data: [
      { id: 'WF_OK', name: 'Atlas · Agent Registry', active: true }, { id: 'WF_FAIL', name: 'Shop · Flow follow ups', active: true },
      { id: 'WF_STRAY', name: 'My workflow', active: true }, { id: 'WF_DRAFT', name: 'Draft thing', active: false }, { id: 'SELF', name: 'Atlas · System Health Check', active: true },
    ] } },
    n8nExecutions: { statusCode: 200, body: { data: [
      { id: '11', workflowId: 'WF_OK', status: 'success', startedAt: ago(2), stoppedAt: ago(2) },
      { id: '12', workflowId: 'WF_FAIL', status: 'error', startedAt: ago(1), stoppedAt: ago(1) },
      { id: '10', workflowId: 'WF_FAIL', status: 'success', startedAt: ago(5), stoppedAt: ago(5) },
    ] } },
    github: [
      { repo: 'demo/app', branch: 'main', statusCode: 200, body: { workflow_runs: [
        { id: 2, name: 'CI', head_branch: 'main', status: 'completed', conclusion: 'failure', created_at: ago(1), html_url: 'https://github.com/demo/app/actions/runs/2' },
        { id: 1, name: 'CI', head_branch: 'main', status: 'completed', conclusion: 'success', created_at: ago(3) },
        { id: 3, name: 'Visual', head_branch: 'feature', status: 'completed', conclusion: 'failure', created_at: ago(1) },
      ] } },
      { repo: 'demo/site', branch: 'main', statusCode: 404, body: { message: 'Not Found' } },
    ],
    ...over,
  };
}
/** Both watched feeds switched on, each with a recent successful run. */
const feedsOk = () => ['8L5mOUTNkcizMBcf', 'XnhPbcFa59gIhxJf'].map((id, i) => ({ id, workflow: { statusCode: 200, body: { active: true } }, executions: { statusCode: 200, body: { data: [{ id: String(50 + i), workflowId: id, status: 'success', startedAt: ago(5) }] } } }));
const healthy = () => answers({
  feeds: feedsOk(),
  health: { statusCode: 200, body: { overall: 'healthy', checks: [{ id: 'database', label: 'Atlas database (D1)', state: 'healthy', detail: '9 ms', critical: true, checkedAt: ago(0) }], credentials: [] } },
  n8nWorkflows: { statusCode: 200, body: { data: [{ id: 'WF_OK', name: 'Atlas · Agent Registry', active: true }] } },
  n8nExecutions: { statusCode: 200, body: { data: [{ id: '11', workflowId: 'WF_OK', status: 'success', startedAt: ago(2) }] } },
  github: [{ repo: 'demo/app', branch: 'main', statusCode: 200, body: { workflow_runs: [{ id: 1, name: 'CI', head_branch: 'main', status: 'completed', conclusion: 'success', created_at: ago(3) }] } }],
});
module.exports = { NOW, answers, healthy, feedsOk };
