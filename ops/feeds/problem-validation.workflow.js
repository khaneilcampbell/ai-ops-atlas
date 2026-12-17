// Leila · Validate a customer problem (n8n, unpublished draft; run by hand only). Khaneil, 2026-12-07.
// The planned play benjaire-product-lab/problem-validation, which hands to commerce-operations-manager/listing-draft:
//   Leila (benjaire-product-lab) reads her latest product opportunity brief and Nadia's price facts from the Output
//   Library, the topics of Benjaire Flow inquiries (no names or emails) and the product list, and designs ONE cheap
//   test of the brief's top problem: a waitlist page or a pre-order notice, a success threshold, a time box and a
//   go or no-go rule. Fixed checks (no model) reject a plan without a number, a deadline, a $0 to $25 budget or with
//   made-up demand. The go or no-go is Khaneil's decision, recorded in Compass; only a "go" hands the product to
//   Sofia's listing draft. Nothing is published, sent, bought or charged here.
// One capped Claude Haiku call (at most $0.02). Writes only to the Output Library (add-only) and the usage log.
import { workflow, node, trigger, ifElse, expr } from '@n8n/workflow-sdk';

const HELPERS = `
const PRICE = { in: 0.1, out: 0.5 };
const MODEL = 'claude-haiku-5-5';
const str = (v) => (v == null ? '' : String(v).replace(/<[^>]+>/g, ' ').replace(/\\s+/g, ' ').trim());
const firstJson = (n) => { try { const j = $(n).first().json; return j && typeof j === 'object' ? j : {}; } catch (e) { return {}; } };
const allJson = (n) => { try { return $(n).all().map((i) => i.json); } catch (e) { return []; } };
const ranNode = (n) => { try { return $(n).all().length > 0; } catch (e) { return false; } };
function libItem(n) {
  const r = firstJson(n);
  if (r.statusCode !== 200) return { error: n + ': ' + (r.statusCode ? 'HTTP ' + r.statusCode : str(r.error || 'no answer')) };
  const it = r.body && Array.isArray(r.body.items) ? r.body.items[0] : null;
  return it && it.text ? { item: it } : { error: n + ': nothing saved yet' };
}
const section = (md, head) => { const m = String(md).split(/\\n(?=## )/).find((p) => p.replace(/^#+\\s*/, '').toLowerCase().startsWith(head)); return m ? m.split('\\n').slice(1).map((l) => l.replace(/^\\s*(?:\\d+\\.|-)\\s*/, '').trim()).filter(Boolean) : []; };
`;

const LEILA_CODE = HELPERS + `
const b = libItem('Read Leila brief');
if (b.error) return [{ json: { needsClaude: false, skip: b.error } }];
const md = String(b.item.text);
const rec = section(md, 'executive recommendation')[0] || '';
const buyer = section(md, 'target buyer');
const pricing = section(md, 'pricing hypothesis')[0] || '';
const unknowns = section(md, 'risks').filter((l) => /^(Unknown|Risk):/.test(l)).slice(0, 6);
const experiments = section(md, 'risks').filter((l) => /^Experiment:/.test(l)).slice(0, 3);
if (!rec) return [{ json: { needsClaude: false, skip: 'Leila\\'s latest brief has no executive recommendation', source: { outputId: b.item.outputId, version: b.item.version } } }];
const prices = libItem('Read price facts');
const themes = {};
for (const q of allJson('Flow inquiries')) if (q && !q.is_spam && q.topic) themes[str(q.topic).toLowerCase()] = (themes[str(q.topic).toLowerCase()] || 0) + 1;
const products = allJson('Products').filter((p) => p && p.name).map((p) => str(p.name) + ' (' + str(p.status) + ')').slice(0, 30);
const facts = { recommendation: rec, buyer, pricing, unknowns, experiments, inquiryTopics: Object.entries(themes).sort((a, c) => c[1] - a[1]).slice(0, 8).map(([t, n]) => t + ': ' + n), existingProducts: products, priceFacts: prices.error ? null : String(prices.item.text).slice(0, 2500) };
const system = 'You are Leila Haddad, Benjaire product lab lead. Design ONE cheap test of the problem in the brief before anything is built. Refer to the owner only as Khaneil. Plain words, no em dashes. Use only the facts given; never invent demand, survey results, prices paid or numbers of buyers. The test runs for 7 to 14 days, costs $0 to $25, takes no payment (a waitlist or a pre-order notice with no charge), and has one numeric success threshold and a go or no-go rule. Say plainly what is still a hypothesis.';
const schema = { type: 'object', additionalProperties: false, required: ['problem', 'test_kind', 'channel', 'page_headline', 'page_copy', 'success_metric', 'threshold', 'days', 'budget_usd', 'go_rule', 'no_go_rule', 'hypotheses'], properties: { problem: { type: 'string' }, test_kind: { type: 'string', enum: ['waitlist_page', 'preorder_notice', 'five_calls'] }, channel: { type: 'string' }, page_headline: { type: 'string' }, page_copy: { type: 'string' }, success_metric: { type: 'string' }, threshold: { type: 'integer' }, days: { type: 'integer' }, budget_usd: { type: 'integer' }, go_rule: { type: 'string' }, no_go_rule: { type: 'string' }, hypotheses: { type: 'array', items: { type: 'string' } } } };
const text = 'Brief facts: ' + JSON.stringify(facts);
const est = (Math.ceil((text.length + system.length) / 3) + 800) / 1e6 * PRICE.in + 1200 / 1e6 * PRICE.out;
if (est > 0.02) return [{ json: { needsClaude: false, skip: 'Estimated $' + est.toFixed(4) + ' is over the $0.02 cap, so Claude was not called.' } }];
return [{ json: { needsClaude: true, claudeBody: { model: MODEL, max_tokens: 1200, output_config: { effort: 'low', format: { type: 'json_schema', schema } }, system, messages: [{ role: 'user', content: text.slice(0, 24000) }] }, facts, source: { outputId: b.item.outputId, version: b.item.version }, priceSource: prices.error ? null : { outputId: prices.item.outputId, version: prices.item.version } } }];
`;

const CHECK_CODE = HELPERS + `
const at = new Date().toISOString(), exec = String($execution.id);
const runUrl = 'https://khancam15.app.n8n.cloud/workflow/' + $workflow.id + '/executions/' + exec;
const L = firstJson('Leila · design one cheap test');
let plan = null, usage = null, err = L.skip || null;
if (!err && ranNode('Ask Claude · Leila')) {
  const res = firstJson('Ask Claude · Leila');
  if (res.statusCode !== 200 || !res.body) err = 'Claude answered ' + (res.statusCode ? 'HTTP ' + res.statusCode : 'nothing');
  else if (res.body.stop_reason !== 'end_turn') err = 'Claude stopped: ' + res.body.stop_reason;
  else { try { plan = JSON.parse((res.body.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('')); } catch (e) { err = 'Claude answer was not JSON'; }
    const u = res.body.usage || {}, i = Number(u.input_tokens) || 0, o = Number(u.output_tokens) || 0;
    usage = { model: res.body.model || MODEL, inputTokens: i, outputTokens: o, costUsd: Math.round((i / 1e6 * PRICE.in + o / 1e6 * PRICE.out) * 1e6) / 1e6 }; }
}
const check = (label, pass, detail) => ({ label, pass: !!pass, detail: detail || '' });
const allText = plan ? [plan.page_headline, plan.page_copy, plan.problem].join(' ') : '';
const checks = plan ? [
  check('One numeric success threshold', Number.isInteger(plan.threshold) && plan.threshold > 0, String(plan.threshold)),
  check('Time box of 7 to 14 days', plan.days >= 7 && plan.days <= 14, plan.days + ' days'),
  check('Budget of $0 to $25', plan.budget_usd >= 0 && plan.budget_usd <= 25, '$' + plan.budget_usd),
  check('Takes no payment', !/\\b(charge|pay now|checkout|card)\\b/i.test(allText)),
  check('Claims no demand the brief does not show', !/\\b(\\d+%|thousands of|hundreds of|proven demand|customers love)\\b/i.test(allText)),
  check('Says what is still a hypothesis', (plan.hypotheses || []).length > 0),
  check('Has a go and a no-go rule', str(plan.go_rule).length > 10 && str(plan.no_go_rule).length > 10),
] : [check('A test plan came back', false, err)];
const ok = checks.every((c) => c.pass);
const md = ['# Validation plan · ' + (plan ? str(plan.problem).slice(0, 80) : 'no plan'), '', 'Leila, Benjaire product lab, from her product opportunity brief (Output Library ' + (L.source ? L.source.outputId + ' v' + L.source.version : 'unread') + ')' + (L.priceSource ? ' and Nadia\\'s price facts (' + L.priceSource.outputId + ')' : '') + '. n8n execution ' + exec + '. Nothing is published, sent or charged: Khaneil runs the test and records the go or no-go in Compass.', ''];
if (plan) md.push('**Problem:** ' + str(plan.problem), '', '**Test:** ' + plan.test_kind.replace(/_/g, ' ') + ' on ' + str(plan.channel) + ' for ' + plan.days + ' days, budget $' + plan.budget_usd, '', '**Success:** ' + str(plan.success_metric) + ', at least ' + plan.threshold, '', '- Go: ' + str(plan.go_rule), '- No-go: ' + str(plan.no_go_rule), '', '## Page', '', '**' + str(plan.page_headline) + '**', '', String(plan.page_copy).trim(), '', '## Still hypotheses', ...plan.hypotheses.map((h) => '- ' + str(h)), '');
md.push('## Checks (fixed rules, no model)', ...checks.map((c) => '- ' + (c.pass ? 'Pass' : 'Fail') + ' · ' + c.label + (c.detail ? ' (' + c.detail + ')' : '')), '', ok ? 'Decision pending: Khaneil records go or no-go in Compass after the test. A go hands the product to Sofia (commerce-operations-manager/listing-draft).' : 'Not ready for Khaneil: a check failed. Fix the brief or run again.');
const body = { source: { agent: 'benjaire-product-lab', execution: 'problem-validation-' + exec, workflow: $workflow.id, task: 'problem-validation', runUrl, project: 'benjaire', producedAt: at, via: 'n8n' }, artifacts: [{ id: 'validation-result.md', outputKey: 'benjaire-product-lab:validation-result', title: 'Validation plan', mime: 'text/markdown', text: md.join('\\n') + '\\n', summary: (ok ? 'One cheap test ready for Khaneil: ' : 'Validation plan failed a check: ') + (plan ? str(plan.problem).slice(0, 200) : err), requiresApproval: true }] };
const records = usage ? [{ at, provider: 'anthropic', model: usage.model, agent: 'benjaire-product-lab', project: 'benjaire', requests: 1, input_tokens: usage.inputTokens, output_tokens: usage.outputTokens, cost_usd: usage.costUsd, cost_type: 'estimate' }] : [];
return [{ json: { body, ok, checks, usage: records, costUsd: usage ? usage.costUsd : 0 } }];
`;

const byHand = trigger({ type: 'n8n-nodes-base.manualTrigger', version: 1, config: { name: 'Start validation (by hand)' } });
const libGet = (name, agent, key) => node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name, executeOnce: true, onError: 'continueRegularOutput', parameters: { method: 'GET', url: 'https://ai-ops-atlas.pages.dev/api/hooks/data/library?agent=' + agent + '&key=' + key, authentication: 'genericCredentialType', genericAuthType: 'httpBearerAuth', options: { response: { response: { fullResponse: true, neverError: true } }, timeout: 30000 } } } });
const readBrief = libGet('Read Leila brief', 'benjaire-product-lab', 'benjaire-product-lab:product-opportunity-brief');
const readPrices = libGet('Read price facts', 'market-research', 'market-research:price-facts-for-leila');
const table = (name, id, cached) => node({ type: 'n8n-nodes-base.dataTable', version: 1.1, config: { name, executeOnce: true, alwaysOutputData: true, parameters: { resource: 'row', operation: 'get', dataTableId: { __rl: true, mode: 'id', value: id, cachedResultName: cached }, returnAll: true } } });
const inquiries = table('Flow inquiries', '97B1uIGJHik2lh7u', 'flow_inquiries');
const products = table('Products', 'PWzwFndCR9D22o7i', 'commerce_products');
const code = (name, jsCode) => node({ type: 'n8n-nodes-base.code', version: 2, config: { name, executeOnce: true, parameters: { mode: 'runOnceForAllItems', jsCode } } });
const leila = code('Leila · design one cheap test', LEILA_CODE);
const cond = (name, test = '{{ $json.needsClaude }}') => ifElse({ version: 2.2, config: { name, parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' }, conditions: [{ leftValue: expr(test), operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' } } } });
const ask = (name) => node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name, onError: 'continueRegularOutput', parameters: { method: 'POST', url: 'https://api.anthropic.com/v1/messages', authentication: 'predefinedCredentialType', nodeCredentialType: 'anthropicApi', sendHeaders: true, headerParameters: { parameters: [{ name: 'anthropic-version', value: '2023-06-01' }] }, sendBody: true, specifyBody: 'json', jsonBody: expr('{{ JSON.stringify($json.claudeBody) }}'), options: { response: { response: { fullResponse: true, neverError: true } }, timeout: 120000 } }, credentials: { anthropicApi: { id: 'i2Qnw0322lJu6UAf', name: 'Anthropic (Benjaire)' } } } });
const ifLeila = cond('Design with Claude?');
const askLeila = ask('Ask Claude · Leila');
const checkPlan = code('Check and package the plan', CHECK_CODE);
const atlasPost = (name, url, body, once) => node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name, executeOnce: !!once, onError: 'continueRegularOutput', parameters: { method: 'POST', url, authentication: 'genericCredentialType', genericAuthType: 'httpBearerAuth', sendBody: true, specifyBody: 'json', jsonBody: expr(body), options: { response: { response: { fullResponse: true, neverError: true } }, timeout: 60000 } }, credentials: { httpBearerAuth: { id: 'Hs3VBO57UfcebZux', name: 'Atlas reports' } } } });
const saveLibrary = atlasPost('Save to Output Library', 'https://ai-ops-atlas.pages.dev/api/hooks/outputs', '{{ JSON.stringify($json.body) }}');
const ifCost = cond('Any Claude cost?', "{{ $('Check and package the plan').first().json.costUsd > 0 }}");
const recordCost = atlasPost('Record Claude cost', 'https://ai-ops-atlas.pages.dev/api/hooks/usage', "{{ JSON.stringify({ records: $('Check and package the plan').first().json.usage }) }}", true);

export default workflow('problem-validation', 'Leila · Validate a customer problem')
  .add(byHand).to(readBrief).to(readPrices).to(inquiries).to(products).to(leila)
  .add(leila).to(ifLeila.onTrue(askLeila.to(checkPlan)).onFalse(checkPlan))
  .add(checkPlan).to(saveLibrary).to(ifCost.onTrue(recordCost));
