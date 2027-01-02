// Leila · Build a product test (n8n, unpublished draft; by hand only). ATLAS-N8N-001 P01 step 2, 2027-01-02.
// The second half of Leila's play benjaire-product-lab/problem-validation: after Khaneil has run the cheap demand
// test from "Leila · Validate a customer problem" (fLSNv8UT4wgZGlNz), he fills in this private form (n8n login)
// with what the test saw and his go or no-go. The Code node reads Leila's latest validation plan from the Output
// Library and builds the product test packet with the app's own rules (src/commerce/productTest.ts, bundled into
// PRODUCT_TEST_JS by ops/feeds/product-test.bundle.mjs): sources, price and margin after fees, success counted in
// verified orders only, the objective code and what is still missing. It saves the packet to the Output Library
// (add-only, needs Khaneil's approval) and nothing else: no model call, no shop proposal, no listing, no email.
// The Commerce · Product Lab hand-off input is written into the packet for Khaneil to use after he approves it.
import { workflow, node, trigger, ifElse, expr } from '@n8n/workflow-sdk';

// JSON string of ops/feeds/product-test.bundle.js, put in by build-sdk.mjs (and by the test).
const PRODUCT_TEST_JS = __PRODUCT_TEST__;

const BUILD_CODE = PRODUCT_TEST_JS + `
const str = (v) => (v == null ? '' : String(v).replace(/\\s+/g, ' ').trim());
const num = (v) => { const n = Number(String(v == null ? '' : v).replace(/[$,\\s]/g, '')); return Number.isFinite(n) ? n : NaN; };
const f = $('Khaneil records the test result').first().json;
const lib = $('Read validation plan').first().json;
const at = new Date().toISOString(), exec = String($execution.id);
const item = lib && lib.statusCode === 200 && lib.body && Array.isArray(lib.body.items) ? lib.body.items[0] : null;
const planText = item && item.text ? String(item.text) : '';
const success = /\\*\\*Success:\\*\\*\\s*(.+?),\\s*at least\\s*(\\d+)/i.exec(planText);
const decision = /^go$/i.test(str(f['Decision'])) ? 'go' : /no/i.test(str(f['Decision'])) ? 'no_go' : 'pending';
const observed = str(f['What the test saw (number)']) === '' ? null : num(f['What the test saw (number)']);
const evidence = String(f['Evidence (one per line: observed|quoted|estimate|assumption | what was seen | https link or none | YYYY-MM-DD)'] || '').split(/\\n+/).map((l) => l.split('|').map((x) => x.trim())).filter((p) => p.length >= 4 && p[1]).slice(0, 20).map(([kind, claim, url, seenOn]) => ({ kind: ['observed', 'quoted', 'estimate', 'assumption'].includes(kind.toLowerCase()) ? kind.toLowerCase() : 'assumption', claim: claim.slice(0, 300), url: /^https:\\/\\/\\S+$/.test(url) ? url.slice(0, 300) : null, seenOn: /^\\d{4}-\\d{2}-\\d{2}$/.test(seenOn) ? seenOn : at.slice(0, 10) }));
const initiative = PT.COMMERCE_INITIATIVES.find((i) => i.id === str(f['Initiative']) ) || PT.COMMERCE_INITIATIVES[0];
const price = num(f['Price (USD)']);
const input = {
  id: str(f['Test code (like PT-001)']).toUpperCase().slice(0, 20) || 'PT-' + exec,
  provenance: /yes/i.test(str(f['Practice run?'])) ? 'test' : 'live',
  initiative,
  objectiveCode: str(f['Objective code (like BJR-001)']).toUpperCase(),
  product: { title: str(f['Product title']).slice(0, 120), publicText: str(f['Product title']) + ' ' + str(f['Buyer-facing text']), audience: str(f['Audience']).slice(0, 200), productType: str(f['Product type']).toLowerCase(), needsInventory: /yes/i.test(str(f['Needs inventory?'])) },
  validation: { libraryOutputId: item ? str(item.outputId) : 'not-found', libraryVersion: item ? Number(item.version) || 0 : 0, metric: success ? str(success[1]) : 'unknown', threshold: success ? Number(success[2]) : Infinity, observed: Number.isFinite(observed) ? observed : null, decision, decidedBy: decision === 'pending' ? null : 'person' },
  evidence,
  pricing: { priceUsd: price, productionCostUsd: num(f['Production cost per sale (USD)']) || 0, startup: [{ item: initiative.policies.marketplace + ' listing fee', amountUsd: 0.2, basis: 'verified', source: 'https://etsy.com/legal/fees' }] },
  test: { channel: str(f['Channel']) || initiative.policies.marketplace, days: num(f['Days']), budgetUsd: num(f['Test budget (USD)']) || 0, success: { metric: 'verified_orders', threshold: num(f['Success: verified paid orders']) }, stopRule: str(f['Stop rule']) },
};
if (!(price > 0)) return [{ json: { ok: false, error: 'Price must be above zero.' } }];
const p = PT.buildProductTest(input, at);
const handoff = p.handoff ? ['', '## Shop hand-off (only after Khaneil approves this packet)', '', 'Commerce · Product Lab hand-off, action propose:', '', '~~~json', JSON.stringify(p.handoff, null, 1), '~~~'] : ['', '## Shop hand-off', '', p.handoffNote];
const planNote = item ? [] : ['', 'Leila\\'s validation plan could not be read (' + (lib && lib.statusCode ? 'HTTP ' + lib.statusCode : 'no answer') + '), so demand is treated as unverified.'];
const art = p.library.artifacts[0];
art.text = art.text + [...planNote, ...handoff].join('\\n') + '\\n';
const body = { source: { ...p.library.source, execution: 'product-test-' + exec, workflow: $workflow.id, runUrl: 'https://khancam15.app.n8n.cloud/workflow/' + $workflow.id + '/executions/' + exec, via: 'n8n' }, artifacts: [art] };
return [{ json: { ok: true, ready: p.ready, blockers: p.blockers, provenance: p.provenance, handoff: p.handoff, body } }];
`;

const FIELDS = [
  ['Test code (like PT-001)', 'text', true], ['Practice run?', 'dropdown', true, ['No, a real proposal', 'Yes, practice only']],
  ['Initiative', 'dropdown', true, ['passion-product-001', 'atlas-com-002']], ['Objective code (like BJR-001)', 'text', true],
  ['Product title', 'text', true], ['Buyer-facing text', 'textarea', false], ['Audience', 'text', true],
  ['Product type', 'dropdown', true, ['doc', 'presentation', 'video', 'image', 'other']], ['Needs inventory?', 'dropdown', true, ['No', 'Yes']],
  ['What the test saw (number)', 'number', false], ['Decision', 'dropdown', true, ['Go', 'No-go', 'Not yet']],
  ['Evidence (one per line: observed|quoted|estimate|assumption | what was seen | https link or none | YYYY-MM-DD)', 'textarea', true],
  ['Price (USD)', 'number', true], ['Production cost per sale (USD)', 'number', false], ['Channel', 'text', false],
  ['Days', 'number', true], ['Test budget (USD)', 'number', false], ['Success: verified paid orders', 'number', true], ['Stop rule', 'text', true],
];

const form = trigger({ type: 'n8n-nodes-base.formTrigger', version: 2.6, config: { name: 'Khaneil records the test result', parameters: { authentication: 'n8nUserAuth', formTitle: 'Product test: what the demand test saw', formDescription: 'Only Khaneil fills this in (n8n login). It builds a product test packet for the Output Library and sends nothing else.', formFields: { values: FIELDS.map(([fieldLabel, fieldType, requiredField, options]) => ({ fieldLabel, fieldType, requiredField, ...(options ? { fieldOptions: { values: options.map((option) => ({ option })) } } : {}) })) }, responseMode: 'lastNode', options: { appendAttribution: false, path: 'product-test', ignoreBots: true } } } });
const libGet = (name, agent, key) => node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name, executeOnce: true, onError: 'continueRegularOutput', parameters: { method: 'GET', url: 'https://ai-ops-atlas.pages.dev/api/hooks/data/library?agent=' + agent + '&key=' + key, authentication: 'genericCredentialType', genericAuthType: 'httpBearerAuth', options: { response: { response: { fullResponse: true, neverError: true } }, timeout: 30000 } } } });
const readPlan = libGet('Read validation plan', 'benjaire-product-lab', 'benjaire-product-lab:validation-result');
const code = (name, jsCode) => node({ type: 'n8n-nodes-base.code', version: 2, config: { name, executeOnce: true, parameters: { mode: 'runOnceForAllItems', jsCode } } });
const buildPacket = code('Build the product test', BUILD_CODE);
const cond = (name, test) => ifElse({ version: 2.2, config: { name, parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' }, conditions: [{ leftValue: expr(test), operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' } } } });
const ifBuilt = cond('Packet built?', '{{ $json.ok }}');
const atlasPost = (name, url, body) => node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name, onError: 'continueRegularOutput', parameters: { method: 'POST', url, authentication: 'genericCredentialType', genericAuthType: 'httpBearerAuth', sendBody: true, specifyBody: 'json', jsonBody: expr(body), options: { response: { response: { fullResponse: true, neverError: true } }, timeout: 60000 } }, credentials: { httpBearerAuth: { id: 'Hs3VBO57UfcebZux', name: 'Atlas reports' } } } });
const saveLibrary = atlasPost('Save to Output Library', 'https://ai-ops-atlas.pages.dev/api/hooks/outputs', '{{ JSON.stringify($json.body) }}');
const done = node({ type: 'n8n-nodes-base.form', version: 2.5, config: { name: 'Saved page', parameters: { operation: 'completion', completionTitle: 'Product test saved for review', completionMessage: "={{ $('Build the product test').first().json.ready ? 'Ready for your approval in the Library. Nothing was listed or sent.' : 'Saved as not ready: ' + $('Build the product test').first().json.blockers.length + ' gate(s) failed. See the Library.' }}", options: {} } } });
const failed = node({ type: 'n8n-nodes-base.form', version: 2.5, config: { name: 'Not built page', parameters: { operation: 'completion', completionTitle: 'Not built', completionMessage: "={{ $('Build the product test').first().json.error }}", options: {} } } });

export default workflow('product-test', 'Leila · Build a product test')
  .add(form).to(readPlan).to(buildPacket)
  .add(buildPacket).to(ifBuilt.onTrue(saveLibrary.to(done)).onFalse(failed));
