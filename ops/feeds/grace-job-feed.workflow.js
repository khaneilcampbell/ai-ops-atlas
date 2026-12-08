// Grace · Daily AI job feed (n8n, unpublished draft until Khaneil publishes it). Autonomy upgrade B, 2026-12-06.
// Free public job APIs (Remotive, Arbeitnow, Jobicy) are fetched without a model; fixed rules filter and score
// them, drop roles already in career_applications or career_job_feed, and save the new ones as "suggested"
// rows. One capped Claude Haiku call (at most $0.01) ranks the day's new roles against Khaneil's verified
// facts, and the list goes to the Atlas Output Library. Khaneil keeps or drops each role ("I search, you keep
// or drop"); a suggested role is never an application. Source of the n8n workflow: this file (Workflow SDK).
import { workflow, node, trigger, ifElse, expr } from '@n8n/workflow-sdk';

const PICK_CODE = `
const STEP = { agent: 'career-studio-lead', project: 'khaneilcampbell/khaneilcampbell', model: 'claude-haiku-5-5', effort: 'low', maxTokens: 1500, capUsd: 0.01, maxInputChars: 12000 };
const PRICE = { in: 0.1, out: 0.5 };
const DAY = 86400000, now = Date.now();
const str = (v) => (v == null ? '' : String(v).replace(/<[^>]+>/g, ' ').replace(/\\s+/g, ' ').trim());
const normUrl = (u) => str(u).toLowerCase().replace(/[?#].*$/, '').replace(/\\/+$/, '');
const body = (n) => { try { const j = $(n).first().json; return j && typeof j === 'object' ? j : {}; } catch (e) { return {}; } };

const STRONG = [['ai engineer', 4], ['machine learning', 3], ['ml engineer', 3], ['llm', 3], ['generative ai', 3], ['genai', 3], ['applied ai', 3], ['ai solutions', 3], ['ai automation', 3], ['ai agent', 3], ['agentic', 2], ['prompt', 1], ['automation engineer', 2], ['solutions engineer', 1], ['ai ', 1], ['python', 1], ['security engineer', 1], ['detection', 1], ['n8n', 2], ['workflow automation', 2]];
const TOO_SENIOR = /\\b(senior|sr\\.?|staff|principal|lead|director|head of|vp|vice president|manager|architect)\\b/i;
const US_OK = /(usa|united states|\\bus\\b|u\\.s\\.|north america|americas|worldwide|anywhere|global)/i;
const NOT_US = /(germany|deutschland|berlin|munich|hamburg|europe only|eu only|uk only|emea only|india only|latam only)/i;

const raw = [];
for (const j of body('Remotive jobs').jobs || []) raw.push({ source: 'Remotive', url: j.url, title: j.title, company: j.company_name, location: j.candidate_required_location, posted: j.publication_date, text: [j.category, (j.tags || []).join(' '), j.job_type, j.description].join(' ') });
for (const j of body('Arbeitnow jobs').data || []) if (j.remote) raw.push({ source: 'Arbeitnow', url: j.url, title: j.title, company: j.company_name, location: j.location, posted: j.created_at ? new Date(j.created_at * 1000).toISOString() : null, text: [(j.tags || []).join(' '), (j.job_types || []).join(' '), j.description].join(' ') });
for (const j of body('Jobicy jobs').jobs || []) raw.push({ source: 'Jobicy', url: j.url, title: j.jobTitle, company: j.companyName, location: j.jobGeo, posted: j.pubDate, text: [[].concat(j.jobIndustry || []).join(' '), [].concat(j.jobType || []).join(' '), j.jobLevel, j.jobExcerpt].join(' ') });

const known = new Set();
for (const n of ['Career applications', 'Job feed so far']) { try { for (const i of $(n).all()) { const u = normUrl(i.json.job_url); if (u) known.add(u); } } catch (e) {} }

const seen = new Set(), picked = [];
const counts = { fetched: raw.length, old: 0, senior: 0, location: 0, noMatch: 0, known: 0 };
for (const r of raw) {
  const url = normUrl(r.url), title = str(r.title);
  if (!url || !title || seen.has(url)) continue;
  seen.add(url);
  const posted = Date.parse(r.posted || '');
  if (!Number.isFinite(posted) || posted < now - 7 * DAY) { counts.old++; continue; }
  if (TOO_SENIOR.test(title)) { counts.senior++; continue; }
  const loc = str(r.location);
  if (NOT_US.test(loc) || (loc && !US_OK.test(loc) && !/remote/i.test(loc))) { counts.location++; continue; }
  const hay = (' ' + title + ' ' + str(r.text) + ' ').toLowerCase();
  const inTitle = (' ' + title.toLowerCase() + ' ');
  let score = 0; const matched = [];
  for (const [k, w] of STRONG) if (hay.includes(k)) { score += w + (inTitle.includes(k) ? w : 0); matched.push(k.trim()); }
  if (score < 4) { counts.noMatch++; continue; }
  if (known.has(url)) { counts.known++; continue; }
  picked.push({ job_url: str(r.url), title: title.slice(0, 200), company: str(r.company).slice(0, 120), source: r.source, location: loc.slice(0, 120) || 'Remote', posted_at: new Date(posted).toISOString(), found_at: new Date(now).toISOString(), score, matched: matched.slice(0, 8).join(', '), status: 'suggested', excerpt: str(r.text).slice(0, 500) });
}
picked.sort((a, b) => b.score - a.score || b.posted_at.localeCompare(a.posted_at));
const fresh = picked.slice(0, 15);

let facts = [];
try { facts = $('Verified facts').all().map((i) => i.json).filter((f) => f && f.confirmed && f.claim).map((f) => str(f.claim)).slice(0, 25); } catch (e) {}

const SCHEMA = { type: 'object', additionalProperties: false, required: ['headline', 'ranked'], properties: { headline: { type: 'string' }, ranked: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['n', 'fit', 'gap'], properties: { n: { type: 'integer' }, fit: { type: 'string' }, gap: { type: 'string' } } } } } };
const SYSTEM = 'You are Grace Mwangi, Personal & Career Strategist on Atlas. Rank today\\'s new job postings for Khaneil, who is moving into AI engineering. Refer to the owner only as Khaneil. Plain words, no em dashes. Use only the facts given; never add a fact, skill or number that is not in them. Khaneil decides which roles to keep; you only rank. headline: one line under 100 characters. ranked: at most 8 postings, best first, n = the posting number given; fit = one line on why it matches Khaneil\\'s verified facts; gap = one line on the biggest requirement his facts do not show (or "none seen").';
let claudeBody = null, skip = null, estimateUsd = null;
if (!fresh.length) skip = 'No new roles today, so Claude was not called ($0).';
else {
  let brief = 'Khaneil\\'s verified facts:\\n' + (facts.length ? facts.map((f) => '- ' + f).join('\\n') : '- (none confirmed yet)') + '\\n\\nNew postings:\\n' + fresh.map((r, i) => (i + 1) + '. ' + r.title + ' at ' + (r.company || 'unknown') + ' (' + r.location + ', ' + r.source + '). Matched: ' + r.matched + '. ' + r.excerpt).join('\\n');
  if (brief.length > STEP.maxInputChars) brief = brief.slice(0, STEP.maxInputChars);
  const est = (Math.ceil((brief.length + SYSTEM.length) / 3) + 800) / 1e6 * PRICE.in + STEP.maxTokens / 1e6 * PRICE.out;
  if (est > STEP.capUsd) skip = 'Estimated $' + est.toFixed(4) + ' is over the $' + STEP.capUsd + ' cap, so Claude was not called.';
  else { estimateUsd = Math.round(est * 1e6) / 1e6; claudeBody = { model: STEP.model, max_tokens: STEP.maxTokens, output_config: { effort: STEP.effort, format: { type: 'json_schema', schema: SCHEMA } }, system: SYSTEM, messages: [{ role: 'user', content: brief }] }; }
}
return [{ json: { fresh, counts, factsUsed: facts.length, hasNew: fresh.length > 0, needsClaude: !!claudeBody, claudeBody, skip, estimateUsd } }];
`;

const WRITE_CODE = `
const STEP = { agent: 'career-studio-lead', project: 'khaneilcampbell/khaneilcampbell', model: 'claude-haiku-5-5' };
const PRICE = { in: 0.1, out: 0.5 };
const str = (v) => (v == null ? '' : String(v).replace(/\\s+/g, ' ').trim());
const p = $('Pick roles').first().json;
let result = null;
try {
  const res = $('Ask Claude (Haiku)').first().json;
  const b = res && res.body;
  if (!res || res.statusCode !== 200 || !b) result = { ok: false, error: 'Claude answered ' + (res && res.statusCode ? 'HTTP ' + res.statusCode : 'nothing') };
  else if (b.stop_reason === 'refusal' || b.stop_reason === 'max_tokens') result = { ok: false, error: 'Claude stopped: ' + b.stop_reason };
  else {
    const text = (b.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
    const u = b.usage || {}, inT = Number(u.input_tokens) || 0, outT = Number(u.output_tokens) || 0;
    try { result = { ok: true, data: JSON.parse(text), usage: { model: b.model || STEP.model, inputTokens: inT, outputTokens: outT, costUsd: Math.round((inT / 1e6 * PRICE.in + outT / 1e6 * PRICE.out) * 1e6) / 1e6 } }; }
    catch (e) { result = { ok: false, error: 'Claude answer was not JSON' }; }
  }
} catch (e) { result = null; }
const ok = result && result.ok, d = ok ? result.data : null;
const day = new Date().toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const head = ok && str(d.headline) ? str(d.headline) : p.fresh.length + ' new roles worth a look';
const note = ok ? 'Ranked by Claude (' + result.usage.model + ', ' + result.usage.inputTokens + ' in / ' + result.usage.outputTokens + ' out tokens, about $' + result.usage.costUsd.toFixed(4) + ') from the postings and your verified facts.' : p.skip || ('Claude did not rank this run (' + ((result && result.error) || 'no answer') + '); roles are in score order.');
const L = ['# New AI roles · ' + day, '', 'Grace Mwangi, from free job boards (Remotive, Arbeitnow, Jobicy). ' + note, '', '**' + head + '**', '', 'Keep or drop each one; nothing is applied for until you say so.', ''];
const order = ok ? (d.ranked || []).filter((r) => p.fresh[r.n - 1]).map((r) => ({ r: p.fresh[r.n - 1], fit: str(r.fit), gap: str(r.gap) })) : [];
const listed = new Set(order.map((o) => o.r.job_url));
for (const r of p.fresh) if (!listed.has(r.job_url)) order.push({ r, fit: '', gap: '' });
order.forEach((o, i) => {
  L.push((i + 1) + '. **[' + o.r.title + '](' + o.r.job_url + ')** at ' + (o.r.company || 'unknown') + ' · ' + o.r.location + ' · ' + o.r.source + ' · posted ' + o.r.posted_at.slice(0, 10));
  if (o.fit) L.push('   - Fit: ' + o.fit);
  if (o.gap) L.push('   - Gap: ' + o.gap);
  L.push('   - Matched: ' + o.r.matched);
});
const c = p.counts;
L.push('', 'Checked ' + c.fetched + ' postings: ' + c.old + ' older than a week, ' + c.senior + ' senior titles, ' + c.location + ' outside the US or worldwide, ' + c.noMatch + ' not about AI or automation, ' + c.known + ' already in your tracker or this feed.');
L.push('', 'Saved as "suggested" in the n8n data table career_job_feed. Source links go to each job board, which asks to be credited.');
const artifact = { id: 'job-feed.md', outputKey: STEP.agent + ':job-feed', title: 'New AI roles (daily)', mime: 'text/markdown', summary: head.slice(0, 2000), text: L.join('\\n') + '\\n' };
const usage = ok ? { at: new Date().toISOString(), provider: 'anthropic', model: result.usage.model, agent: STEP.agent, project: STEP.project, requests: 1, input_tokens: result.usage.inputTokens, output_tokens: result.usage.outputTokens, cost_usd: result.usage.costUsd, cost_type: 'estimate' } : null;
const body = { source: { agent: STEP.agent, execution: 'job-feed-' + $execution.id, workflow: $workflow.id, task: 'job-feed', runUrl: 'https://khancam15.app.n8n.cloud/workflow/' + $workflow.id + '/executions/' + $execution.id, project: 'github-profile', producedAt: new Date().toISOString(), via: 'n8n' }, artifacts: [artifact] };
return [{ json: { body, usage, claudeUsed: !!usage, summary: artifact.summary } }];
`;

const ROWS_CODE = `
return $('Pick roles').first().json.fresh.map((r) => ({ json: { job_url: r.job_url, title: r.title, company: r.company, source: r.source, location: r.location, posted_at: r.posted_at, found_at: r.found_at, score: r.score, matched: r.matched, status: 'suggested' } }));
`;

const schedule = trigger({ type: 'n8n-nodes-base.scheduleTrigger', version: 1.2, config: { name: 'Weekdays 7:30am', parameters: { rule: { interval: [{ field: 'cronExpression', expression: '30 7 * * 1-5' }] } } } });
const byHand = trigger({ type: 'n8n-nodes-base.manualTrigger', version: 1, config: { name: 'Run by hand' } });

const getJson = (name, url) => node({
  type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: { name, executeOnce: true, onError: 'continueRegularOutput', parameters: { method: 'GET', url, options: { timeout: 30000 } } },
});
const remotive = getJson('Remotive jobs', 'https://remotive.com/api/remote-jobs?category=software-dev&limit=200');
const arbeitnow = getJson('Arbeitnow jobs', 'https://www.arbeitnow.com/api/job-board-api');
const jobicy = getJson('Jobicy jobs', 'https://jobicy.com/api/v2/remote-jobs?count=50&geo=usa');

const table = (name, id, cached) => node({
  type: 'n8n-nodes-base.dataTable', version: 1.1,
  config: { name, executeOnce: true, alwaysOutputData: true, parameters: { resource: 'row', operation: 'get', dataTableId: { __rl: true, mode: 'id', value: id, cachedResultName: cached }, returnAll: true } },
});
const apps = table('Career applications', 'hFhMgfm236UyA8ii', 'career_applications');
const feedSoFar = table('Job feed so far', '4tWrfFjp0waukRJU', 'career_job_feed');
const facts = table('Verified facts', '8OMExF9yYdnHwwvj', 'career_verified_facts');

const pick = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Pick roles', executeOnce: true, parameters: { mode: 'runOnceForAllItems', jsCode: PICK_CODE } } });

const cond = (name, field) => ifElse({ version: 2.2, config: { name, parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' }, conditions: [{ leftValue: expr('{{ $json.' + field + ' }}'), operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' } } } });
const anyNew = cond('Any new roles?', 'hasNew');
const rankWithClaude = cond('Rank with Claude?', 'needsClaude');
const claudeUsed = cond('Claude used?', 'claudeUsed');

const askClaude = node({
  type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: {
    name: 'Ask Claude (Haiku)', onError: 'continueRegularOutput',
    parameters: { method: 'POST', url: 'https://api.anthropic.com/v1/messages', authentication: 'predefinedCredentialType', nodeCredentialType: 'anthropicApi', sendHeaders: true, headerParameters: { parameters: [{ name: 'anthropic-version', value: '2023-06-01' }] }, sendBody: true, specifyBody: 'json', jsonBody: expr('{{ JSON.stringify($json.claudeBody) }}'), options: { response: { response: { fullResponse: true, neverError: true } }, timeout: 120000 } },
    credentials: { anthropicApi: { id: 'i2Qnw0322lJu6UAf', name: 'Anthropic (Benjaire)' } },
  },
});
const write = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Write list', executeOnce: true, parameters: { mode: 'runOnceForAllItems', jsCode: WRITE_CODE } } });
const atlasPost = (name, url, body) => node({
  type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: { name, executeOnce: true, onError: 'continueRegularOutput', parameters: { method: 'POST', url, authentication: 'genericCredentialType', genericAuthType: 'httpBearerAuth', sendBody: true, specifyBody: 'json', jsonBody: expr(body), options: { timeout: 60000 } }, credentials: { httpBearerAuth: { id: 'Hs3VBO57UfcebZux', name: 'Atlas reports' } } },
});
const recordCost = atlasPost('Record Claude cost', 'https://ai-ops-atlas.pages.dev/api/hooks/usage', "{{ JSON.stringify({ records: [$('Write list').first().json.usage] }) }}");
const saveLibrary = atlasPost('Save to Output Library', 'https://ai-ops-atlas.pages.dev/api/hooks/outputs', "{{ JSON.stringify($('Write list').first().json.body) }}");
const rows = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'New roles as rows', executeOnce: true, parameters: { mode: 'runOnceForAllItems', jsCode: ROWS_CODE } } });
const save = node({
  type: 'n8n-nodes-base.dataTable', version: 1.1,
  config: { name: 'Save suggested roles', parameters: { resource: 'row', operation: 'insert', dataTableId: { __rl: true, mode: 'id', value: '4tWrfFjp0waukRJU', cachedResultName: 'career_job_feed' }, columns: { mappingMode: 'autoMapInputData', value: null } } },
});

export default workflow('grace-job-feed', 'Grace · Daily AI job feed')
  .add(schedule).to(remotive).to(arbeitnow).to(jobicy).to(apps).to(feedSoFar).to(facts).to(pick)
  .add(byHand).to(remotive)
  .add(pick).to(anyNew.onTrue(rankWithClaude.onTrue(askClaude.to(write)).onFalse(write)))
  .add(write).to(claudeUsed.onTrue(recordCost.to(saveLibrary)).onFalse(saveLibrary))
  .add(saveLibrary).to(rows).to(save);
