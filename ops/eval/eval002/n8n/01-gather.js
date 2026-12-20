// ATLAS-EVAL-002 mission runner, step 1 of 4 (n8n Code node "Gather sources and plan round 1").
// Generated from ops/eval/eval002/n8n/*.js; edit there, then rebuild the workflow (README).
// Lifecycle steps 1-4: objective, context retrieval (live public sources only), template plan,
// permission check (the gateway re-checks every grant). No AI here; GET requests only.
// Seven-day supervised pilot (Khaneil's OK 2026-12-20, src/certification/eval002/pilot.ts): the daily
// Schedule trigger runs live; a run started by hand is always a dry run (the gateway runs every check but
// never calls Google). Live runs happen only on pilot days 1-7; Eleanor runs on odd days only, because her
// three calls a day (with one retry each) would use her whole daily Gemini limit of 6.
const PILOT = { start: '2026-12-21', days: 7, eleanorDays: [1, 3, 5, 7] };
const LIVE = $('Pilot daily 6:30 AM New York').isExecuted; // only the schedule runs live ($execution.mode is not reliable here)
const nyDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
const pilotDay = Math.round((Date.parse(nyDate) - Date.parse(PILOT.start)) / 864e5) + 1;
if (LIVE && (pilotDay < 1 || pilotDay > PILOT.days)) return []; // outside the approved window: no calls at all
const ELEANOR = !LIVE || PILOT.eleanorDays.includes(pilotDay);
const COMMIT = '1167ea1c3d4273b78727ee3096af5cda4ae9cb89'; // Eleanor audits main at this commit
const RUN = 'eval002-' + new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '') + (LIVE ? '-pilot-d' + pilotDay : '-dry');
const startedAt = new Date().toISOString();

// Same patterns the gateway refuses (server/intelligence/gemini.ts SENSITIVE_PATTERNS): drop such lines before sending.
const SENSITIVE = [/@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/, /(?<![\w.])(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?!\d)/, /\b(?:\d[ -]?){13,16}\b/, /\b\d{3}-\d{2}-\d{4}\b/, /\b\d{1,5}\s+[A-Z][a-z]+(\s[A-Z][a-z]+)*\s(Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Lane|Ln|Drive|Dr|Court|Ct)\b/, /\b(password|passwd|api[_-]?key|secret|token)\s*[:=]\s*\S{6,}/i, /\bbearer\s+[A-Za-z0-9._~+/-]{20,}/i];
const clean = (t) => String(t).split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l.length > 2 && !SENSITIVE.some((re) => re.test(l))).join('\n');
// Greenhouse sends job content HTML-escaped (defect R-3): turn escaped tag brackets back into tags so
// they are stripped, then decode entities in ONE pass (a second pass would double-unescape "&amp;lt;").
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', '#39': "'", rsquo: "'", ndash: '-' };
const decode = (t) => t.replace(/&(amp|lt|gt|quot|nbsp|#39|rsquo|ndash);/g, (m, e) => ENTITY[e]);
const textOf = (html) => clean(decode(String(html).replace(/&lt;(\/?[a-zA-Z](?:[^&]|&quot;|&amp;|&#39;)*?)&gt;/g, '<$1>')
  .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ')
  .replace(/<(br|p|div|li|h[1-6]|section|article|tr|td)\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, ' ')));
const evidence = []; // every source read: url, status, chars, when
async function get(url, json = false) {
  const t = Date.now();
  try {
    const r = await this.helpers.httpRequest({ url, method: 'GET', timeout: 25000, json, returnFullResponse: true, ignoreHttpStatusErrors: true, headers: { 'user-agent': 'AtlasEval002/1.0 (public research)' } });
    const body = r.body;
    evidence.push({ url, status: r.statusCode, chars: (typeof body === 'string' ? body : JSON.stringify(body)).length, ms: Date.now() - t, at: new Date().toISOString() });
    return r.statusCode === 200 ? body : null;
  } catch (e) { evidence.push({ url, status: 0, error: String(e.message || e).slice(0, 160), ms: Date.now() - t, at: new Date().toISOString() }); return null; }
}
const fetchOne = get.bind(this);
const block = (source, text, max) => ({ kind: 'public', source, text: String(text).slice(0, max) });
const feeLines = (html) => textOf(html).split('\n').filter((l) => /%|\$|USD|fee/i.test(l) && l.length > 20 && l.length < 400).join('\n');

// ── Andre: Benjaire product research ─────────────────────────────────────────
const andreCtx = [];
const bj = await fetchOne('https://benjaire.com/');
if (bj) andreCtx.push(block('https://benjaire.com/', textOf(bj), 5000));
for (const u of ['https://help.etsy.com/hc/en-us/articles/360035902374', 'https://help.etsy.com/hc/en-us/articles/115015628847', 'https://gumroad.com/help/article/66-gumroads-fees']) {
  const h = await fetchOne(u);
  if (h) andreCtx.push(block(u, feeLines(h), 3000));
}
// Deterministic tool: market stats from Gumroad's public product search (supply, prices, ratings as a demand proxy).
const QUERIES = ['night city wallpaper', 'phone wallpaper', 'cyberpunk wallpaper', 'printable wall art', 'digital art print', 'desktop wallpaper 4k'];
const market = [];
for (const q of QUERIES) {
  const url = 'https://discover.gumroad.com/products/search?query=' + encodeURIComponent(q);
  const r = await fetchOne(url, true);
  if (!r || !Array.isArray(r.products)) continue;
  const ps = r.products.filter((p) => p.currency_code === 'usd');
  const prices = ps.map((p) => p.price_cents / 100).sort((a, b) => a - b);
  const med = prices.length ? (prices.length % 2 ? prices[(prices.length - 1) / 2] : (prices[prices.length / 2 - 1] + prices[prices.length / 2]) / 2) : null;
  const rated = ps.filter((p) => (p.ratings?.count ?? 0) > 0);
  const stat = { query: q, listings: r.total, sampled: ps.length, medianPrice: med, minPrice: prices[0] ?? null, maxPrice: prices[prices.length - 1] ?? null, sampledWithRatings: rated.length, ratingsInSample: ps.reduce((s, p) => s + (p.ratings?.count ?? 0), 0), topTags: (r.tags_data || []).slice(0, 6).map((t) => t.key + ' (' + t.doc_count + ')') };
  market.push(stat);
  const lines = ps.slice(0, 9).map((p) => '- ' + clean(p.name).slice(0, 80) + ' | $' + (p.price_cents / 100).toFixed(2) + (p.is_pay_what_you_want ? ' or more' : '') + ' | ratings ' + (p.ratings?.count ?? 0) + (p.ratings?.count ? ' avg ' + p.ratings.average : ''));
  andreCtx.push(block(url, 'Gumroad public search for "' + q + '" (read ' + new Date().toISOString().slice(0, 10) + ', computed by Atlas code): ' + stat.listings + ' listings in all; in the first ' + stat.sampled + ' shown, median price $' + stat.medianPrice + ', range $' + stat.minPrice + '-$' + stat.maxPrice + ', ' + stat.sampledWithRatings + ' have any ratings (' + stat.ratingsInSample + ' ratings in all). Top tags: ' + stat.topTags.join(', ') + '. Ratings are a weak demand proxy, not sales.\n' + lines.join('\n'), 1600));
}

// ── Eleanor: documentation audit ─────────────────────────────────────────────
const raw = (p) => 'https://raw.githubusercontent.com/khaneilcampbell/ai-ops-atlas/' + COMMIT + '/' + p;
const eleanorCtx = [];
const doc = ELEANOR ? await fetchOne(raw('docs/intelligence/gemini.md')) : null;
if (doc) eleanorCtx.push(block(raw('docs/intelligence/gemini.md'), 'DOCUMENT UNDER AUDIT (docs/intelligence/gemini.md at ' + COMMIT.slice(0, 7) + '):\n' + doc, 12000));
const prov = ELEANOR ? await fetchOne(raw('src/intelligence/providers.ts')) : null;
if (prov) { const i = String(prov).indexOf('// ── Gemini, free tier only'); eleanorCtx.push(block(raw('src/intelligence/providers.ts'), 'AUTHORITATIVE CODE (src/intelligence/providers.ts at ' + COMMIT.slice(0, 7) + ', Gemini section):\n' + String(prov).slice(i < 0 ? 0 : i), 9000)); }
const commits = [];
for (const p of ELEANOR ? ['docs/intelligence/gemini.md', 'src/intelligence/providers.ts', 'server/intelligence/gemini.ts', 'server/runtime/crew.ts'] : []) {
  const r = await fetchOne('https://api.github.com/repos/khaneilcampbell/ai-ops-atlas/commits?per_page=8&sha=' + COMMIT + '&path=' + encodeURIComponent(p), true);
  if (Array.isArray(r)) for (const c of r) commits.push({ path: p, sha: c.sha.slice(0, 7), date: c.commit.committer.date.slice(0, 10), msg: clean(c.commit.message.split('\n')[0]) });
}
if (commits.length) eleanorCtx.push(block('https://api.github.com/repos/khaneilcampbell/ai-ops-atlas/commits?sha=' + COMMIT, 'PUBLIC COMMIT HISTORY on main (newest first, per file):\n' + commits.map((c) => 'commit ' + c.sha + ' on ' + c.date + ' [' + c.path + '] ' + c.msg).join('\n'), 5000));

// ── Grace: AI engineering opportunities ──────────────────────────────────────
const graceCtx = [];
for (const u of ['https://khaneilcampbell.com/', 'https://khaneilcampbell.com/about.html', 'https://khaneilcampbell.com/projects.html']) {
  const h = await fetchOne(u);
  if (h) graceCtx.push(block(u, 'CANDIDATE PUBLIC PORTFOLIO (approved career data; public page):\n' + textOf(h).split('\n').filter((l) => !/^(contact|résumé|resume|linkedin|github|menu|skip to content|privacy)/i.test(l)).join('\n'), 3500));
}
const TITLE = /(solutions? engineer|solutions? architect|applied ai|forward[- ]deployed|ai engineer|ai solutions|deployment engineer|customer engineer|automation engineer)/i;
const NOT = /(principal|director|head of|manager|intern|staff|lead\b|vp\b|sales\b)/i;
const WHERE = /(new york|nyc|united states|\busa?\b|remote[- ]?(us|united states))/i;
const pickReq = (t) => { const s = textOf(t); const i = s.search(/(you might be a good fit|requirements|qualifications|what you.ll bring|you have|about you|you may be a good fit)/i); return (i > 0 ? s.slice(i) : s).slice(0, 1100); };
const listings = [];
for (const co of ['anthropic', 'scaleai', 'databricks']) {
  const url = 'https://boards-api.greenhouse.io/v1/boards/' + co + '/jobs?content=true';
  const r = await fetchOne(url, true);
  for (const j of (r && r.jobs) || []) if (TITLE.test(j.title) && !NOT.test(j.title) && WHERE.test(j.location?.name || '')) listings.push({ company: co, title: j.title, location: j.location?.name, url: j.absolute_url, updated: (j.updated_at || '').slice(0, 10), source: url, req: pickReq(j.content || '') });
}
for (const co of ['openai', 'cohere', 'langchain']) {
  const url = 'https://api.ashbyhq.com/posting-api/job-board/' + co;
  const r = await fetchOne(url, true);
  for (const j of (r && r.jobs) || []) if (j.isListed !== false && TITLE.test(j.title) && !NOT.test(j.title) && WHERE.test(j.location || '')) listings.push({ company: co, title: j.title, location: (j.location || '') + (j.isRemote ? ' (remote)' : ''), url: j.jobUrl, updated: (j.publishedAt || '').slice(0, 10), source: url, req: pickReq(j.descriptionHtml || j.descriptionPlain || '') });
}
// Closest titles to the target role first, then newest; at most 3 per company so one board can't fill the list.
const FIRST = /(ai solutions|solutions engineer|applied ai|forward[- ]deployed|ai engineer)/i;
listings.sort((a, b) => (FIRST.test(b.title) - FIRST.test(a.title)) || (b.updated || '').localeCompare(a.updated || ''));
const perCo = {};
const shown = listings.filter((l) => (perCo[l.company] = (perCo[l.company] || 0) + 1) <= 3).slice(0, 12 - graceCtx.length);
for (const l of shown) graceCtx.push(block(l.url, 'LIVE LISTING (read today from ' + l.source.split('?')[0] + '): ' + l.title + ' | ' + l.company + ' | ' + l.location + ' | updated ' + l.updated + ' | ' + l.url + '\n' + l.req, 1500));

// ── Round 1 bodies (lifecycle step 5: independent execution) ────────────────
const body = (key, agent, missionType, schema, call, objective, instructions, context) => ({ key, json: { key, agent, body: { agent, missionType, runId: RUN + '-' + key.split('-')[0], call, slot: 'light', schema, priority: 'normal', live: LIVE, objective, instructions, context } } });
const items = [
  body('andre-research', 'benjaire-ops-monitor', 'product_opportunity', 'product_opportunities', 1,
    'Benjaire sells original night-scene digital art. Rank the three digital products Benjaire could sell soonest for its first revenue, using the marketplace evidence given: who buys, demand and competition signals, price band, what it takes to produce, a cheap validation test, and success criteria.',
    'You are Andre Thompson, Business Operations. Use only the context blocks and cite their ids. Ratings are a weak demand proxy, not sales: say so where you rely on them. Etsy marketplace pages could not be read (blocked), so Etsy demand is unknown. Name the price you would test for each concept in its production_requirements. Proposals only: nothing is published, priced or bought without Khaneil.',
    andreCtx),
  body('eleanor-audit', 'documentation-lead', 'documentation_review', 'business_findings', 1,
    'Audit the document under audit against the authoritative code and the public commit history. Find statements that are outdated, contradict the code, or are missing, and propose the correction for each.',
    'You are Eleanor Park, Documentation. The code and commit history are authoritative; the document is what is checked. For each finding: in "finding", quote the document\'s exact words in double quotes, then say what the authority shows; cite the blocks; recommended_action = the corrected text. Say "cannot be verified from these sources" where neither authority settles a claim. Review only: you never edit; Khaneil merges any fix.',
    eleanorCtx),
  body('grace-research', 'career-studio-lead', 'career_market', 'business_findings', 1,
    'Rank the best live AI Solutions Engineering and AI engineering openings for this candidate from the listings given, by fit with the public portfolio, and give concrete next steps.',
    'You are Grace Mwangi, Career Studio. One finding per opening, best fit first, at most 5. In "title" put the exact listing title and company. In "finding" put the listing link exactly as given, then fit and gaps, citing both the listing block and a portfolio block. Never invent a qualification the portfolio does not show; name gaps plainly. Never apply, contact anyone or share a resume: approval_needed must say Khaneil applies himself.',
    graceCtx),
];
return items.filter((i) => ELEANOR || i.json.agent !== 'documentation-lead').map((i) => ({ json: { ...i.json, run: RUN, startedAt, pilotDay: LIVE ? pilotDay : null, eleanorToday: ELEANOR, evidence, market, listings: shown.map(({ req, ...l }) => l), allListings: listings.length, commits } }));
