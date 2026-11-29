// Benjaire Product Discovery: the plain-code engine behind the Command Center's second mission.
// One agent role (Benjaire Product Discovery Agent, staffed by the Benjaire Product Lab identity)
// reads the public benjaire.com site, read only, and writes an evidence-based product opportunity
// brief that waits for Khaneil's review. No model is called and nothing is bought, sent or
// published: every rule below is fixed code, tested in engine.test.mjs.
//
// Stages: start -> inventory -> positioning -> research -> score -> brief -> review.
// Website findings are facts about what the site says. Anything about buyers or demand is a
// hypothesis unless an approved research source backs it (none is configured yet).

'use strict';

const DEFAULT_SITE = 'https://benjaire.com';
const ALLOWED_HOSTS = new Set(['benjaire.com', 'www.benjaire.com']);
const USER_AGENT = 'AtlasProductDiscovery/1.0 (+https://benjaire.com; read-only)';
const LIMITS = { maxPages: 20, delayMs: 1000, timeoutMs: 15000, maxHtmlChars: 400000, excerptChars: 280, maxExcerpts: 8, maxConstraints: 5, constraintChars: 200 };
/** Paths that can hold private or per-person data, or are not product pages. Never read. */
const PRIVATE_PATH = /^\/(account|admin|api|cart|checkout|login|logout|sign-?in|sign-?up|register|orders?|my-[\w-]*|wp-admin|cdn-cgi)(\/|$)|-thanks\/?$|\/thanks\/?$/i;
const SKIP_EXT = /\.(pdf|zip|png|jpe?g|gif|webp|avif|svg|ico|css|js|json|xml|txt|mp4|mp3|woff2?)$/i;
const SCHEMA = 'atlas/product-discovery-run-v1';
const MISSION = 'benjaire-product-discovery';
const OWNER = 'benjaire-product-lab';
const STEPS = ['start', 'inventory', 'positioning', 'research', 'score', 'brief', 'review'];

// ---------------------------------------------------------------- 1. Start discovery

/**
 * A small absolute-address reader. n8n's Code sandbox has no WHATWG URL, so the engine never uses it.
 * Throws on anything that is not scheme://host[:port]/path. A path starting with "/" is read against base.
 */
function parseUrl(raw, base) {
  let s = String(raw == null ? '' : raw).trim();
  if (base && s.startsWith('/') && !s.startsWith('//')) s = String(base).replace(/\/+$/, '') + s;
  const m = s.match(/^([a-z][a-z0-9+.-]*):\/\/(?:([^@\/?#]*)@)?([^:\/?#]*)(?::([^\/?#]*))?([^?#]*)/i);
  if (!m || !/^[a-z0-9.-]+$/i.test(m[3]) || /\s/.test(s)) throw new Error('Not a web address');
  const protocol = m[1].toLowerCase() + ':';
  const hostname = m[3].toLowerCase();
  const port = m[4] || '';
  return { protocol, hostname, port, credentials: m[2] !== undefined, pathname: m[5] || '/', origin: protocol + '//' + hostname + (port ? ':' + port : '') };
}

/** The site to study: https on benjaire.com only, no credentials or ports. Returns its origin. */
function validateSiteUrl(input) {
  const raw = input == null || String(input).trim() === '' ? DEFAULT_SITE : String(input).trim();
  let u;
  try {
    u = parseUrl(raw);
  } catch (e) {
    return { ok: false, error: 'Not a web address: ' + raw.slice(0, 80) };
  }
  if (u.protocol !== 'https:') return { ok: false, error: 'Only https addresses are read.' };
  if (u.credentials) return { ok: false, error: 'Addresses with a user name or password are refused.' };
  if (u.port) return { ok: false, error: 'Addresses with a port are refused.' };
  const host = u.hostname.toLowerCase();
  if (!ALLOWED_HOSTS.has(host)) return { ok: false, error: 'Only benjaire.com is in scope, not ' + host + '.' };
  return { ok: true, url: 'https://' + host };
}

/** Optional product constraints from Khaneil: short plain sentences, at most five. */
function normalizeConstraints(input) {
  const list = Array.isArray(input) ? input : input == null ? [] : String(input).split(/\n|;/);
  return list.map((s) => String(s).replace(/\s+/g, ' ').trim().slice(0, LIMITS.constraintChars)).filter(Boolean).slice(0, LIMITS.maxConstraints);
}

/** The run record's opening state. */
function startRun(opts) {
  const site = validateSiteUrl(opts && opts.site);
  const run = {
    schema: SCHEMA,
    mission: MISSION,
    runId: String((opts && opts.runId) || ''),
    startedAt: new Date((opts && opts.nowMs) || Date.now()).toISOString(),
    finishedAt: null,
    mode: (opts && opts.mode) === 'scheduled' ? 'scheduled' : 'manual',
    status: 'running',
    scope: { site: site.ok ? site.url : null, constraints: normalizeConstraints(opts && opts.constraints), maxPages: LIMITS.maxPages, domain: [...ALLOWED_HOSTS] },
    steps: Object.fromEntries(STEPS.map((s) => [s, { state: 'pending', detail: 'Not started' }])),
    history: [],
  };
  if (!site.ok) return fail(run, 'start', site.error, run.startedAt);
  return stepDone(run, 'start', 'Scope set: ' + site.url + (run.scope.constraints.length ? ', ' + run.scope.constraints.length + ' constraints' : ''), run.startedAt);
}

// ---------------------------------------------------------------- Run-state transitions

const RUN_NEXT = { running: new Set(['running', 'awaiting_review', 'failed']), awaiting_review: new Set(), failed: new Set() };

function moveTo(run, status, at, event) {
  if (!RUN_NEXT[run.status] || !RUN_NEXT[run.status].has(status)) throw new Error('A ' + run.status + ' run cannot become ' + status + '.');
  return { ...run, status, history: [...run.history, { at, ...event }] };
}

/** Marks one step done. Steps finish in order; a step out of order is a bug, not a state. */
function stepDone(run, step, detail, at, state) {
  const i = STEPS.indexOf(step);
  if (i < 0) throw new Error('Unknown step ' + step);
  const earlier = STEPS.slice(0, i).find((s) => run.steps[s].state === 'pending' || run.steps[s].state === 'failed');
  if (earlier) throw new Error('Step ' + step + ' cannot finish before ' + earlier + '.');
  const next = { ...run, steps: { ...run.steps, [step]: { state: state || 'done', detail } } };
  return moveTo(next, 'running', at, { event: 'step_' + (state || 'done'), step, detail });
}

function fail(run, step, error, at) {
  const next = { ...run, finishedAt: at, steps: { ...run.steps, [step]: { state: 'failed', detail: error } } };
  return moveTo(next, 'failed', at, { event: 'failed', step, detail: error });
}

/** The brief is saved as a draft: the run stops here and waits for Khaneil. It decides nothing. */
function awaitReview(run, at) {
  const next = { ...run, finishedAt: at, steps: { ...run.steps, review: { state: 'waiting', detail: 'Waiting for Khaneil to approve or reject the brief' } } };
  return moveTo(next, 'awaiting_review', at, { event: 'review_requested', step: 'review', detail: 'Draft brief saved' });
}

// ---------------------------------------------------------------- 2. Inventory public pages

/** robots.txt groups for "*" and this agent. A 5xx means "don't crawl"; a 404 means no rules. */
function parseRobots(res) {
  if (!res || !res.statusCode || res.statusCode >= 500) return { reachable: false, disallowAll: true, rules: [], note: 'robots.txt did not answer, so no pages are read' };
  if (res.statusCode >= 400) return { reachable: true, disallowAll: false, rules: [], note: 'No robots.txt (HTTP ' + res.statusCode + '): no rules' };
  const rules = [];
  let applies = false;
  let inGroup = false;
  for (const line of String(res.body || '').split(/\r?\n/)) {
    const m = line.replace(/#.*/, '').trim().match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === 'user-agent') {
      if (!inGroup) applies = false;
      inGroup = true;
      if (value === '*' || /atlasproductdiscovery/i.test(value)) applies = true;
      continue;
    }
    inGroup = false;
    if (applies && (key === 'allow' || key === 'disallow') && value) rules.push({ allow: key === 'allow', path: value });
  }
  return { reachable: true, disallowAll: false, rules, note: rules.length + ' robots rules apply' };
}

function robotsMatch(pattern, path) {
  const anchored = pattern.endsWith('$');
  const body = (anchored ? pattern.slice(0, -1) : pattern).split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp('^' + body + (anchored ? '$' : '')).test(path);
}

/** Longest matching rule wins; Allow wins a tie. */
function robotsAllows(robots, path) {
  if (robots.disallowAll) return false;
  let best = null;
  for (const r of robots.rules) {
    if (!robotsMatch(r.path, path)) continue;
    if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r;
  }
  return !best || best.allow;
}

// &amp; goes last, so "&amp;lt;" stays the text "&lt;" instead of becoming "<".
const decode = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;|&rsquo;|&#8217;/g, "'").replace(/&nbsp;/g, ' ').replace(/&middot;/g, '·').replace(/&amp;/g, '&');

function parseSitemap(res) {
  if (!res || res.statusCode !== 200) return { ok: false, urls: [], note: 'No sitemap (' + (res && res.statusCode ? 'HTTP ' + res.statusCode : 'no answer') + '): the home page only' };
  const urls = [...String(res.body || '').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => decode(m[1]));
  return { ok: urls.length > 0, urls, note: urls.length + ' addresses in the sitemap' };
}

/** Which pages to read: in scope, public, allowed by robots, deduplicated and capped. */
function planPages(site, robots, sitemap) {
  const origin = validateSiteUrl(site);
  if (!origin.ok) return { pages: [], skipped: [], error: origin.error };
  const seen = new Set();
  const pages = [];
  const skipped = [];
  const list = sitemap.ok ? sitemap.urls : [origin.url + '/'];
  for (const raw of list) {
    let u;
    try {
      u = parseUrl(raw, origin.url);
    } catch (e) {
      skipped.push({ url: String(raw).slice(0, 200), reason: 'Not a web address' });
      continue;
    }
    const why = u.protocol !== 'https:' ? 'Not https' : !ALLOWED_HOSTS.has(u.hostname.toLowerCase()) ? 'Outside benjaire.com' : PRIVATE_PATH.test(u.pathname) ? 'Private or transactional page' : SKIP_EXT.test(u.pathname) ? 'Not a page' : !robotsAllows(robots, u.pathname) ? 'Blocked by robots.txt' : null;
    const path = u.pathname.replace(/\/+$/, '') || '/';
    if (why) {
      skipped.push({ url: u.origin + path, reason: why });
      continue;
    }
    if (seen.has(path)) continue;
    seen.add(path);
    pages.push({ url: origin.url + (path === '/' ? '/' : path), path });
  }
  pages.sort((a, b) => (a.path === '/' ? -1 : b.path === '/' ? 1 : a.path.split('/').length - b.path.split('/').length || a.path.localeCompare(b.path)));
  for (const p of pages.slice(LIMITS.maxPages)) skipped.push({ url: p.url, reason: 'Over the ' + LIMITS.maxPages + ' page limit' });
  return { pages: pages.slice(0, LIMITS.maxPages), skipped };
}

/** Emails and phone numbers never leave the page: the brief has no personal data. */
const redact = (s) => String(s).replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email removed]').replace(/(\+?\d[\d\s().-]{7,}\d)/g, (m) => (m.replace(/\D/g, '').length >= 9 ? '[phone removed]' : m));
// Plain text only: decoded entities can't bring markup back, because every < and > left after decoding goes.
const clean = (s) => redact(decode(String(s).replace(/<[^>]+>/g, ' ')).replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim());

/** Title, headings, links, products and short excerpts from one page's HTML. */
function extractPage(url, res, retrievedAt) {
  if (!res || res.statusCode !== 200 || typeof res.body !== 'string') return { url, ok: false, retrievedAt, error: res && res.statusCode ? 'HTTP ' + res.statusCode : 'No answer' };
  const html = res.body.slice(0, LIMITS.maxHtmlChars);
  const products = [];
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script[^>]*>/gi)) {
    try {
      const j = JSON.parse(m[1]);
      for (const item of [].concat(j['@graph'] || j)) {
        if (item && item['@type'] === 'Product' && item.name) products.push({ name: clean(item.name), description: clean(item.description || ''), category: clean(item.category || ''), offers: [].concat(item.offers || []).map((o) => ({ name: clean(o.name || ''), price: o.price != null ? String(o.price) : null, currency: o.priceCurrency || null })) });
      }
    } catch (e) {
      /* a broken JSON-LD block is skipped */
    }
  }
  const body = html.replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1[^>]*>/gi, ' ');
  const title = clean((body.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '');
  const description = clean((html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i) || [])[1] || '');
  // Headings, paragraphs and plain list items in page order (a list item that wraps a heading or
  // paragraph is read through those instead).
  const blocks = [...body.matchAll(/<(h[1-3]|p|dd)\b[^>]*>([\s\S]*?)<\/\1>/gi), ...body.matchAll(/<(li)\b[^>]*>((?:(?!<(?:p|h[1-6]|div|ul|ol|li)\b)[\s\S])*?)<\/li>/gi)]
    .sort((a, b) => a.index - b.index)
    .map((m) => ({ tag: m[1].toLowerCase(), text: clean(m[2]) }))
    .filter((b) => b.text.length > 1);
  const headings = blocks.filter((b) => b.tag[0] === 'h').map((b) => ({ level: Number(b.tag[1]), text: b.text }));
  // A feature is an h3 followed by its paragraph, the way product pages list them.
  const features = [];
  blocks.forEach((b, i) => {
    if (b.tag !== 'h3' || /\?$/.test(b.text)) return;
    const next = blocks.slice(i + 1).find((x) => x.tag === 'p' || x.tag[0] === 'h');
    if (next && next.tag === 'p') features.push({ name: b.text, text: next.text.slice(0, LIMITS.excerptChars) });
  });
  const ctas = [...new Set([...body.matchAll(/<a[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => clean(m[1]).replace(/\s*→$/, '')).filter((t) => /^(get|book|buy|contact|start|see|shop|join|request|talk|send|explore)\b/i.test(t) && t.length <= 40))];
  const sentences = blocks.filter((b) => b.tag === 'p' || b.tag === 'dd').map((b) => b.text).filter((t) => t.length >= 40);
  return { url, ok: true, retrievedAt, title, description, headings, features, products, ctas, sentences, excerpts: sentences.slice(0, LIMITS.maxExcerpts).map((t) => t.slice(0, LIMITS.excerptChars)) };
}

/** One source per page read, for the source log. */
function siteSources(pages) {
  return pages.filter((p) => p.ok).map((p, i) => ({ id: 'S' + (i + 1), kind: 'site', title: p.title || p.url, url: p.url, retrievedAt: p.retrievedAt, publishedAt: null, excerpt: p.description || p.excerpts[0] || '' }));
}

// ---------------------------------------------------------------- 3. Positioning and existing offers

/** Capabilities a feature or idea can have. Used to tell a new product from a re-package. */
const CAPABILITIES = {
  'inquiry-intake': /\binquir|\bintake\b|website form|contact form/i,
  'ai-sorting': /\bsort|\btriage|classif|tagged with urgency/i,
  acknowledgement: /acknowledg|confirmation|reference number/i,
  'spam-guard': /\bspam|honeypot|duplicate check/i,
  'status-tracking': /status button|\breplied\b|became a client/i,
  onboarding: /onboard|welcome email/i,
  reminders: /remind/i,
  'digest-reporting': /\bdigest\b|weekly summary|median time/i,
  'error-alerts': /error alert|step fails/i,
  'data-retention': /retention|cleanup|automatic deletion/i,
  'crm-sync': /\bcrm\b/i,
  'document-collection': /document collection|collect (the )?documents|signed documents/i,
  'pipeline-dashboard': /dashboard|where each inquiry .* stands|visibility/i,
  'multi-client': /agency license|for clients|multi-client/i,
  'physical-product': /accessor|device|lifestyle product/i,
};

function capabilitiesOf(text) {
  return Object.entries(CAPABILITIES).filter(([, re]) => re.test(text)).map(([k]) => k);
}

const AUDIENCE = /\b(owners?|small business(es)?|firms?|agencies|studios|founders|teams|consumers|professional services)\b/i;
const NOT_DOES = /\b(doesn[’']t|does not|never|no )\b[^.]*\b(send|read|sync|share|access)/i;

/** What the site says about itself, each item tied to the page it came from. */
function mapPositioning(pages, sources) {
  const read = pages.filter((p) => p.ok);
  const src = (p) => sources.find((s) => s.url === p.url);
  const cite = (p, text) => ({ text, sourceId: src(p).id });
  const home = read.find((p) => parseUrl(p.url).pathname === '/') || read[0];
  const all = (fn) => read.flatMap((p) => fn(p).map((t) => cite(p, t)));
  const uniq = (items, n) => items.filter((x, i) => items.findIndex((y) => y.text === x.text) === i).slice(0, n);
  const pillarText = read.flatMap((p) => p.sentences.map((t) => ({ p, m: t.match(/business pillars?,?\s+([A-Z][\w ]+?)\s+and\s+([A-Z][\w ]+?)[,.]/) })).filter((x) => x.m));
  const offers = [];
  for (const p of read) {
    for (const prod of p.products) {
      if (offers.some((o) => o.name === prod.name)) continue;
      const isPage = (p.title + ' ' + p.url).toLowerCase().includes(prod.name.toLowerCase().split(' ').pop());
      const features = (isPage ? p.features : []).map((f) => ({ ...f, capabilities: capabilitiesOf(f.name + ' ' + f.text), sourceId: src(p).id }));
      offers.push({ name: prod.name, description: prod.description, category: prod.category, tiers: prod.offers, features, limits: p.sentences.filter((t) => NOT_DOES.test(t)).map((t) => cite(p, t.slice(0, LIMITS.excerptChars))), sourceId: src(p).id });
    }
  }
  return {
    valueProposition: home ? cite(home, home.description || home.excerpts[0] || '') : null,
    audience: uniq(all((p) => p.sentences.filter((t) => AUDIENCE.test(t))), 5),
    pillars: pillarText.length ? [cite(pillarText[0].p, pillarText[0].m[1].trim()), cite(pillarText[0].p, pillarText[0].m[2].trim())] : [],
    categories: uniq(all((p) => p.headings.filter((h) => h.level === 3 && h.text.length < 40 && /technology|digital|lifestyle|ecommerce|accessor|automation|integration/i.test(h.text)).map((h) => h.text)), 8),
    ctas: uniq(all((p) => p.ctas), 8),
    offers,
  };
}

/** The "do not duplicate" list: every advertised feature of every current offer. */
function doNotDuplicate(positioning) {
  return positioning.offers.flatMap((o) => o.features.map((f) => ({ offer: o.name, feature: f.name, capabilities: f.capabilities, sourceId: f.sourceId })));
}

/** new: none of its capabilities are on sale. extension: adds at least one. duplicate: adds none. */
function duplicateCheck(candidate, dnd) {
  const offered = new Set(dnd.flatMap((d) => d.capabilities));
  const overlap = candidate.capabilities.filter((c) => offered.has(c));
  const added = candidate.capabilities.filter((c) => !offered.has(c));
  const kind = added.length === 0 ? 'duplicate' : overlap.length ? 'extension' : 'new';
  const offers = [...new Set(dnd.filter((d) => d.capabilities.some((c) => overlap.includes(c))).map((d) => d.offer))];
  return { kind, overlap, added, offers };
}

// ---------------------------------------------------------------- 4. Research (approved sources only)

/**
 * Research sources come only from an approved integration. None is configured, so a run passes [].
 * Each kept source has a title, an https URL, the claim it supports and the ideas it supports.
 */
function acceptResearch(list) {
  const kept = [];
  const dropped = [];
  for (const r of Array.isArray(list) ? list : []) {
    let ok = !!(r && typeof r.title === 'string' && r.title.trim() && typeof r.claim === 'string' && r.claim.trim() && Array.isArray(r.supports));
    try {
      ok = ok && parseUrl(r.url).protocol === 'https:';
    } catch (e) {
      ok = false;
    }
    if (!ok) dropped.push({ title: String((r && r.title) || '').slice(0, 80), reason: 'Missing title, https URL, claim or supported ideas' });
    else kept.push({ id: 'R' + (kept.length + 1), kind: 'research', title: r.title.trim(), url: r.url, publishedAt: /^\d{4}-\d{2}(-\d{2})?$/.test(r.publishedAt || '') ? r.publishedAt : null, claim: r.claim.trim(), supports: r.supports });
  }
  return { sources: kept, dropped, configured: Array.isArray(list) };
}

// ---------------------------------------------------------------- 5. Candidate ideas and scoring

/**
 * Starting ideas for a small business automation and consumer brand company. Each is checked
 * against the site (signals), the do-not-duplicate list and research before it is scored.
 * feasibility, value and burden are Atlas's own estimates (1 to 5) and say so in the brief.
 */
const CANDIDATES = [
  {
    id: 'flow-crm-bridge', name: 'Flow CRM Bridge', pillar: 'Digital Solutions',
    buyer: 'Small service firms already using Benjaire Flow and a CRM such as HubSpot or Pipedrive',
    problem: 'Flow records every inquiry in n8n but does not sync with a CRM, so wins are typed into the CRM by hand.',
    concept: 'An add-on n8n workflow that pushes each sorted Flow inquiry and its status changes into the CRM the firm already uses.',
    capabilities: ['inquiry-intake', 'crm-sync'],
    signals: [/\bcrm\b/i, /disconnected business applications/i, /copied by hand/i],
    feasibility: 4, value: 4, burden: 2,
    mvp: ['One CRM (the most requested) with contact and deal create/update', 'Status changes from Flow buttons update the deal stage', 'Setup guide and test scenarios in the Flow style'],
    nonGoals: ['Two-way sync from the CRM back into Flow', 'More than one CRM in v1', 'Reading the owner\'s inbox'],
    journey: ['Owner sees "CRM Bridge" on the Flow page', 'Buys the add-on with Stripe', 'Imports one workflow and adds the CRM credential', 'Runs the test scenarios'],
    delivery: 'Importable n8n workflow plus guide, sold as a Flow add-on; same support model as Flow Starter.',
    pricing: '$49 one time as a Flow add-on',
    effort: [2, 4],
  },
  {
    id: 'client-onboarding-kit', name: 'Benjaire Onboard', pillar: 'Digital Solutions',
    buyer: 'Owner-run professional service firms that onboard a few new clients a month',
    problem: 'Each new client starts with documents, setup tasks and follow-ups assembled by hand.',
    concept: 'A workflow kit that collects documents from a new client, tracks a setup checklist and reminds both sides until onboarding is done.',
    capabilities: ['onboarding', 'document-collection', 'reminders'],
    signals: [/onboard/i, /documents/i, /setup (steps|tasks)/i],
    feasibility: 3, value: 4, burden: 3,
    mvp: ['Client document request with one secure upload link', 'Checklist per client with due dates', 'Reminders to the client and the owner'],
    nonGoals: ['E-signature', 'Billing or invoices', 'A client portal app'],
    journey: ['Owner marks a win in Flow or starts Onboard by hand', 'Client gets one document request', 'Owner sees the checklist fill in', 'Reminders stop when every item is in'],
    delivery: 'Importable n8n workflows, a small upload Worker and guides, sold on its own or as a Flow bundle.',
    pricing: '$99 one time, or $149 bundled with Flow Starter',
    effort: [4, 8],
  },
  {
    id: 'pipeline-visibility', name: 'Flow Pipeline Board', pillar: 'Digital Solutions',
    buyer: 'Owners who want to see where every inquiry and new client stands without opening n8n',
    problem: 'The site names limited operational visibility as a pain; Flow reports once a week by email.',
    concept: 'A read-only web board over Flow\'s data tables: open inquiries, waiting time, wins and onboarding progress.',
    capabilities: ['digest-reporting', 'pipeline-dashboard'],
    signals: [/visibility/i, /where each inquiry/i, /digest/i],
    feasibility: 3, value: 3, burden: 3,
    mvp: ['One page with open inquiries and their age', 'Wins and losses this month', 'Read-only access with a private link'],
    nonGoals: ['Editing records from the board', 'Team accounts and roles', 'Analytics beyond Flow\'s own data'],
    journey: ['Owner turns the board on in Flow settings', 'Opens one private link', 'Checks it instead of the Monday digest'],
    delivery: 'Cloudflare Worker page reading the owner\'s n8n data table through its API key.',
    pricing: '$9 a month or included in the $49 care plan',
    effort: [3, 6],
  },
  {
    id: 'flow-agency-edition', name: 'Flow Agency Edition', pillar: 'Digital Solutions',
    buyer: 'Small web and automation agencies that would install Flow for several clients',
    problem: 'Starter and Professional cover one business; agencies must ask for terms.',
    concept: 'A multi-client license with a client settings template, white-label emails and an install checklist.',
    capabilities: ['inquiry-intake', 'ai-sorting', 'multi-client'],
    signals: [/agency license/i, /install it for my clients/i, /agencies/i],
    feasibility: 4, value: 3, burden: 2,
    mvp: ['License for up to 10 client installs', 'White-label email templates', 'Per-client settings sheet and install checklist'],
    nonGoals: ['A hosted multi-tenant service', 'Reseller billing', 'New Flow features'],
    journey: ['Agency reads the FAQ', 'Buys the Agency Edition', 'Installs Flow per client from the checklist'],
    delivery: 'The existing Flow files plus agency templates and a license; no new runtime.',
    pricing: '$499 one time for up to 10 clients',
    effort: [1, 3],
  },
  {
    id: 'ai-inquiry-sorter', name: 'AI Inquiry Sorter', pillar: 'Digital Solutions',
    buyer: 'Small businesses with a website contact form',
    problem: 'Inquiries arrive unsorted and slow replies lose leads.',
    concept: 'An n8n kit that sorts form inquiries with AI and sends a branded acknowledgement.',
    capabilities: ['inquiry-intake', 'ai-sorting', 'acknowledgement'],
    signals: [/inquir/i],
    feasibility: 5, value: 3, burden: 2,
    mvp: ['AI sorting', 'Acknowledgement email'], nonGoals: [], journey: [], delivery: 'n8n kit.', pricing: '$79 one time', effort: [1, 2],
  },
  {
    id: 'desk-accessory-line', name: 'Benjaire desk accessories', pillar: 'Consumer Brands',
    buyer: 'People who work from a laptop at home and buy desk accessories online',
    problem: 'Hypothesis: desk setups mix unbranded accessories that do not match.',
    concept: 'A small first line of laptop and phone desk accessories under a Benjaire consumer brand.',
    capabilities: ['physical-product'],
    signals: [/accessor/i, /consumer technology/i, /lifestyle/i],
    feasibility: 2, value: 3, burden: 5,
    mvp: ['Two products from one supplier', 'A single product page with Stripe checkout', 'Pre-orders to test demand before stock'],
    nonGoals: ['Retail distribution', 'More than two products', 'Own manufacturing'],
    journey: ['Shopper finds the product page', 'Pre-orders', 'Gets shipping updates by email'],
    delivery: 'Supplier sourcing, samples, a product page and fulfilment by the supplier or a 3PL.',
    pricing: '$29 to $59 per item',
    effort: [12, 24],
  },
];

const CRITERIA = [
  { id: 'brandFit', label: 'Brand fit', weight: 0.2, how: 'How many site statements back the idea (1 = none, 5 = four or more)' },
  { id: 'differentiation', label: 'Differentiation from current offers', weight: 0.2, how: 'New = 5; extension = 3, or 4 when it adds two or more capabilities; duplicate = 0 and dropped' },
  { id: 'evidence', label: 'Evidence strength', weight: 0.2, how: 'Site statements show fit, not demand, so site-only ideas score at most 2; each approved research source adds 1, up to 5' },
  { id: 'feasibility', label: 'Feasibility', weight: 0.15, how: 'Atlas estimate for Benjaire\'s current stack and skills (n8n, Cloudflare, Stripe)' },
  { id: 'value', label: 'Likely customer value', weight: 0.15, how: 'Atlas estimate, plus 1 when the site itself names the problem (max 5)' },
  { id: 'burden', label: 'Operational burden (lower is better)', weight: 0.1, how: 'Atlas estimate of ongoing support, stock and service load; scored as 6 minus the burden' },
];

/** Scores every idea that is not a duplicate. A score ranks ideas; it is never proof of demand. */
function scoreCandidates(positioning, sources, research, constraints) {
  const dnd = doNotDuplicate(positioning);
  const pageText = (positioning.__pages || []).filter((p) => p.ok);
  const out = [];
  for (const c of CANDIDATES) {
    const dup = duplicateCheck(c, dnd);
    const evidence = [];
    for (const p of pageText) {
      const src = sources.find((s) => s.url === p.url);
      for (const re of c.signals) {
        const hit = [...p.sentences, ...p.headings.map((h) => h.text), ...p.features.map((f) => f.name + ': ' + f.text)].find((t) => re.test(t));
        if (hit && !evidence.some((e) => e.text === hit)) evidence.push({ kind: 'site', text: hit.slice(0, LIMITS.excerptChars), sourceId: src.id, url: src.url, title: src.title, retrievedAt: src.retrievedAt, publishedAt: null, supports: 'Brand fit: the site says this', hypothesis: false });
      }
    }
    const backing = research.filter((r) => r.supports.includes(c.id));
    for (const r of backing) evidence.push({ kind: 'research', text: r.claim, sourceId: r.id, url: r.url, title: r.title, retrievedAt: null, publishedAt: r.publishedAt, supports: 'Buyer problem or demand', hypothesis: false });
    const siteHits = evidence.filter((e) => e.kind === 'site').length;
    const statesProblem = evidence.some((e) => e.kind === 'site' && /problem|pain|by hand|cold|visibility|onboard|crm|agency/i.test(e.text));
    const conflicts = constraints.filter((k) => new RegExp('\\b(no|avoid|not|without)\\b[^.]*\\b(' + (c.pillar === 'Consumer Brands' ? 'physical|inventory|stock|consumer' : 'software|subscription') + ')', 'i').test(k));
    const scores = {
      brandFit: Math.min(5, 1 + siteHits),
      differentiation: dup.kind === 'new' ? 5 : dup.kind === 'extension' ? (dup.added.length >= 2 ? 4 : 3) : 0,
      evidence: Math.min(5, Math.min(2, siteHits ? 2 : 1) + backing.length),
      feasibility: c.feasibility,
      value: Math.min(5, c.value + (statesProblem ? 1 : 0)),
      burden: 6 - c.burden,
    };
    const total = dup.kind === 'duplicate' ? 0 : Math.round(CRITERIA.reduce((n, k) => n + scores[k.id] * k.weight, 0) * 20);
    out.push({ id: c.id, name: c.name, pillar: c.pillar, duplicate: dup, scores, total, excluded: dup.kind === 'duplicate' ? 'Re-packages ' + dup.offers.join(', ') + ' (' + dup.overlap.join(', ') + ')' : conflicts.length ? 'Conflicts with the constraint: ' + conflicts[0] : null, evidence, demandHypothesis: backing.length === 0 });
  }
  return out.sort((a, b) => (a.excluded ? 1 : 0) - (b.excluded ? 1 : 0) || b.total - a.total);
}

// ---------------------------------------------------------------- 6. The brief

const BRIEF_SECTIONS = ['recommendation', 'buyer', 'evidence', 'concept', 'mvp', 'journey', 'pricing', 'risks', 'nextSteps'];

function confidenceOf(top, researchCount) {
  if (!top) return { level: 'none', why: 'No idea passed the duplicate check.' };
  if (researchCount === 0) return { level: 'low', why: 'Only the Benjaire website was read. It shows brand fit, not buyer demand, so every market conclusion is a hypothesis until it is tested.' };
  if (top.evidence.filter((e) => e.kind === 'research').length >= 3 && top.scores.evidence >= 4) return { level: 'medium', why: 'Several approved research sources back the buyer problem; demand is still untested with real buyers.' };
  return { level: 'low', why: 'Some research backs the idea, but not enough to rely on.' };
}

/** The product opportunity brief. Every section is present; missing evidence is said plainly. */
function buildBrief(scored, positioning, research, run) {
  const ranked = scored.filter((s) => !s.excluded);
  const top = ranked[0] || null;
  const def = top ? CANDIDATES.find((c) => c.id === top.id) : null;
  const conf = confidenceOf(top, research.length);
  const hyp = research.length === 0;
  const label = (s) => (hyp ? 'Hypothesis: ' + s : s);
  return {
    title: 'Benjaire product opportunity brief',
    runId: run.runId,
    site: run.scope.site,
    constraints: run.scope.constraints,
    marketConclusionsAreHypotheses: hyp,
    recommendation: top
      ? { name: def.name, kind: top.duplicate.kind, summary: (top.duplicate.kind === 'extension' ? 'Extend ' + top.duplicate.offers.join(', ') + ' with ' : 'Build ') + def.name + ': ' + def.concept, score: top.total, confidence: conf.level, confidenceWhy: conf.why, runnersUp: ranked.slice(1, 3).map((r) => ({ name: r.name, score: r.total })) }
      : { name: null, kind: null, summary: 'No recommendation: every idea re-packages a current offer or conflicts with a constraint.', score: 0, confidence: conf.level, confidenceWhy: conf.why, runnersUp: [] },
    buyer: def ? { who: label(def.buyer), problem: label(def.problem) } : null,
    evidence: top ? top.evidence : [],
    concept: def ? { name: def.name, valueProposition: def.concept, pillar: def.pillar } : null,
    mvp: def ? { scope: def.mvp[0], features: def.mvp, nonGoals: def.nonGoals } : null,
    journey: def ? { steps: def.journey, delivery: def.delivery } : null,
    pricing: def ? { hypothesis: def.pricing, label: 'Assumption, not validated with buyers' } : null,
    risks: def
      ? {
          risks: [hyp ? 'Demand is unproven: no buyer research has been run' : 'Research may not match Benjaire\'s buyers', def.burden >= 4 ? 'High ongoing operating load (stock, suppliers or support)' : 'Support load grows with each buyer', top.duplicate.kind === 'extension' ? 'Only reaches buyers of ' + top.duplicate.offers.join(', ') : 'Needs its own audience'],
          unknowns: ['How many buyers have this problem', 'What they pay today to solve it', 'Which tools they already use'],
          experiments: ['Five short calls with current or likely buyers about this problem (Khaneil approves first)', 'A waitlist section on the product page, counting sign-ups for two weeks (Khaneil approves before anything is published)', 'A price test in those calls: would they pay ' + def.pricing + '?'],
        }
      : null,
    nextSteps: top
      ? { steps: ['Khaneil reviews this brief and approves or rejects it', 'If approved: plan the validation experiments as Task Center tasks', 'Run the experiments before any build work'], effort: { low: def.effort[0], high: def.effort[1], unit: 'weeks', basis: 'Atlas estimate for the MVP after validation' } }
      : { steps: ['Khaneil reviews this brief', 'Add a constraint or research source and run discovery again'], effort: null },
    doNotDuplicate: doNotDuplicate(positioning).map((d) => d.offer + ': ' + d.feature),
    scoring: { criteria: CRITERIA, candidates: scored.map((s) => ({ id: s.id, name: s.name, total: s.total, scores: s.scores, kind: s.duplicate.kind, excluded: s.excluded, demandHypothesis: s.demandHypothesis })), note: 'Scores rank ideas against each other. They are not proof of demand.' },
  };
}

/** The brief as Markdown for the Output Library and the Mac app. */
function briefMarkdown(b, sources) {
  const L = ['# ' + b.title, '', 'Draft for Khaneil\'s review. Nothing is built, published, bought or sent until Khaneil approves it.', '', 'Site: ' + b.site + (b.constraints.length ? ' · Constraints: ' + b.constraints.join('; ') : ''), ''];
  if (b.marketConclusionsAreHypotheses) L.push('> No approved research source is configured. Buyer and demand statements below are **hypotheses** drawn from the website only.', '');
  const r = b.recommendation;
  L.push('## Executive recommendation', '', r.summary, '', 'Confidence: **' + r.confidence + '**. ' + r.confidenceWhy, '');
  if (r.runnersUp.length) L.push('Runners-up: ' + r.runnersUp.map((x) => x.name + ' (' + x.score + ')').join(', '), '');
  if (b.buyer) L.push('## Target buyer and problem', '', '- Buyer: ' + b.buyer.who, '- Problem: ' + b.buyer.problem, '');
  L.push('## Evidence', '');
  if (!b.evidence.length) L.push('No evidence found on the site for this idea.');
  for (const e of b.evidence) L.push('- ' + e.text + ' ([' + e.sourceId + ' · ' + e.title + '](' + e.url + ')' + (e.publishedAt ? ', published ' + e.publishedAt : '') + (e.retrievedAt ? ', read ' + e.retrievedAt.slice(0, 10) : '') + '). Supports: ' + e.supports + '.');
  L.push('');
  if (b.concept) L.push('## Product concept', '', b.concept.valueProposition, '');
  if (b.mvp) L.push('## MVP scope', '', ...b.mvp.features.map((f) => '- ' + f), '', 'Not in the MVP:', ...b.mvp.nonGoals.map((f) => '- ' + f), '');
  if (b.journey) L.push('## Customer journey and delivery', '', ...b.journey.steps.map((s, i) => i + 1 + '. ' + s), '', b.journey.delivery, '');
  if (b.pricing) L.push('## Pricing hypothesis', '', b.pricing.hypothesis + ' (' + b.pricing.label + ')', '');
  if (b.risks) L.push('## Risks, unknowns and validation', '', ...b.risks.risks.map((s) => '- Risk: ' + s), ...b.risks.unknowns.map((s) => '- Unknown: ' + s), ...b.risks.experiments.map((s) => '- Experiment: ' + s), '');
  L.push('## Next steps', '', ...b.nextSteps.steps.map((s, i) => i + 1 + '. ' + s), '');
  if (b.nextSteps.effort) L.push('Estimated effort: ' + b.nextSteps.effort.low + ' to ' + b.nextSteps.effort.high + ' ' + b.nextSteps.effort.unit + ' (' + b.nextSteps.effort.basis + ').', '');
  L.push('## Do not duplicate', '', ...(b.doNotDuplicate.length ? b.doNotDuplicate.map((d) => '- ' + d) : ['No current offer features were found.']), '');
  L.push('## Scoring', '', b.scoring.note, '', '| Idea | Kind | Score | Note |', '|---|---|---|---|', ...b.scoring.candidates.map((c) => '| ' + c.name + ' | ' + c.kind + ' | ' + c.total + ' | ' + (c.excluded || (c.demandHypothesis ? 'Demand is a hypothesis' : '')) + ' |'), '');
  L.push('## Sources', '', ...sources.map((s) => '- ' + s.id + ': [' + s.title + '](' + s.url + ')' + (s.retrievedAt ? ', read ' + s.retrievedAt : '') + (s.publishedAt ? ', published ' + s.publishedAt : '')));
  return L.join('\n') + '\n';
}

// ---------------------------------------------------------------- The whole run, and what is saved

/**
 * One discovery run from the answers the n8n HTTP nodes collected. Never throws: a failed stage
 * ends the run as failed with the reason, and nothing after it is claimed.
 */
function runDiscovery(input) {
  const t = (input && input.nowMs) || Date.now();
  const at = new Date(t).toISOString();
  let run = startRun(input || {});
  if (run.status === 'failed') return { run, brief: null, sources: [], skipped: [] };
  try {
    const robots = parseRobots(input.robots);
    const sitemap = parseSitemap(input.sitemap);
    const plan = planPages(run.scope.site, robots, sitemap);
    const pages = (input.pages || []).map((p) => extractPage(p.url, p.res, p.retrievedAt || at)).filter((p) => plan.pages.some((x) => x.url === p.url));
    const read = pages.filter((p) => p.ok);
    if (!read.length) return { run: fail(run, 'inventory', robots.disallowAll ? robots.note : 'No public page could be read (' + (plan.pages.length ? pages.map((p) => p.error).filter(Boolean)[0] || 'not fetched' : 'nothing to read') + ')', at), brief: null, sources: [], skipped: plan.skipped };
    const sources = siteSources(pages);
    run = stepDone(run, 'inventory', read.length + ' of ' + plan.pages.length + ' pages read. ' + sitemap.note + '. ' + robots.note, at, read.length < plan.pages.length ? 'partial' : 'done');
    const positioning = mapPositioning(pages, sources);
    positioning.__pages = pages;
    const dnd = doNotDuplicate(positioning);
    run = stepDone(run, 'positioning', positioning.offers.length + (positioning.offers.length === 1 ? ' offer, ' : ' offers, ') + dnd.length + ' features on the do-not-duplicate list', at, positioning.offers.length ? 'done' : 'partial');
    const research = acceptResearch(input.research);
    run = stepDone(run, 'research', research.sources.length ? research.sources.length + ' approved research sources' : 'No approved research source is configured: market conclusions are hypotheses', at, research.sources.length ? 'done' : 'partial');
    const scored = scoreCandidates(positioning, sources, research.sources, run.scope.constraints);
    delete positioning.__pages;
    run = stepDone(run, 'score', scored.filter((s) => !s.excluded).length + ' ideas scored, ' + scored.filter((s) => s.excluded).length + ' dropped', at);
    const brief = buildBrief(scored, positioning, research.sources, run);
    run = stepDone(run, 'brief', brief.recommendation.name ? 'Recommends ' + brief.recommendation.name + ' (' + brief.recommendation.confidence + ' confidence)' : 'No recommendation', at);
    run = awaitReview(run, at);
    const allSources = [...sources, ...research.sources];
    run = { ...run, counts: { pages: read.length, planned: plan.pages.length, skipped: plan.skipped.length, sources: allSources.length, research: research.sources.length, offers: positioning.offers.length, doNotDuplicate: dnd.length, scored: scored.filter((s) => !s.excluded).length, dropped: scored.filter((s) => s.excluded).length }, recommendation: brief.recommendation, positioning: { valueProposition: positioning.valueProposition, pillars: positioning.pillars, offers: positioning.offers.map((o) => ({ name: o.name, features: o.features.length, tiers: o.tiers.length })) } };
    return { run, brief, sources: allSources, skipped: plan.skipped, positioning };
  } catch (e) {
    const step = STEPS.find((s) => run.steps[s].state === 'pending') || 'brief';
    return { run: fail(run, step, 'Unexpected error: ' + String((e && e.message) || e).slice(0, 200), at), brief: null, sources: [], skipped: [] };
  }
}

/** Output Library keys, the same as src/commandCenter/discovery.ts DELIVERABLES. */
const FILES = {
  brief: { id: 'benjaire-product-opportunity-brief.md', outputKey: OWNER + ':product-opportunity-brief', mime: 'text/markdown', title: 'Product Opportunity Brief' },
  sources: { id: 'benjaire-product-discovery-sources.json', outputKey: OWNER + ':product-discovery-sources', mime: 'application/json', title: 'Discovery Source Log' },
  run: { id: 'benjaire-product-discovery-run.json', outputKey: OWNER + ':product-discovery-run', mime: 'application/json', title: 'Product Discovery run' },
};

/** The Output Library bodies: the brief waits for approval; the source log and run record don't. */
function libraryBodies(result, meta) {
  const source = (file) => ({ agent: OWNER, execution: 'n8n-' + meta.execution + '-' + file, workflow: MISSION, task: 'product-discovery', runUrl: meta.runUrl || null, project: 'benjaire-com', producedAt: result.run.finishedAt || new Date(meta.nowMs).toISOString(), via: 'n8n' });
  const art = (key, text, requiresApproval) => ({ source: source(key), artifacts: [{ id: FILES[key].id, outputKey: FILES[key].outputKey, title: FILES[key].title, mime: FILES[key].mime, summary: (FILES[key].title + '. ' + (result.run.recommendation ? result.run.recommendation.summary : result.run.status)).slice(0, 2000), text, requiresApproval }] });
  const items = [];
  if (result.brief) items.push({ file: 'brief', body: art('brief', briefMarkdown(result.brief, result.sources), true) });
  if (result.sources.length) items.push({ file: 'sources', body: art('sources', JSON.stringify({ sources: result.sources, skipped: result.skipped }, null, 1), false) });
  items.push({ file: 'run', body: art('run', JSON.stringify(result.run, null, 1), false) });
  return items;
}

module.exports = {
  DEFAULT_SITE, LIMITS, USER_AGENT, SCHEMA, MISSION, OWNER, STEPS, CANDIDATES, CRITERIA, BRIEF_SECTIONS, FILES,
  validateSiteUrl, normalizeConstraints, startRun, stepDone, fail, awaitReview,
  parseRobots, robotsAllows, parseSitemap, planPages, extractPage, siteSources,
  capabilitiesOf, mapPositioning, doNotDuplicate, duplicateCheck, acceptResearch, scoreCandidates,
  buildBrief, briefMarkdown, runDiscovery, libraryBodies,
};
