// Atlas · Business data counts (n8n, published since 2026-12-15). Khaneil, 2026-12-07: "Applications, products, orders and
// inquiries live in n8n tables that Atlas can't see. Mirror their counts into the Atlas database."
// Daily at 6:30am New York (and by hand) it reads the four n8n data tables, counts rows per status plus a few fixed
// figures (src/data/businessCounts.ts lists them), and posts ONLY those numbers to Atlas
// (POST /api/hooks/data/business-counts, migration 0013). No name, email, message, link or token leaves n8n.
// No model. Writes only count rows, which Atlas keeps append-only. Priya (atlas-health-monitor) owns it.
//
// Key: "Send counts to Atlas" needs the n8n Bearer credential "Atlas business counts key", whose value is the
// `business-counts:` entry of the Pages secret ATLAS_DATA_KEYS (server/data/policy.ts). Khaneil adds it; the id is
// not pinned here because the credential is made in n8n. Until Dec 19 no credential was attached: every run
// answered {"error":"Credentials not found"} and still finished as success, so business_counts stayed empty
// (ATLAS-GENESIS-001 G-2, n8n exec 3560). "Check Atlas answer" now fails the run unless Atlas saved or skipped rows.
import { workflow, node, trigger, expr } from '@n8n/workflow-sdk';

const COUNT_CODE = `
const DAY = 86400000;
const now = Date.now();
const rows = (n) => { try { return $(n).all().map((i) => i.json).filter((r) => r && Object.keys(r).length); } catch (e) { return []; } };
const at = (v) => { const t = v ? new Date(v).getTime() : NaN; return Number.isFinite(t) ? t : null; };
const within = (v, days) => { const t = at(v); return t !== null && t <= now && t >= now - days * DAY; };
// A status is a short system word; anything that looks like free text (an email, a link, a sentence) counts as other.
const statusName = (v) => { const raw = String(v == null || v === '' ? 'none' : v).trim(); if (raw.length > 30 || /[@:/]|\\s{2}|\\.[a-z]/i.test(raw) || raw.split(/\\s+/).length > 3) return 'other'; return raw.toLowerCase().replace(/[^a-z0-9 _-]/g, '').trim() || 'other'; };
function byStatus(list) {
  const out = {};
  for (const r of list) { const k = /^[a-z0-9]/.test(statusName(r.status)) ? statusName(r.status) : 'other'; out[k] = (out[k] || 0) + 1; }
  const keys = Object.keys(out).sort((a, b) => out[b] - out[a]);
  if (keys.length <= 20) return out;
  const kept = {}; let other = 0;
  keys.forEach((k, i) => { if (i < 19) kept[k] = out[k]; else other += out[k]; });
  kept.other = (kept.other || 0) + other;
  return kept;
}
const apps = rows('Applications'), products = rows('Products'), orders = rows('Orders'), inquiries = rows('Inquiries');
const paid30 = orders.filter((o) => within(o.paid_at, 30));
const counts = [
  { source: 'career_applications', total: apps.length, byStatus: byStatus(apps), figures: { submitted: apps.filter((a) => at(a.submitted_at) !== null).length, submitted_7d: apps.filter((a) => within(a.submitted_at, 7)).length, drafted: apps.filter((a) => at(a.drafted_at) !== null).length } },
  { source: 'commerce_products', total: products.length, byStatus: byStatus(products), figures: { published: products.filter((p) => at(p.published_at) !== null).length, drafted: products.filter((p) => at(p.drafted_at) !== null).length } },
  { source: 'shop_orders', total: orders.length, byStatus: byStatus(orders.map((o) => ({ status: o.delivered ? 'delivered' : at(o.paid_at) !== null ? 'paid' : 'unpaid' }))), figures: { paid: orders.filter((o) => at(o.paid_at) !== null).length, paid_30d: paid30.length, delivered: orders.filter((o) => o.delivered === true).length, revenue_cents_30d: paid30.reduce((s, o) => s + Math.max(0, Math.round(Number(o.amount_cents) || 0)), 0) } },
  { source: 'flow_inquiries', total: inquiries.length, byStatus: byStatus(inquiries), figures: { received_7d: inquiries.filter((q) => within(q.received_at, 7)).length, spam: inquiries.filter((q) => q.is_spam === true).length } },
];
const run = 'n8n:' + $workflow.id + ':' + $execution.id;
return [{ json: { body: { countedAt: new Date(now).toISOString(), run, counts }, run } }];
`;

const daily = trigger({ type: 'n8n-nodes-base.scheduleTrigger', version: 1.2, config: { name: 'Every day 6:30am New York', parameters: { rule: { interval: [{ field: 'cronExpression', expression: '30 6 * * *' }] } } } });
const byHand = trigger({ type: 'n8n-nodes-base.manualTrigger', version: 1, config: { name: 'Count now (by hand)' } });
const table = (name, id, cached) => node({ type: 'n8n-nodes-base.dataTable', version: 1.1, config: { name, executeOnce: true, alwaysOutputData: true, parameters: { resource: 'row', operation: 'get', dataTableId: { __rl: true, mode: 'id', value: id, cachedResultName: cached }, returnAll: true } } });
const apps = table('Applications', 'hFhMgfm236UyA8ii', 'career_applications');
const products = table('Products', 'PWzwFndCR9D22o7i', 'commerce_products');
const orders = table('Orders', '76DiPUYe7x36VCkF', 'shop_orders');
const inquiries = table('Inquiries', '97B1uIGJHik2lh7u', 'flow_inquiries');
const count = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Count rows (numbers only)', executeOnce: true, parameters: { mode: 'runOnceForAllItems', jsCode: COUNT_CODE } } });
const post = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name: 'Send counts to Atlas', onError: 'continueRegularOutput', parameters: { method: 'POST', url: 'https://ai-ops-atlas.pages.dev/api/hooks/data/business-counts', authentication: 'genericCredentialType', genericAuthType: 'httpBearerAuth', sendHeaders: true, headerParameters: { parameters: [{ name: 'Idempotency-Key', value: expr('{{ $json.run }}') }] }, sendBody: true, specifyBody: 'json', jsonBody: expr('{{ JSON.stringify($json.body) }}'), options: { response: { response: { fullResponse: true, neverError: true } }, timeout: 30000 } } } });

// Fails the run unless Atlas answered 200 or 201 with saved/skipped counts. Without this, a missing credential or
// a refused body looked like a successful run.
const CHECK_CODE = `
const r = $input.first().json || {};
const code = Number(r.statusCode) || 0;
const b = r.body && typeof r.body === 'object' ? r.body : {};
if (r.error || (code !== 200 && code !== 201) || typeof b.saved !== 'number') {
  const why = r.error ? String(r.error).slice(0, 160) : code ? 'HTTP ' + code + (b.message ? ' ' + String(b.message).slice(0, 160) : '') : 'no answer';
  throw new Error('Atlas did not save the business counts: ' + why);
}
return [{ json: { saved: b.saved, skipped: b.skipped || 0, countedAt: b.countedAt || null } }];
`;
const check = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Check Atlas answer', parameters: { mode: 'runOnceForAllItems', jsCode: CHECK_CODE } } });

export default workflow('business-counts', 'Atlas · Business data counts')
  .add(daily).to(apps).to(products).to(orders).to(inquiries).to(count).to(post).to(check)
  .add(byHand).to(apps);
