// Claude steps for four Atlas agents (Dec 6, 2026, Khaneil's pick): Connor Walsh (daily security triage, Haiku),
// Nadia Ferreira (weekly price facts for Leila, Haiku), Andre Thompson (monthly Benjaire memo, Sonnet) and
// Elijah Brooks (monthly learning plan, Sonnet). Plain functions, no n8n globals: build-n8n.mjs inlines this
// file into each workflow's Code nodes and the tests run it directly. One capped Claude call per run, skipped
// ($0) when there is nothing to write about; facts come from fixed rules, Claude only words and ranks them.
// Every call goes through the n8n credential "Anthropic (Benjaire)" (benjaire-flow workspace, $5 a month cap).

const PRICES = { 'claude-haiku-5-5': { in: 0.1, out: 0.5 }, 'claude-sonnet-5-5': { in: 2, out: 10 }, 'claude-sonnet-5-6': { in: 2, out: 10 } };
const STEPS = {
  connor: { agent: 'soc-detection-lead', project: 'khaneilcampbell/splunk-bruteforce-detection-lab', model: 'claude-haiku-5-5', effort: 'low', maxTokens: 2000, capUsd: 0.01, maxInputChars: 20000 },
  nadia: { agent: 'market-research', project: 'khaneilcampbell/ai-ops-atlas', model: 'claude-haiku-5-5', effort: 'low', maxTokens: 2000, capUsd: 0.01, maxInputChars: 16000 },
  andre: { agent: 'benjaire-ops-monitor', project: 'khaneilcampbell/benjaire.com', model: 'claude-sonnet-5-6', effort: 'medium', maxTokens: 6000, capUsd: 0.15, maxInputChars: 30000 },
  elijah: { agent: 'development-hub-lead', project: 'khaneilcampbell/khaneilcampbell', model: 'claude-sonnet-5-6', effort: 'medium', maxTokens: 6000, capUsd: 0.15, maxInputChars: 30000 },
};
const TZ = 'America/New_York';
const OWNER_RULES = 'Refer to the owner only as Khaneil. Plain words, short sentences, no jargon, no em dashes. Use only the facts given; never add a fact, number, name or system that is not in them. If the facts are thin, say so instead of filling the gap.';

const str = (v) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim());
const usd = (n) => '$' + (Math.round(Number(n || 0) * 100) / 100).toFixed(2);
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

function clip(text, max) {
  return text.length <= max ? text : text.slice(0, max) + '\n[Cut: ' + (text.length - max) + ' characters left out to stay under the run cap]';
}
function estimateUsd(step, chars) {
  const p = PRICES[step.model];
  return (Math.ceil(chars / 3) + 800) / 1e6 * p.in + step.maxTokens / 1e6 * p.out;
}
/** One Claude request, or { skip } with the reason when the estimate is over the step's cap. */
function claudeRequest(step, system, brief, schema) {
  const text = clip(brief, step.maxInputChars);
  const est = estimateUsd(step, text.length + system.length);
  if (est > step.capUsd) return { skip: 'Estimated ' + '$' + est.toFixed(4) + ' is over the ' + '$' + step.capUsd + ' cap, so Claude was not called.' };
  return {
    estimateUsd: Math.round(est * 1e6) / 1e6,
    body: { model: step.model, max_tokens: step.maxTokens, output_config: { effort: step.effort, format: { type: 'json_schema', schema } }, system, messages: [{ role: 'user', content: text }] },
  };
}
/** Reads the HTTP answer of the Ask Claude node (full response, never throws). */
function readClaude(step, res) {
  if (!res || res.statusCode !== 200 || !res.body) {
    const msg = res && res.body && res.body.error ? ' ' + str(res.body.error.message).slice(0, 200) : '';
    return { ok: false, error: 'Claude answered ' + (res && res.statusCode ? 'HTTP ' + res.statusCode : 'nothing') + msg };
  }
  const b = res.body;
  if (b.stop_reason === 'refusal') return { ok: false, error: 'Claude declined the request' };
  if (b.stop_reason === 'max_tokens') return { ok: false, error: 'Claude ran out of room before finishing (max_tokens)' };
  // Sonnet 5.6 can stop when its answer never matched the JSON schema; the answer is discarded.
  if (b.stop_reason === 'schema_enforcement_failed') return { ok: false, error: 'Claude answer did not match the expected shape (schema_enforcement_failed)' };
  const text = (b.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
  let data;
  try { data = JSON.parse(text); } catch (e) { return { ok: false, error: 'Claude answer was not JSON' }; }
  const u = b.usage || {}, p = PRICES[step.model] || PRICES[b.model] || { in: 0, out: 0 };
  const inputTokens = Number(u.input_tokens) || 0, outputTokens = Number(u.output_tokens) || 0;
  const costUsd = Math.round((inputTokens / 1e6 * p.in + outputTokens / 1e6 * p.out) * 1e6) / 1e6;
  return { ok: true, data, usage: { model: b.model || step.model, inputTokens, outputTokens, costUsd } };
}
/** One row for POST /api/hooks/usage (docs/api-usage.md), so the Usage tab shows what each run cost. */
function usageRecord(step, usage, at) {
  return { at, provider: 'anthropic', model: usage.model, agent: step.agent, project: step.project, requests: 1, input_tokens: usage.inputTokens, output_tokens: usage.outputTokens, cost_usd: usage.costUsd, cost_type: 'estimate' };
}
function claudeNote(result, skip) {
  if (result && result.ok) return 'Written by Claude (' + result.usage.model + ', ' + result.usage.inputTokens + ' in / ' + result.usage.outputTokens + ' out tokens, about $' + result.usage.costUsd.toFixed(4) + ') from the facts in this file.';
  if (skip) return skip;
  return 'Claude did not write this run (' + ((result && result.error) || 'no answer') + '); the facts below come from fixed rules.';
}
function monthBounds(nowMs, back) {
  const d = new Date(nowMs);
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: 'numeric' }).formatToParts(d);
  let y = Number(parts.find((p) => p.type === 'year').value), m = Number(parts.find((p) => p.type === 'month').value) - back;
  while (m < 1) { m += 12; y -= 1; }
  const key = y + '-' + String(m).padStart(2, '0');
  const label = new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return { key, label };
}
const monthOf = (iso) => (iso ? new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit' }).format(new Date(iso)).slice(0, 7) : '');

// ==== Connor Walsh: daily security triage (Haiku) =====================================================
const CONNOR_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['headline', 'summary', 'suggest_incident', 'incident_reason', 'top_actions'],
  properties: {
    headline: { type: 'string' },
    summary: { type: 'string' },
    suggest_incident: { type: 'boolean' },
    incident_reason: { type: 'string' },
    top_actions: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['action', 'repo', 'why'], properties: { action: { type: 'string' }, repo: { type: 'string' }, why: { type: 'string' } } } },
  },
};
const CONNOR_SYSTEM = 'You are Connor Walsh, the Cybersecurity Specialist on Atlas, writing the daily security triage for Khaneil from today\'s GitHub security scan. ' + OWNER_RULES
  + ' Incident-report style: source, count, evidence; no speculation. headline: one line under 90 characters. summary: at most 3 sentences, worst first. suggest_incident: true only for an open critical alert, any exposed secret, or a high alert open more than 30 days; it is a suggestion for Khaneil, nothing is opened automatically. incident_reason: one sentence, or an empty string when false. top_actions: at most 3, most urgent first, each naming its repo exactly as written in the facts. A secret alert marked TEST FILE was found only in a test file: test files hold made-up keys on purpose (to check that Atlas refuses to send secrets), so it is most likely a placeholder, not a leak. For it, do not tell Khaneil to rotate or revoke anything and do not suggest an incident for it; the action is: open the alert, check the value is a made-up placeholder, and close it as "Used in tests". A secret alert anywhere else is still a real exposed secret.';

// A secret found only in a test file is almost always a made-up placeholder (Dec 20: GitHub flagged the fake
// Google key in server/intelligence/gemini.test.ts and the triage said "rotate"). The path comes from the
// alert's first location; the secret value itself is never read (the scan asks GitHub with hide_secret).
const TEST_PATH = /(^|\/)(tests?|__tests__|fixtures?|__mocks__|testdata|spec)\/|[._-](test|spec)\.[a-z0-9]+$|(^|\/)test_[^/]+$/i;
function isTestFileSecret(a) { return !!a && a.source === 'secret-scanning' && TEST_PATH.test(str(a.path)); }
function connorTriage(m) {
  const counts = m.counts || {};
  const open = (m.alerts || []).filter((a) => a.state === 'open' && a.alert_key);
  const red = (m.ci || []).filter((c) => ['failure', 'cancelled', 'timed_out'].includes(c.result));
  const unprot = (m.summary || []).find((r) => r.section === 'Branch protection') || {};
  if (!open.length && !red.length && !Number(counts.unprotected)) return { skip: 'No open alerts, failing CI or unprotected branches today, so Claude was not called ($0).', open, red };
  const L = ['Scan at ' + m.now + ': ' + plural(open.length, 'open alert') + ' (' + (counts.critical || 0) + ' critical, ' + (counts.high || 0) + ' high, ' + (counts.medium || 0) + ' medium, ' + (counts.low || 0) + ' low) across ' + plural(Number(counts.repos) || 0, 'repo') + '; ' + (counts.closedThisRun || 0) + ' closed since the last run.'];
  L.push('', 'Open alerts (worst first):');
  for (const a of open.slice(0, 40)) L.push('- [' + a.severity + '] ' + a.repo + ' | ' + a.source + ' | ' + str(a.package_or_rule) + ': ' + str(a.title).slice(0, 160) + (isTestFileSecret(a) ? ' | TEST FILE ' + str(a.path) + ' (likely a placeholder)' : '') + ' | open ' + (a.age_days === '' ? '?' : a.age_days) + ' days');
  if (open.length > 40) L.push('- and ' + (open.length - 40) + ' more');
  L.push('', 'Default branches whose last CI run failed: ' + (red.length ? red.map((c) => c.repo + ' (' + c.last_run + ', ' + c.result + ')').join('; ') : 'none'));
  L.push('Default branches with no protection or ruleset: ' + (Number(counts.unprotected) ? (unprot.note || counts.unprotected) : 'none'));
  if (Number(counts.feedsNotRead)) L.push('Feeds that could not be read: ' + counts.feedsNotRead);
  return { brief: L.join('\n'), open, red };
}
function connorRequest(m) {
  const t = connorTriage(m);
  if (t.skip) return { skip: t.skip };
  return claudeRequest(STEPS.connor, CONNOR_SYSTEM, t.brief, CONNOR_SCHEMA);
}
function connorArtifact(m, result, skip) {
  const ok = result && result.ok, d = ok ? result.data : null, c = m.counts || {};
  const head = ok ? str(d.headline) : skip ? 'Nothing to triage today' : c.open + ' open alerts; Claude triage unavailable';
  const L = ['# Security triage · ' + str(m.now).slice(0, 10), '', 'Connor Walsh, Cybersecurity Specialist. ' + claudeNote(result, skip), '', '**' + head + '**', ''];
  if (ok) {
    L.push(str(d.summary), '');
    L.push('**Suggest an incident:** ' + (d.suggest_incident ? 'Yes. ' + str(d.incident_reason) : 'No') + ' (a suggestion for Khaneil; nothing was opened).', '');
    if ((d.top_actions || []).length) { L.push('## Top actions', ''); d.top_actions.slice(0, 3).forEach((x, i) => L.push((i + 1) + '. ' + (str(x.repo) ? '**' + str(x.repo) + '**: ' : '') + str(x.action) + ' ' + str(x.why))); L.push(''); }
  }
  L.push('## Facts from the scan', '', '- Open alerts: ' + (c.open || 0) + ' (' + (c.critical || 0) + ' critical, ' + (c.high || 0) + ' high, ' + (c.medium || 0) + ' medium, ' + (c.low || 0) + ' low)', '- Closed since the last run: ' + (c.closedThisRun || 0), '- Unprotected default branches: ' + (c.unprotected || 0), '- Default branches with failing CI: ' + (c.ciRed || 0));
  const testSecrets = (m.alerts || []).filter((a) => a.state === 'open' && isTestFileSecret(a));
  if (testSecrets.length) L.push('- Secret alerts in test files (most likely made-up placeholders; check the value, then close as "Used in tests"): ' + testSecrets.map((a) => str(a.path)).join(', '));
  L.push('', 'Full data: the Atlas Security Data sheet.');
  const summary = (head + (ok ? ' Suggest incident: ' + (d.suggest_incident ? 'yes' : 'no') + '.' : '')).slice(0, 2000);
  return { id: 'security-triage.md', outputKey: STEPS.connor.agent + ':security-triage', title: 'Security triage (daily)', mime: 'text/markdown', summary, text: L.join('\n') + '\n', suggestIncident: ok ? !!d.suggest_incident : false };
}

// ==== Nadia Ferreira: weekly price facts for Leila (Haiku) ===========================================
const NADIA_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['headline', 'facts'],
  properties: {
    headline: { type: 'string' },
    facts: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['fact', 'use_for_leila'], properties: { fact: { type: 'string' }, use_for_leila: { type: 'string' } } } },
  },
};
const NADIA_SYSTEM = 'You are Nadia Ferreira, Market & Growth Analyst on Atlas. From this week\'s tech accessories price watch, pull the facts that Leila Haddad, Product Innovation Lead for Benjaire, could use when she prices or positions a new product. ' + OWNER_RULES
  + ' Facts only, never advice to buy, sell or hold, and never a recommendation on what Leila should launch. headline: one line under 90 characters. facts: at most 5, each one sentence that quotes the numbers, brand and category exactly as in the brief. use_for_leila: one short sentence naming the kind of decision the fact informs (for example a price band or a category that is crowded).';

function nadiaRequest(brief, productCount) {
  if (!productCount) return { skip: 'No store prices were read this week, so Claude was not called ($0).' };
  return claudeRequest(STEPS.nadia, NADIA_SYSTEM, brief, NADIA_SCHEMA);
}
function nadiaArtifact(result, skip, dayLabel) {
  const ok = result && result.ok, d = ok ? result.data : null;
  const L = ['# Price facts for Leila · ' + dayLabel, '', 'Nadia Ferreira, Market & Growth Analyst, for Leila Haddad (Product Innovation Lead). ' + claudeNote(result, skip) + ' Facts only, no advice.', ''];
  if (ok) {
    L.push('**' + str(d.headline) + '**', '');
    (d.facts || []).slice(0, 5).forEach((f, i) => L.push((i + 1) + '. ' + str(f.fact) + ' *For: ' + str(f.use_for_leila) + '*'));
  } else L.push('No facts this week. The full price watch brief is in the Output Library.');
  const summary = ok ? str(d.headline) + ' (' + plural((d.facts || []).slice(0, 5).length, 'fact') + ')' : 'No facts for Leila this week.';
  return { id: 'price-facts-for-leila.md', outputKey: STEPS.nadia.agent + ':price-facts-for-leila', title: 'Price facts for Leila (weekly)', mime: 'text/markdown', summary: summary.slice(0, 2000), text: L.join('\n') + '\n' };
}

// ==== Andre Thompson: monthly Benjaire performance memo (Sonnet) =====================================
const ANDRE_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['headline', 'memo', 'what_changed', 'watch_next_month', 'data_gaps'],
  properties: {
    headline: { type: 'string' },
    memo: { type: 'array', items: { type: 'string' } },
    what_changed: { type: 'array', items: { type: 'string' } },
    watch_next_month: { type: 'array', items: { type: 'string' } },
    data_gaps: { type: 'array', items: { type: 'string' } },
  },
};
const ANDRE_SYSTEM = 'You are Andre Thompson, Business Performance Analyst for Benjaire, Khaneil\'s business: a shop of Canva digital templates paid through Stripe, and a services inquiry form sorted by Benjaire Flow. Write the monthly performance memo for Khaneil from the facts JSON. ' + OWNER_RULES
  + ' headline: one line under 100 characters. memo: 2 to 4 short paragraphs, sales first, then inquiries, then the product pipeline. what_changed: at most 4 bullets comparing the month with the month before, with both numbers. watch_next_month: at most 3 things to watch, each tied to a fact; these are observations, not orders. data_gaps: what the facts cannot tell (for example no refund data), at most 3.';

/** A test submission: "(test)" in the name or company, or an email at a reserved example domain (RFC 2606). */
function isTestInquiry(q) {
  return /\(test\)/i.test(str(q.name) + ' ' + str(q.company)) || /@([a-z0-9-]+\.)*example(\.[a-z]+)?$/i.test(str(q.email).trim());
}
function andreFacts(input) {
  const now = input.nowMs;
  const cur = monthBounds(now, 1), prev = monthBounds(now, 2);
  const products = (input.products || []).filter((p) => p && p.product_key);
  const titleOf = {};
  products.forEach((p) => { titleOf[p.product_key] = str(p.title || p.name) || p.product_key; });
  const orders = (input.orders || []).filter((o) => o && o.product_key && o.paid_at);
  // Test submissions (a "(test)" name or a reserved example.* email domain) are left out and counted, so the
  // memo never reports a test as a real inquiry (Dec 10 work report audit, Dec 11).
  const allInquiries = (input.inquiries || []).filter((q) => q && q.received_at);
  const inquiries = allInquiries.filter((q) => !isTestInquiry(q));
  const salesOf = (key) => {
    const os = orders.filter((o) => monthOf(o.paid_at) === key);
    const by = {};
    os.forEach((o) => { const b = by[o.product_key] || (by[o.product_key] = { product: titleOf[o.product_key] || o.product_key, orders: 0, revenue_usd: 0, delivered: 0, downloads: 0 }); b.orders += 1; b.revenue_usd += Number(o.amount_cents || 0) / 100; if (o.delivered) b.delivered += 1; b.downloads += Number(o.downloads || 0); });
    Object.values(by).forEach((b) => { b.revenue_usd = Math.round(b.revenue_usd * 100) / 100; });
    return { orders: os.length, revenue_usd: Math.round(os.reduce((a, o) => a + Number(o.amount_cents || 0), 0)) / 100, delivered: os.filter((o) => o.delivered).length, by_product: Object.values(by).sort((a, b) => b.revenue_usd - a.revenue_usd) };
  };
  const tally = (xs, f) => { const t = {}; xs.forEach((x) => { const k = str(f(x)) || 'not set'; t[k] = (t[k] || 0) + 1; }); return t; };
  const inqOf = (key) => {
    const qs = inquiries.filter((q) => monthOf(q.received_at) === key);
    const real = qs.filter((q) => !q.is_spam);
    const tests = allInquiries.filter((q) => monthOf(q.received_at) === key && isTestInquiry(q)).length;
    return { received: qs.length, spam: qs.length - real.length, tests_left_out: tests, by_topic: tally(real, (q) => q.topic), by_urgency: tally(real, (q) => q.urgency), by_status: tally(real, (q) => q.status) };
  };
  const status = tally(products, (p) => p.status);
  const live = products.filter((p) => p.status === 'live').map((p) => ({ product: titleOf[p.product_key], type: str(p.product_type), price_usd: Number(p.price_cents || 0) / 100, published: str(p.published_at).slice(0, 10) }));
  return {
    month: cur.label, previous_month: prev.label,
    sales: { [cur.key]: salesOf(cur.key), [prev.key]: salesOf(prev.key) },
    inquiries: { [cur.key]: inqOf(cur.key), [prev.key]: inqOf(prev.key) },
    products: { by_status: status, live },
    sources: 'n8n data tables shop_orders (Stripe-verified paid orders, no buyer details), flow_inquiries (topic, urgency, status and spam flag only; no names, emails or messages) and commerce_products.',
    keys: { cur: cur.key, prev: prev.key },
  };
}
function andreRequest(facts) {
  const k = facts.keys, s = facts.sales, q = facts.inquiries;
  if (!s[k.cur].orders && !s[k.prev].orders && !q[k.cur].received && !q[k.prev].received) return { skip: 'No orders and no inquiries in ' + facts.month + ' or ' + facts.previous_month + ', so Claude was not called ($0).' };
  const { keys, ...shown } = facts;
  return claudeRequest(STEPS.andre, ANDRE_SYSTEM, JSON.stringify(shown, null, 1), ANDRE_SCHEMA);
}
function andreArtifact(facts, result, skip) {
  const ok = result && result.ok, d = ok ? result.data : null, k = facts.keys;
  const sc = facts.sales[k.cur], sp = facts.sales[k.prev], qc = facts.inquiries[k.cur], qp = facts.inquiries[k.prev];
  const head = ok ? str(d.headline) : facts.month + ': ' + plural(sc.orders, 'order') + ' (' + usd(sc.revenue_usd) + '), ' + plural(qc.received - qc.spam, 'real inquiry').replace('inquirys', 'inquiries');
  const L = ['# Benjaire monthly performance memo · ' + facts.month, '', 'Andre Thompson, Business Performance Analyst. ' + claudeNote(result, skip), '', '**' + head + '**', ''];
  if (ok) {
    (d.memo || []).slice(0, 4).forEach((p) => L.push(str(p), ''));
    const list = (title, xs, n) => { if ((xs || []).length) { L.push('## ' + title, ''); xs.slice(0, n).forEach((x) => L.push('- ' + str(x))); L.push(''); } };
    list('What changed', d.what_changed, 4);
    list('Watch next month', d.watch_next_month, 3);
    list('What the data cannot tell', d.data_gaps, 3);
  }
  L.push('## The numbers', '', '| | ' + facts.month + ' | ' + facts.previous_month + ' |', '|---|---:|---:|');
  L.push('| Paid orders | ' + sc.orders + ' | ' + sp.orders + ' |', '| Revenue | ' + usd(sc.revenue_usd) + ' | ' + usd(sp.revenue_usd) + ' |', '| Delivered | ' + sc.delivered + ' | ' + sp.delivered + ' |');
  L.push('| Inquiries received | ' + qc.received + ' | ' + qp.received + ' |', '| Of which spam | ' + qc.spam + ' | ' + qp.spam + ' |', '| Test submissions left out | ' + (qc.tests_left_out || 0) + ' | ' + (qp.tests_left_out || 0) + ' |', '');
  if (sc.by_product.length) { L.push('**Sales by product, ' + facts.month + ':** ' + sc.by_product.map((b) => b.product + ' ' + b.orders + ' (' + usd(b.revenue_usd) + ')').join('; ') + '.', ''); }
  L.push('**Products by status:** ' + (Object.entries(facts.products.by_status).map(([s, n]) => s + ' ' + n).join(', ') || 'none') + '.', '', 'Sources: ' + facts.sources);
  return { id: 'benjaire-monthly-memo.md', outputKey: STEPS.andre.agent + ':monthly-memo', title: 'Benjaire monthly performance memo', mime: 'text/markdown', summary: head.slice(0, 2000), text: L.join('\n') + '\n' };
}

// ==== Elijah Brooks: monthly learning plan from Grace's top-role requirements (Sonnet) ===============
const ELIJAH_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['headline', 'focus', 'weeks', 'certifications', 'project_ideas'],
  properties: {
    headline: { type: 'string' },
    focus: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['gap', 'roles', 'why'], properties: { gap: { type: 'string' }, roles: { type: 'integer' }, why: { type: 'string' } } } },
    weeks: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['week', 'goal', 'tasks', 'proof'], properties: { week: { type: 'integer' }, goal: { type: 'string' }, tasks: { type: 'array', items: { type: 'string' } }, proof: { type: 'string' } } } },
    certifications: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'covers'], properties: { name: { type: 'string' }, covers: { type: 'string' } } } },
    project_ideas: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['idea', 'closes'], properties: { idea: { type: 'string' }, closes: { type: 'string' } } } },
  },
};
const ELIJAH_SYSTEM = 'You are Elijah Brooks, Professional Development Specialist on Atlas. Grace Mwangi, the Personal & Career Strategist, drafted applications for the roles below and listed what Khaneil\'s verified facts do not yet cover. Write this month\'s learning plan to close the gaps that matter most. ' + OWNER_RULES
  + ' Rank gaps by how many distinct roles ask for them; skip a gap that only time can close (such as years of experience) and say so in one focus item. headline: one line under 100 characters. focus: at most 4 gaps, roles = the count given in the facts. weeks: exactly 4, each with a goal, 2 to 4 concrete tasks Khaneil can do at home or in a free tier, and a proof: something Khaneil can show afterwards (a note, a lab, a repo). certifications: at most 2, only well-known ones that cover a listed gap; say which gap. project_ideas: at most 2 small projects, each naming the gap it closes. Never claim Khaneil already has a skill.';

function normGap(s) {
  return str(s).replace(/\s*\([^)]*\)\s*$/, '').replace(/^(demonstrated|significant|substantial|familiarity with|experience with|experience supporting|supporting and administering|hands-on)\s+/i, '').replace(/\s+/g, ' ').trim();
}
function elijahFacts(apps, nowMs) {
  const live = (apps || []).filter((a) => a && a.missing_requirements && !/^(failed|duplicate|withdrawn|rejected)$/i.test(str(a.status)));
  const byRole = new Map();
  for (const a of live) {
    const key = str(a.job_url) || (str(a.company) + '|' + str(a.role)).toLowerCase();
    const prev = byRole.get(key);
    if (!prev || String(a.received_at) > String(prev.received_at)) byRole.set(key, a);
  }
  const roles = [...byRole.values()];
  const gaps = new Map();
  roles.forEach((a) => {
    const seen = new Set();
    String(a.missing_requirements).split(/\n+/).map(normGap).filter(Boolean).forEach((g) => {
      const k = g.toLowerCase().slice(0, 60);
      if (seen.has(k)) return; seen.add(k);
      const e = gaps.get(k) || { gap: g, roles: 0, from: [] };
      e.roles += 1; e.from.push(str(a.role) + (a.company ? ' at ' + str(a.company) : ''));
      gaps.set(k, e);
    });
  });
  const ranked = [...gaps.values()].sort((a, b) => b.roles - a.roles || a.gap.localeCompare(b.gap));
  return { month: monthBounds(nowMs, 0).label, roles: roles.map((a) => ({ role: str(a.role), company: str(a.company), status: str(a.status), drafted: str(a.drafted_at || a.received_at).slice(0, 10) })), duplicatesSkipped: live.length - roles.length, gaps: ranked.slice(0, 25) };
}
function elijahRequest(facts) {
  if (!facts.gaps.length) return { skip: 'Grace has no drafted roles with missing requirements yet, so Claude was not called ($0).' };
  const brief = 'Roles Grace drafted (one per job posting): ' + facts.roles.map((r) => r.role + (r.company ? ' at ' + r.company : '') + ' (' + r.status + ', ' + r.drafted + ')').join('; ') + '.\n\nGaps, with how many of those roles ask for each:\n'
    + facts.gaps.map((g) => '- ' + g.gap + ' (' + plural(g.roles, 'role') + ')').join('\n');
  return claudeRequest(STEPS.elijah, ELIJAH_SYSTEM, brief, ELIJAH_SCHEMA);
}
function elijahArtifact(facts, result, skip) {
  const ok = result && result.ok, d = ok ? result.data : null;
  const head = ok ? str(d.headline) : facts.gaps.length ? 'Top gaps this month: ' + facts.gaps.slice(0, 3).map((g) => g.gap).join('; ') : 'No role requirements to plan from yet';
  const L = ['# Learning plan · ' + facts.month, '', 'Elijah Brooks, Professional Development Specialist, from the requirements Grace Mwangi found in ' + plural(facts.roles.length, 'drafted role') + '. ' + claudeNote(result, skip), '', '**' + head + '**', ''];
  if (ok) {
    if ((d.focus || []).length) { L.push('## Focus', ''); d.focus.slice(0, 4).forEach((f) => L.push('- **' + str(f.gap) + '** (' + plural(Number(f.roles) || 0, 'role') + '): ' + str(f.why))); L.push(''); }
    (d.weeks || []).slice(0, 4).forEach((w) => { L.push('## Week ' + w.week + ': ' + str(w.goal), ''); (w.tasks || []).slice(0, 4).forEach((t) => L.push('- ' + str(t))); L.push('', '*Proof:* ' + str(w.proof), ''); });
    if ((d.certifications || []).length) { L.push('## Certifications to consider', ''); d.certifications.slice(0, 2).forEach((c) => L.push('- ' + str(c.name) + ': covers ' + str(c.covers))); L.push(''); }
    if ((d.project_ideas || []).length) { L.push('## Small projects', ''); d.project_ideas.slice(0, 2).forEach((p) => L.push('- ' + str(p.idea) + ' (closes: ' + str(p.closes) + ')')); L.push(''); }
  }
  L.push('## Gaps Grace found', '');
  facts.gaps.slice(0, 12).forEach((g) => L.push('- ' + g.gap + ' (' + plural(g.roles, 'role') + ')'));
  if (facts.duplicatesSkipped) L.push('', plural(facts.duplicatesSkipped, 'duplicate draft') + ' of the same posting counted once.');
  L.push('', 'Source: n8n data table career_applications (role, company, status and missing requirements only).');
  return { id: 'learning-plan.md', outputKey: STEPS.elijah.agent + ':learning-plan', title: 'Learning plan (monthly)', mime: 'text/markdown', summary: head.slice(0, 2000), text: L.join('\n') + '\n' };
}

module.exports = { PRICES, STEPS, clip, isTestFileSecret, estimateUsd, claudeRequest, readClaude, usageRecord, claudeNote, monthBounds, monthOf, connorTriage, connorRequest, connorArtifact, nadiaRequest, nadiaArtifact, isTestInquiry, andreFacts, andreRequest, andreArtifact, normGap, elijahFacts, elijahRequest, elijahArtifact };
