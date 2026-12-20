import { workflow, node, trigger, sticky } from '@n8n/workflow-sdk';

// Leila · Shop sales tool (read-only). ATLAS-INTEL-001, Khaneil's card 2026-12-19 ("New read-only shop
// sales tool"). The Atlas site calls it with the bridge key (N8N_BRIDGE_TOKEN = credential "Atlas bridge
// (webhook)") while Leila's niche scout and market analyst work. It runs ONLY read_sales of
// "Commerce · Product Lab hand-off" (ABtXhTwIRF9FkNGv) and answers counts: no product names, buyers,
// emails or ids. The request body is ignored, so a caller can't reach propose or any write.
const receive = trigger({
  type: 'n8n-nodes-base.webhook',
  version: 2.1,
  config: {
    name: 'Atlas asks for shop sales',
    parameters: { httpMethod: 'POST', path: 'atlas-leila-shop-sales', authentication: 'headerAuth', responseMode: 'responseNode', options: {} },
    credentials: { httpHeaderAuth: { id: '2X4oo746zNFBmqDW', name: 'Atlas bridge (webhook)' } },
  },
});

const readSales = node({
  type: 'n8n-nodes-base.executeWorkflow',
  version: 1.4,
  config: {
    name: 'Read sales (Product Lab hand-off)',
    parameters: {
      source: 'database',
      workflowId: { __rl: true, mode: 'id', value: 'ABtXhTwIRF9FkNGv', cachedResultName: 'Commerce · Product Lab hand-off' },
      workflowInputs: {
        mappingMode: 'defineBelow',
        value: { action: 'read_sales', month: '', title: '', product_type: '', audience: '', price_usd: 0, why: '', notes: '' },
        matchingColumns: [],
        schema: [
          { id: 'action', displayName: 'action', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: true },
          { id: 'month', displayName: 'month', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: true },
          { id: 'title', displayName: 'title', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: true },
          { id: 'product_type', displayName: 'product_type', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: true },
          { id: 'audience', displayName: 'audience', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: true },
          { id: 'price_usd', displayName: 'price_usd', required: false, defaultMatch: false, display: true, type: 'number', canBeUsedToMatch: true },
          { id: 'why', displayName: 'why', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: true },
          { id: 'notes', displayName: 'notes', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: true },
        ],
      },
      mode: 'once',
      options: { waitForSubWorkflow: true },
    },
    executeOnce: true,
  },
});

const countsOnly = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'Counts only',
    parameters: {
      mode: 'runOnceForAllItems',
      jsCode: `// Plain code, no AI. Keeps numbers and product types only: no titles, audiences, buyers or ids.
const r = $input.first().json || {};
const s = r.ok === true && r.result ? r.result : null;
if (!s) return [{ json: { ok: false, tool: 'shop_sales', state: 'unavailable' } }];
const live = Array.isArray(s.live_products) ? s.live_products : [];
const types = {};
for (const p of live) {
  const t = /^[a-z][a-z0-9_]{0,31}$/.test(String(p.product_type || '')) ? p.product_type : 'other';
  const x = types[t] || (types[t] = { live: 0, sales_30d: 0, sales_90d: 0, revenue_90d_usd: 0, price_min_usd: null, price_max_usd: null });
  x.live += 1; x.sales_30d += Number(p.sales_30d) || 0; x.sales_90d += Number(p.sales_90d) || 0;
  x.revenue_90d_usd = Math.round((x.revenue_90d_usd + (Number(p.revenue_90d_usd) || 0)) * 100) / 100;
  const price = Number(p.price_usd) || 0;
  x.price_min_usd = x.price_min_usd == null ? price : Math.min(x.price_min_usd, price);
  x.price_max_usd = x.price_max_usd == null ? price : Math.max(x.price_max_usd, price);
}
const t = s.totals || {};
const p = s.pipeline || {};
const num = (v) => Number(v) || 0;
return [{ json: { ok: true, tool: 'shop_sales', checked_at: s.checked_at,
  state: !live.length ? 'no_live_products' : num(t.sales_90d) ? 'has_sales' : 'no_sales_yet',
  totals: { live_products: live.length, sales_30d: num(t.sales_30d), revenue_30d_usd: num(t.revenue_30d_usd), sales_90d: num(t.sales_90d) },
  pipeline: { proposed: num(p.proposed), queued_for_design: num(p.queued_for_design), waiting_for_approval: num(p.waiting_for_approval), live: num(p.live), rejected: num(p.rejected), skipped: num(p.skipped) },
  by_type: types } }];`,
    },
  },
});

const answer = node({
  type: 'n8n-nodes-base.respondToWebhook',
  version: 1.5,
  config: { name: 'Answer Atlas', parameters: { respondWith: 'firstIncomingItem', options: { responseCode: 200 } } },
});

const note = sticky(
  "## Leila · Shop sales tool (read-only)\nCalled only by the Atlas site (bridge key) for Leila's CrewAI research specialists. Runs **read_sales** of Commerce · Product Lab hand-off and answers **counts only**. The request body is ignored: it can't propose, write, email or publish anything.",
  [receive, readSales, countsOnly, answer],
  { color: 4 },
);

export default workflow('leila-shop-sales-tool', 'Leila · Shop sales tool (read-only)')
  .add(receive)
  .to(readSales)
  .to(countsOnly)
  .to(answer)
  .add(note);
