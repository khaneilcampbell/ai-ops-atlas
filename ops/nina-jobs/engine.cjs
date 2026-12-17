// Nina's remaining recurring jobs (NINA-002, 004, 005, 008, 009, 010): the logic of their n8n workflows.
// A pure file with no imports: build-sdk.mjs pastes it into each workflow's "Decide" Code node, and
// engine.test.mjs loads the same file. Every check is plain code over public pages and read-only GitHub and
// Atlas answers. No model calls, nothing is changed anywhere; each run is one record in the Output Library.
// Model steps stay off until the Anthropic spend limit resets (2027-01-01) and Khaneil turns one on.

const AGENT = 'site-builder';
const BUILDING = 'portfolio-site';
const SITE = 'https://khaneilcampbell.com';
const OWNER = 'khaneilcampbell';
const SITE_REPO = 'khaneilcampbell/khaneilcampbell.com';
const DAY_MS = 24 * 3600 * 1000;
const STALE_PR_DAYS = 14;
const RECENT_REPO_DAYS = 180;
// The role Project Digital Authority aims at (src/nina/digitalAuthority.ts, PDA-009).
const TARGET_ROLE = 'AI Solutions Engineer';
// The requirements of Khaneil's target roles. Empty until Khaneil or Grace (Career Studio) supplies a list:
// requirement coverage is then reported as unavailable, never guessed.
const ROLE_REQUIREMENTS = [];

const JOBS = {
  'nina-002': { task: 'engineering-operations', title: 'Engineering operations' },
  'nina-004': { task: 'portfolio-sync', title: 'Portfolio synchronization' },
  'nina-005': { task: 'career-alignment', title: 'Career opportunity alignment' },
  'nina-008': { task: 'website-experience', title: 'Website experience' },
  'nina-009': { task: 'brand-consistency', title: 'Professional brand consistency' },
  'nina-010': { task: 'weekly-report', title: 'Weekly website report' },
};

// ---- small helpers ----------------------------------------------------------------------------------------

/** The body of an HTTP Request node run with "full response" and "never error", or null with the reason. */
function bodyOf(res, label) {
  if (!res) return { ok: false, why: label + ': no answer' };
  if (res.statusCode !== 200) return { ok: false, why: label + ': HTTP ' + (res.statusCode || 'error') };
  // With "full response", n8n puts a text answer under `data` and a JSON answer under `body`.
  return { ok: true, body: typeof res.data === 'string' ? res.data : res.body };
}

const days = (fromIso, nowMs) => Math.floor((nowMs - Date.parse(fromIso)) / DAY_MS);
const text = (html) => String(html || '').replace(/<script\b[\s\S]*?<\/script[^>]*>|<style\b[\s\S]*?<\/style[^>]*>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const tagAll = (html, tag) => String(html || '').match(new RegExp('<' + tag + '\\b[^>]*>', 'gi')) || [];
const attr = (tag, name) => { const m = String(tag).match(new RegExp('\\s' + name + '\\s*=\\s*("([^"]*)"|\'([^\']*)\')', 'i')); return m ? (m[2] !== undefined ? m[2] : m[3]) : null; };
function meta(html, key) {
  for (const t of tagAll(html, 'meta')) if ((attr(t, 'name') || attr(t, 'property') || '').toLowerCase() === key) return attr(t, 'content');
  return null;
}
function titleOf(html) { const m = String(html || '').match(/<title[^>]*>([\s\S]*?)<\/title>/i); return m ? text(m[1]) : null; }
/** Every JSON-LD node on a page, flattening @graph. Bad JSON is skipped, not fatal. */
function jsonLd(html) {
  const out = [];
  for (const m of String(html || '').matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { const j = JSON.parse(m[1]); for (const n of [].concat(j['@graph'] || j)) out.push(n); } catch (e) { /* skipped */ }
  }
  return out;
}
const person = (html) => jsonLd(html).find((n) => [].concat(n['@type'] || []).includes('Person')) || null;
function sitemapUrls(xml) { return Array.from(String(xml || '').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi), (m) => m[1]); }
/** A short stable fingerprint of findings, so a run only records when something changed. */
function fingerprint(items) {
  let h = 0;
  const s = JSON.stringify(items);
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16);
}

/** Record on change, or after `heartbeatMs` since the last record. prev is the workflow's saved state. */
function gate(findings, prev, nowMs, heartbeatMs) {
  prev = prev || {};
  const fp = fingerprint(findings);
  const changed = fp !== prev.fingerprint;
  const heartbeat = !prev.recordedAt || nowMs - Date.parse(prev.recordedAt) >= heartbeatMs;
  const record = changed || heartbeat;
  return { record, reason: changed ? 'change' : heartbeat ? 'heartbeat' : 'unchanged', state: { fingerprint: fp, recordedAt: record ? new Date(nowMs).toISOString() : prev.recordedAt || null } };
}

/** One Output Library body: a JSON or Markdown artifact under the job's fixed key (new version each run). */
function runRecord(job, result, meta) {
  const j = JOBS[job];
  const md = result.markdown != null;
  return {
    source: { agent: AGENT, execution: 'n8n-' + meta.execution, workflow: 'nina-' + j.task, task: j.task, runUrl: null, project: BUILDING, building: BUILDING, producedAt: new Date(meta.nowMs).toISOString(), via: 'n8n' },
    artifacts: [{
      id: j.task + (md ? '.md' : '-run.json'),
      outputKey: AGENT + ':' + j.task,
      title: j.title + ' · ' + SITE.replace('https://', ''),
      mime: md ? 'text/markdown' : 'application/json',
      summary: result.summary.slice(0, 2000),
      text: md ? result.markdown : JSON.stringify({ job: job.toUpperCase(), summary: result.summary, findings: result.findings, gaps: result.gaps, facts: result.facts }, null, 2),
      // Nothing here needs approval: findings are suggestions; any change goes through a pull request Khaneil merges.
      requiresApproval: false,
    }],
  };
}

const finding = (severity, key, title, detail) => ({ severity, key, title, detail });
function summarize(label, findings, gaps) {
  const n = (s) => findings.filter((f) => f.severity === s).length;
  const head = findings.length ? label + ': ' + findings.length + ' finding' + (findings.length === 1 ? '' : 's') + ' (' + n('high') + ' high, ' + n('medium') + ' medium, ' + n('low') + ' low).' : label + ': nothing to fix.';
  return head + (findings.length ? ' Top: ' + findings.slice(0, 3).map((f) => f.title).join('; ') + '.' : '') + (gaps.length ? ' Not checked: ' + gaps.join('; ') + '.' : '');
}
const order = { high: 0, medium: 1, low: 2 };
const sorted = (fs) => fs.slice().sort((a, b) => order[a.severity] - order[b.severity] || a.key.localeCompare(b.key));

// ---- NINA-002 Engineering Operations (daily) ------------------------------------------------------------

/** pulls: GitHub open PRs of the site repo; runs: GitHub workflow runs on main (newest first). */
function engineeringOps(pullsRes, runsRes, nowMs) {
  const findings = [];
  const gaps = [];
  const facts = {};
  const pulls = bodyOf(pullsRes, 'open pull requests');
  if (pulls.ok && Array.isArray(pulls.body)) {
    facts.openPullRequests = pulls.body.length;
    for (const p of pulls.body) {
      const age = days(p.created_at, nowMs);
      const bot = /\[bot\]$/.test((p.user && p.user.login) || '');
      if (age >= STALE_PR_DAYS) findings.push(finding(bot ? 'low' : 'medium', 'stale-pr-' + p.number, 'Pull request #' + p.number + ' open ' + age + ' days', p.title + (bot ? ' (Dependabot)' : '') + '. Merge, refresh or close it.'));
      if (p.draft === false && p.mergeable_state === 'dirty') findings.push(finding('medium', 'conflict-pr-' + p.number, 'Pull request #' + p.number + ' has merge conflicts', p.title));
    }
  } else gaps.push(pulls.why || 'open pull requests: unreadable answer');
  const runs = bodyOf(runsRes, 'workflow runs');
  if (runs.ok && runs.body && Array.isArray(runs.body.workflow_runs)) {
    const latest = {};
    // Dependabot's own update jobs (event "dynamic") are not site workflows.
    for (const r of runs.body.workflow_runs) if (r.event !== 'dynamic' && !latest[r.name]) latest[r.name] = r;
    facts.workflows = Object.keys(latest).length;
    facts.lastChangeOnMain = runs.body.workflow_runs[0] ? runs.body.workflow_runs[0].head_sha.slice(0, 7) : null;
    for (const name of Object.keys(latest).sort()) {
      const r = latest[name];
      if (r.status === 'completed' && !['success', 'skipped', 'neutral'].includes(r.conclusion)) findings.push(finding('high', 'red-' + name, name + ' is failing on main', 'Latest run ' + r.conclusion + ' on ' + r.created_at.slice(0, 10) + ': ' + r.html_url));
      // Only a scheduled workflow can go quiet; push-triggered ones run when the site changes.
      else if (r.status === 'completed' && r.event === 'schedule' && days(r.created_at, nowMs) > 14) findings.push(finding('low', 'quiet-' + name, name + ' has not run for ' + days(r.created_at, nowMs) + ' days', 'Its schedule may be off. Last run ' + r.created_at.slice(0, 10) + '.'));
    }
  } else gaps.push(runs.why || 'workflow runs: unreadable answer');
  const fs = sorted(findings);
  return { findings: fs, gaps, facts, summary: summarize('Site engineering', fs, gaps) };
}

// ---- NINA-004 Portfolio Synchronization (weekly) ---------------------------------------------------------

/** repos: GitHub repos of the owner; pages: { url: html } for the pages that present work (projects, labs). */
function portfolioSync(reposRes, pages, nowMs) {
  const findings = [];
  const gaps = [];
  const facts = {};
  const repos = bodyOf(reposRes, 'GitHub repositories');
  const read = Object.keys(pages).filter((u) => pages[u] != null);
  for (const u of Object.keys(pages)) if (pages[u] == null) gaps.push(u.replace(SITE, '') + ' unreadable');
  const site = read.map((u) => String(pages[u]).toLowerCase()).join('\n');
  const slugs = Array.from(site.matchAll(/href="(?:\/|https:\/\/khaneilcampbell\.com\/)?([a-z0-9]+(?:-[a-z0-9]+)+)\.html"/g), (m) => m[1]);
  if (repos.ok && Array.isArray(repos.body) && read.length) {
    const own = repos.body.filter((r) => !r.fork && !r.private && r.full_name.toLowerCase() !== SITE_REPO && r.name.toLowerCase() !== OWNER);
    facts.publicRepos = own.length;
    for (const r of own) {
      const linked = site.includes(('github.com/' + r.full_name).toLowerCase());
      // A case-study page whose file name sits inside the repo name (commerce-pipeline.html for
      // multi-agent-commerce-pipeline) counts as shown.
      const named = site.includes(r.name.toLowerCase()) || site.includes(r.name.toLowerCase().replace(/[-_]/g, ' ')) || slugs.some((s) => r.name.toLowerCase().includes(s));
      const age = days(r.pushed_at, nowMs);
      if (r.archived && linked) findings.push(finding('medium', 'archived-' + r.name, r.name + ' is archived but the site links to it', 'Say it is archived on the site or drop the link.'));
      else if (!r.archived && age <= RECENT_REPO_DAYS && !linked && !named) findings.push(finding('low', 'unlisted-' + r.name, r.name + ' is active on GitHub but not on the site', 'Last push ' + age + ' days ago. A candidate for a case study if Khaneil wants it shown.'));
    }
    for (const m of site.matchAll(/github\.com\/([a-z0-9-]+)\/([a-z0-9._-]+)/g)) {
      const full = m[1] + '/' + m[2].replace(/\.git$/, '');
      if (m[1] === OWNER && !repos.body.some((r) => r.full_name.toLowerCase() === full)) findings.push(finding('high', 'dead-' + full, 'The site links to ' + full + ', which is not a public repository', 'Renamed, private or deleted. Fix or remove the link.'));
    }
  } else if (!repos.ok) gaps.push(repos.why);
  const fs = sorted(findings.filter((f, i, a) => a.findIndex((g) => g.key === f.key) === i));
  return { findings: fs, gaps, facts, summary: summarize('Portfolio sync', fs, gaps) };
}

// ---- NINA-005 Career Opportunity Optimization (weekly) ---------------------------------------------------

const REQ_STOP = new Set(('and the for with such into from that this your their have has are was were will can our role ability strong experience years year plus '
  + 'knowledge understanding comfortable working work quick who across other using use based prospective proficiency proficient familiarity skills excellent solid').split(' '));
/** The words of a requirement that would show on a page: 3+ characters, not filler. */
function requirementTerms(r) {
  return Array.from(new Set(String(r).toLowerCase().match(/[a-z0-9][a-z0-9+#.-]*[a-z0-9+#]/g) || [])).filter((w) => w.length >= 3 && !REQ_STOP.has(w));
}
/** A short requirement (up to 3 terms) shows when every term is on the site; a longer one when half its terms are. */
function shownOnSite(r, siteText) {
  const terms = requirementTerms(r);
  if (!terms.length) return false;
  const hit = terms.filter((t) => siteText.includes(t)).length;
  return terms.length <= 3 ? hit === terms.length : hit * 2 >= terms.length;
}

/**
 * Grace's qualified opportunity, read back from the Output Library (GET /api/hooks/data/library with Nina's
 * key): the must-have rows of its requirements table. Never guessed: an unreadable answer or a file with no
 * table gives a gap and no requirements.
 */
function requirementsFromLibrary(res) {
  const b = bodyOf(res, 'Grace\'s opportunity');
  if (!b.ok) return { requirements: [], gap: 'requirement coverage: Grace\'s qualified opportunity could not be read from the Output Library (' + b.why + ')' };
  let data = b.body;
  if (typeof data === 'string') { try { data = JSON.parse(data); } catch (e) { data = null; } }
  const item = data && Array.isArray(data.items) ? data.items[0] : null;
  if (!item || !item.text) return { requirements: [], gap: 'requirement coverage: Grace has not saved a qualified opportunity yet' };
  const rows = String(item.text).split('\n').map((l) => l.trim()).filter((l) => /^\|/.test(l) && !/^\|\s*-/.test(l)).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
  const head = rows.length ? rows[0].map((c) => c.toLowerCase()) : [];
  const ri = head.indexOf('requirement');
  const mi = head.indexOf('must have');
  if (ri < 0) return { requirements: [], gap: 'requirement coverage: Grace\'s latest opportunity has no requirements table' };
  const requirements = rows.slice(1).filter((c) => c[ri] && (mi < 0 || /^yes/i.test(c[mi] || ''))).map((c) => c[ri]).slice(0, 12);
  const title = (String(item.text).match(/\*\*([^*]+)\*\* at ([^(\n]+)/) || []).slice(1).map((x) => x.trim().replace(/,$/, '')).join(' at ') || item.title;
  return { requirements, source: { outputId: item.outputId, version: item.version, title, approvedByKhaneil: !!item.approvedByKhaneil } };
}

/** pages: { url: html } for home, about and contact. requirements: Khaneil's target-role list (may be empty). */
function careerAlignment(pages, requirements) {
  const findings = [];
  const gaps = [];
  const facts = { targetRole: TARGET_ROLE };
  const home = pages[SITE + '/'];
  const about = pages[SITE + '/about.html'];
  const contact = pages[SITE + '/contact.html'];
  for (const u of Object.keys(pages)) if (pages[u] == null) gaps.push(u.replace(SITE, '') + ' unreadable');
  const role = TARGET_ROLE.toLowerCase();
  const words = TARGET_ROLE.split(' ');
  if (home != null) {
    const p = person(home);
    facts.jobTitle = p && p.jobTitle ? p.jobTitle : null;
    if (!p) findings.push(finding('high', 'no-person', 'The home page has no Person structured data', 'Search engines and recruiter tools read jobTitle and sameAs from it.'));
    else if (!String(p.jobTitle || '').toLowerCase().includes(role)) findings.push(finding('medium', 'jobtitle', 'The jobTitle does not name the target role', 'It says "' + (p.jobTitle || 'nothing') + '"; the target is ' + TARGET_ROLE + '. Khaneil decides the wording.'));
    const top = ((titleOf(home) || '') + ' ' + (meta(home, 'description') || '')).toLowerCase();
    const hit = words.filter((w) => top.includes(w.toLowerCase()));
    facts.roleWordsInTitleAndDescription = hit.length + ' of ' + words.length;
    if (hit.length < words.length) findings.push(finding('medium', 'title-role', 'The home title and description miss part of "' + TARGET_ROLE + '"', 'Missing: ' + words.filter((w) => !hit.includes(w)).join(', ') + '. These are the words recruiters search for.'));
  }
  if (about != null && !/linkedin\.com\/in\//i.test(about + (home || ''))) findings.push(finding('low', 'linkedin', 'No LinkedIn profile link on the home or about page', 'Recruiters look for it next to the résumé.'));
  if (contact != null && !/mailto:|<form\b/i.test(contact)) findings.push(finding('high', 'contact', 'The contact page has no email link or form', 'A recruiter has no way to reach Khaneil from it.'));
  const all = Object.values(pages).filter((h) => h != null).map(text).join(' ').toLowerCase();
  if (!/r[ée]sum[ée]|\bcv\b/.test(all)) findings.push(finding('medium', 'resume', 'No résumé or CV is mentioned on the home, about or contact page', 'Add a résumé link or say how to request one.'));
  const reqs = Array.isArray(requirements) ? requirements : (requirements && requirements.requirements) || [];
  const source = requirements && !Array.isArray(requirements) ? requirements.source : null;
  if (source) facts.requirementSource = source;
  if (reqs.length) {
    const label = (r) => String(typeof r === 'string' ? r : r.text);
    const shown = reqs.filter((r) => shownOnSite(label(r), all));
    facts.requirementCoverage = Math.round((shown.length / reqs.length) * 100) + '%';
    const why = source ? 'A must-have of ' + source.title + ' (Grace\'s qualified opportunity, Output Library ' + source.outputId + ' v' + source.version + ').' : 'A requirement of the target role.';
    for (const r of reqs.filter((x) => !shown.includes(x))) findings.push(finding('low', 'req-' + label(r).slice(0, 40), 'No evidence on the site for "' + label(r) + '"', why));
  } else {
    facts.requirementCoverage = null;
    gaps.push((requirements && requirements.gap) || 'requirement coverage: no list of the target role\'s requirements yet (Khaneil or Grace in Career Studio supplies it)');
  }
  const fs = sorted(findings);
  return { findings: fs, gaps, facts, summary: summarize('Career alignment', fs, gaps) };
}

// ---- NINA-008 Website Experience Engineering (weekly) ----------------------------------------------------

const PAGE_BYTES_WARN = 60000;

/** One page's experience checks: mobile viewport, title and description length, headings, images, weight. */
function pageChecks(url, html) {
  const out = [];
  const path = url.replace(SITE, '') || '/';
  const f = (sev, k, t, d) => out.push(finding(sev, k + ':' + path, path + ': ' + t, d));
  if (!tagAll(html, 'meta').some((t) => (attr(t, 'name') || '').toLowerCase() === 'viewport')) f('high', 'viewport', 'no mobile viewport tag', 'The page renders zoomed out on phones.');
  if (!/<html[^>]*\slang=/i.test(html)) f('medium', 'lang', 'no lang on <html>', 'Screen readers guess the language.');
  const title = titleOf(html) || '';
  if (!title) f('high', 'title', 'no title', 'Shown in tabs and search results.');
  else if (title.length > 65) f('low', 'title-long', 'title is ' + title.length + ' characters', 'Search results cut it after about 60.');
  const desc = meta(html, 'description') || '';
  if (!desc) f('medium', 'description', 'no meta description', 'Search results make one up.');
  else if (desc.length > 170) f('low', 'description-long', 'description is ' + desc.length + ' characters', 'Search results cut it after about 160.');
  const h1 = tagAll(html, 'h1').length;
  if (h1 !== 1) f('medium', 'h1', h1 + ' h1 headings', 'One per page keeps the outline clear.');
  const levels = (String(html).match(/<h([1-6])\b/gi) || []).map((h) => Number(h[2]));
  for (let i = 1; i < levels.length; i++) if (levels[i] > levels[i - 1] + 1) { f('low', 'heading-skip', 'heading jumps from h' + levels[i - 1] + ' to h' + levels[i], 'Screen-reader users navigate by headings.'); break; }
  const imgs = tagAll(html, 'img');
  const noAlt = imgs.filter((t) => attr(t, 'alt') == null).length;
  if (noAlt) f('high', 'alt', noAlt + ' image(s) without alt text', 'Needed for screen readers.');
  const noSize = imgs.filter((t) => attr(t, 'width') == null || attr(t, 'height') == null).length;
  if (noSize) f('low', 'img-size', noSize + ' image(s) without width and height', 'The layout shifts while they load.');
  const bytes = String(html).length;
  if (bytes > PAGE_BYTES_WARN) f('low', 'weight', 'HTML is ' + Math.round(bytes / 1000) + ' KB', 'Over ' + PAGE_BYTES_WARN / 1000 + ' KB slows phones on weak signal.');
  if (/<a\b[^>]*>\s*(click here|here|read more)\s*<\/a>/i.test(html)) f('low', 'link-text', 'a link says only "click here" or "read more"', 'Link text should say where it goes.');
  return out;
}

/** sitemapRes: the sitemap answer; pages: [{ url, res }] for every sitemap page. */
function websiteExperience(sitemapRes, pages) {
  const gaps = [];
  const sm = bodyOf(sitemapRes, 'sitemap');
  if (!sm.ok) gaps.push(sm.why);
  let findings = [];
  let checked = 0;
  for (const p of pages) {
    const b = bodyOf(p.res, p.url.replace(SITE, '') || '/');
    if (!b.ok) { findings.push(finding('high', 'down:' + p.url, (p.url.replace(SITE, '') || '/') + ' did not load', b.why)); continue; }
    checked++;
    findings = findings.concat(pageChecks(p.url, String(b.body)));
  }
  const fs = sorted(findings);
  gaps.push('real-browser speed and layout shift (Lighthouse runs in the site repo; PageSpeed is in NINA-001)');
  return { findings: fs, gaps, facts: { pagesInSitemap: pages.length, pagesChecked: checked }, summary: summarize('Website experience, ' + checked + ' pages', fs, gaps) };
}

// ---- NINA-009 Professional Brand Intelligence (weekly) ---------------------------------------------------

/** userRes: GitHub profile of the owner; homeHtml: the site's home page (or null). */
function brandConsistency(userRes, homeHtml) {
  const findings = [];
  const gaps = ['LinkedIn: only an export Khaneil supplies, never scraped'];
  const facts = {};
  const user = bodyOf(userRes, 'GitHub profile');
  const p = homeHtml != null ? person(homeHtml) : null;
  if (homeHtml == null) gaps.push('home page unreadable');
  if (user.ok && user.body) {
    const u = user.body;
    facts.github = { name: u.name || null, bio: u.bio || null, blog: u.blog || null, company: u.company || null };
    let blogHost = '';
    try { blogHost = new URL(/^https?:\/\//i.test(String(u.blog || '')) ? String(u.blog) : 'https://' + String(u.blog || '')).hostname.toLowerCase(); } catch (e) { blogHost = ''; }
    if (blogHost !== 'khaneilcampbell.com' && blogHost !== 'www.khaneilcampbell.com') findings.push(finding('medium', 'gh-blog', 'The GitHub profile does not link to khaneilcampbell.com', 'Its website field says "' + (u.blog || 'nothing') + '".'));
    if (!u.bio) findings.push(finding('low', 'gh-bio', 'The GitHub profile has no bio', 'One line matching the site headline helps recruiters who land there first.'));
    if (p) {
      facts.site = { name: p.name || null, jobTitle: p.jobTitle || null, sameAs: [].concat(p.sameAs || []) };
      if (u.name && p.name && u.name.trim().toLowerCase() !== String(p.name).trim().toLowerCase()) findings.push(finding('medium', 'name', 'Name differs between the site and GitHub', 'Site: "' + p.name + '", GitHub: "' + u.name + '".'));
      if (![].concat(p.sameAs || []).some((s) => String(s).toLowerCase().replace(/\/$/, '') === 'https://github.com/' + OWNER)) findings.push(finding('medium', 'sameas-gh', 'The site\'s Person data does not list the GitHub profile in sameAs', 'Search engines use sameAs to tie the profiles together.'));
      if (u.bio && p.jobTitle) {
        const shared = String(p.jobTitle).toLowerCase().split(/\W+/).filter((w) => w.length > 2 && String(u.bio).toLowerCase().includes(w));
        if (!shared.length) findings.push(finding('low', 'headline', 'The GitHub bio and the site jobTitle share no words', 'Bio: "' + u.bio + '"; jobTitle: "' + p.jobTitle + '".'));
      }
    } else if (homeHtml != null) findings.push(finding('high', 'no-person', 'The home page has no Person structured data', 'Nothing to compare the profiles against.'));
  } else gaps.push(user.why);
  if (homeHtml != null) {
    if (!meta(homeHtml, 'og:image')) findings.push(finding('medium', 'og-image', 'No og:image on the home page', 'Links shared on LinkedIn show no preview picture.'));
    if (!meta(homeHtml, 'og:title') || !meta(homeHtml, 'og:description')) findings.push(finding('low', 'og-text', 'og:title or og:description missing', 'Link previews fall back to guesses.'));
  }
  const fs = sorted(findings);
  return { findings: fs, gaps, facts, summary: summarize('Brand consistency', fs, gaps) };
}

// ---- NINA-010 Weekly Executive Intelligence Report (weekly) ----------------------------------------------

const REPORTED = [
  ['website-reliability', 'NINA-001 Website reliability', 2],
  ['engineering-operations', 'NINA-002 Engineering operations', 2],
  ['portfolio-sync', 'NINA-004 Portfolio sync', 8],
  ['career-alignment', 'NINA-005 Career alignment', 8],
  ['website-experience', 'NINA-008 Website experience', 8],
  ['brand-consistency', 'NINA-009 Brand consistency', 8],
];

/** libraryRes: GET /api/hooks/library?agent=site-builder. Builds the week's Markdown from the latest runs. */
function weeklyReport(libraryRes, nowMs, weekKey) {
  const lib = bodyOf(libraryRes, 'Output Library');
  const outputs = lib.ok && lib.body && Array.isArray(lib.body.outputs) ? lib.body.outputs : null;
  const lines = ['# Nina · website week ' + weekKey, '', 'Plain-code summary of the latest run of each of Nina\'s jobs. Nothing here was changed on the site; every fix goes through a pull request Khaneil merges.', ''];
  const status = [];
  if (!outputs) {
    lines.push('The Output Library could not be read (' + (lib.why || 'unreadable answer') + '), so there is nothing to report this week.');
    return { markdown: lines.join('\n'), summary: 'Weekly report: the Output Library could not be read.', findings: [], gaps: [lib.why || 'Output Library unreadable'], facts: {} };
  }
  lines.push('| Job | Last run | State | Summary |', '| --- | --- | --- | --- |');
  for (const [task, label, maxDays] of REPORTED) {
    const o = outputs.find((x) => x.outputKey === AGENT + ':' + task);
    if (!o) { lines.push('| ' + label + ' | none | Not run yet | Its workflow is a draft or has not run. |'); status.push('missing'); continue; }
    const at = (o.latest && (o.latest.createdAt || o.latest.producedAt)) || o.updatedAt;
    const age = at ? days(at, nowMs) : null;
    const stale = age == null || age > maxDays;
    status.push(stale ? 'stale' : 'fresh');
    const sum = String((o.latest && o.latest.summary) || '').replace(/\|/g, '/').replace(/\s+/g, ' ').slice(0, 300);
    lines.push('| ' + label + ' | ' + (at ? String(at).slice(0, 10) : 'unknown') + ' | ' + (stale ? 'Stale' : 'Current') + ' | ' + (sum || 'No summary') + ' |');
  }
  const fresh = status.filter((s) => s === 'fresh').length;
  lines.push('', '**Not covered by design:** visitor analytics (no tracking on the site, Khaneil\'s decision 2026-12-04); search data until Search Console is connected; LinkedIn beyond an export Khaneil supplies.');
  return { markdown: lines.join('\n'), summary: 'Weekly report ' + weekKey + ': ' + fresh + ' of ' + REPORTED.length + ' jobs current, ' + status.filter((s) => s === 'stale').length + ' stale, ' + status.filter((s) => s === 'missing').length + ' not run yet.', findings: [], gaps: [], facts: { fresh } };
}

/** ISO week like 2026-W49, matching ninaTaskKey in src/nina/knowledge.ts. */
function isoWeek(nowMs) {
  const d = new Date(nowMs);
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  const wk = Math.ceil(((t - Date.UTC(y, 0, 1)) / DAY_MS + 1) / 7);
  return y + '-W' + String(wk).padStart(2, '0');
}

// @export-start
module.exports = { JOBS, SITE, TARGET_ROLE, ROLE_REQUIREMENTS, requirementTerms, shownOnSite, requirementsFromLibrary, DAY_MS, bodyOf, text, gate, fingerprint, runRecord, sitemapUrls, person, pageChecks, engineeringOps, portfolioSync, careerAlignment, websiteExperience, brandConsistency, weeklyReport, isoWeek };
// @export-end
