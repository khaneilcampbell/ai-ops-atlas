// Career Opportunity Research & Resume Studio: the plain-code engine behind the n8n workflow
// "Career · Opportunity Research & Resume Studio". It is pasted into the workflow's Code nodes by
// ops/career-studio/build-n8n.mjs, so it must stay self-contained (no require, no multi-line strings).
//
// Stage 1 to 6 of the studio: validate the profile inputs, normalize the candidate profile from the
// supplied sources only, read the job links Khaneil supplied (or found in pasted job-alert emails),
// check each listing is open, deduplicate, score with documented weights, and build the ranked XLSX,
// an ATS-friendly master resume reference PDF and their source data for the Atlas Output Library.
// It never invents facts or listings, never logs in anywhere, never applies or messages anyone.
// Tailored resumes (stage 7) need a selected job first: see canTailor().

const STUDIO = 'career-opportunity-studio';
const OWNER = STUDIO;
const LIBRARY_BUILDING = 'knowledge-repository';
const SCHEMA = { input: 'atlas/career-input-v1', profile: 'atlas/career-profile-v1', job: 'atlas/career-job-v1', score: 'atlas/career-score-v1', resume: 'atlas/career-resume-v1', run: 'atlas/career-run-v1', selection: 'atlas/career-selection-v1' };
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const LIMITS = { maxShortlist: 10, maxUrls: 25, minScore: 40, maxPageChars: 2000000, maxDescription: 20000 };
const REVIEW = 'Review required';

/** Scoring weights (points out of 100). A part with nothing to judge (salary not listed) is left out and the rest scaled to 100. */
const WEIGHTS = [
  { key: 'experience', label: 'Core responsibility and experience fit', max: 30 },
  { key: 'skills', label: 'Skills and tools match', max: 20 },
  { key: 'ai', label: 'AI / automation relevance', max: 20 },
  { key: 'seniority', label: 'Seniority and career growth fit', max: 10 },
  { key: 'location', label: 'Location and work-mode fit', max: 10 },
  { key: 'salary', label: 'Salary fit, when disclosed', max: 10 },
];

/** Starting career themes. Each is checked against the supplied profile; Khaneil can replace them in the form. */
const DEFAULT_THEMES = [
  { id: 'itsm', label: 'IT service management and technical support', terms: ['service desk', 'help desk', 'helpdesk', 'itsm', 'itil', 'servicenow', 'technical support', 'it support', 'desktop support', 'incident management'] },
  { id: 'ai-solutions', label: 'AI solutions engineering and AI operations', terms: ['ai solutions', 'ai operations', 'aiops', 'ai engineer', 'llm', 'generative ai', 'machine learning', 'solutions engineer', 'artificial intelligence'] },
  { id: 'automation', label: 'AI workflow automation, orchestration and implementation', terms: ['workflow automation', 'automation', 'orchestration', 'n8n', 'zapier', 'integration', 'implementation', 'crewai', 'ai agents'] },
  { id: 'deployment', label: 'Deployment strategist / forward-deployed engineering', terms: ['forward deployed', 'forward-deployed', 'deployment strategist', 'deployment engineer', 'customer engineer', 'implementation engineer', 'solutions architect'] },
  { id: 'security', label: 'Security and systems (Security+, Splunk detection lab)', terms: ['security+', 'splunk', 'siem', 'soc analyst', 'security operations', 'detection', 'brute force', 'systems administrator', 'active directory', 'cybersecurity'] },
  { id: 'projects', label: 'n8n, CrewAI, Claude and AI Ops Atlas project work', terms: ['n8n', 'crewai', 'claude', 'ai ops atlas', 'anthropic'] },
];

/** Tools and skills recognised in job descriptions. A job skill counts as matched only when the profile names it. */
const TOOLS = ['servicenow', 'jira', 'confluence', 'zendesk', 'freshservice', 'splunk', 'siem', 'n8n', 'crewai', 'claude', 'openai', 'langchain', 'python', 'javascript', 'typescript', 'react', 'node.js', 'sql', 'aws', 'azure', 'gcp', 'active directory', 'entra id', 'okta', 'intune', 'jamf', 'microsoft 365', 'office 365', 'google workspace', 'zapier', 'make.com', 'docker', 'kubernetes', 'git', 'github', 'powershell', 'bash', 'linux', 'windows server', 'macos', 'salesforce', 'tableau', 'power bi', 'excel', 'terraform', 'rest api', 'apis', 'itil', 'networking', 'tcp/ip', 'dns', 'vpn', 'security+', 'comptia', 'prompt engineering', 'rag', 'vector database', 'tauri', 'cloudflare'];
const AI_TERMS = ['ai', 'artificial intelligence', 'llm', 'large language model', 'generative', 'genai', 'machine learning', 'automation', 'automate', 'workflow', 'agent', 'agentic', 'orchestration', 'n8n', 'prompt', 'rag', 'claude', 'openai', 'copilot', 'chatbot'];
const DEFAULT_AREAS = ['new york', 'nyc', 'manhattan', 'brooklyn', 'queens', 'bronx', 'staten island', 'westchester', 'white plains', 'yonkers', 'new rochelle', 'mount vernon', 'tarrytown', 'rye', 'harrison', 'purchase', 'scarsdale', 'stamford', 'jersey city', 'hoboken', 'newark'];
const CLOSED_MARKERS = /no longer accepting applications|this job is no longer available|job is no longer open|position has been filled|this position is closed|job (posting )?(has )?expired|posting has closed|no longer available/i;
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };

// ---------------------------------------------------------------- small helpers

const str = (v) => (v == null ? '' : String(v)).trim();
const low = (v) => str(v).toLowerCase();
const uniq = (xs) => [...new Set(xs)];
const lines = (s) => str(s).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
const listOf = (s) => uniq(str(s).split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean));
const num = (v) => { const n = Number(String(v == null ? '' : v).replace(/[$,\s]/g, '').replace(/k$/i, '000')); return Number.isFinite(n) && String(v).trim() !== '' ? n : null; };
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Whole-word (or whole-phrase) match, so "ai" doesn't match "maintain". */
function hasTerm(text, term) { return new RegExp('(^|[^a-z0-9+])' + esc(term.toLowerCase()) + '($|[^a-z0-9+])').test(text); }
function termsIn(text, terms) { const t = ' ' + low(text) + ' '; return terms.filter((x) => hasTerm(t, x)); }
/** FNV-1a, twice with different seeds: a short, stable id (not for security). */
function hash16(s) {
  let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193) >>> 0; b = Math.imul(b ^ c, 0x01000193 + 2) >>> 0; }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}
function stableJson(v) { if (Array.isArray(v)) return '[' + v.map(stableJson).join(',') + ']'; if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + stableJson(v[k])).join(',') + '}'; return JSON.stringify(v == null ? null : v); }
function nyDate(ms) { return new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }); }
const ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function decodeEntities(s) { return str(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => (e[0] === '#' ? String.fromCharCode(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e.toLowerCase()] ?? m)); }
function stripHtml(s) { return decodeEntities(str(s).replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/p>|<\/li>|<\/h\d>/gi, '\n').replace(/<[^>]+>/g, ' ')).replace(/[ \t]+/g, ' ').replace(/\n\s*/g, '\n').trim(); }

/** "Mar 2021", "03/2021", "2021", "Present" -> a sortable month number, or null when it can't be read. */
function monthIndex(s) {
  const t = low(s);
  if (!t) return null;
  if (/present|current|now/.test(t)) return 'present';
  let m = /([a-z]{3,9})\.?\s+(\d{4})/.exec(t);
  if (m && MONTHS[m[1].slice(0, 4)] || m && MONTHS[m[1].slice(0, 3)]) return Number(m[2]) * 12 + (MONTHS[m[1].slice(0, 4)] || MONTHS[m[1].slice(0, 3)]) - 1;
  m = /(\d{1,2})\/(\d{4})/.exec(t);
  if (m) return Number(m[2]) * 12 + Number(m[1]) - 1;
  m = /(\d{4})-(\d{2})/.exec(t);
  if (m) return Number(m[1]) * 12 + Number(m[2]) - 1;
  m = /\b(19|20)\d{2}\b/.exec(t);
  return m ? Number(m[0]) * 12 : null;
}
const DATE_TOKEN = '(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?\\s+\\d{4}|\\d{1,2}\\/\\d{4}|\\d{4})';
const RANGE = new RegExp('(' + DATE_TOKEN + ')\\s*(?:-|–|—|to)\\s*(' + DATE_TOKEN + '|present|current)', 'i');

/** The profile's own words, for matching (never for writing). */
function profileText(p) { return [p.headline, p.summary, ...p.roles.flatMap((r) => [r.title, r.company, ...r.bullets]), ...p.skills.map((s) => s.name), ...p.certifications.map((c) => c.name), ...p.projects.flatMap((x) => [x.name, x.description]), ...p.accomplishments.map((a) => a.text)].filter(Boolean).join('\n'); }

// ---------------------------------------------------------------- 0. Inputs
// @profile-start

const WORK_MODES = ['hybrid', 'remote', 'onsite'];

/**
 * The validated profile input. Problems stop the run; warnings are shown with the results.
 * raw: { profileText, resumeText, resumeFile, linkedinFiles: [{ name, text }], linkedinUrl, location, radiusMiles,
 *        workModes, salaryFloor, salaryTargetMin, salaryTargetMax, roleFamilies, exclusions, jobLinks, alertEmails, includeUnverified }
 */
function validateInputs(raw) {
  raw = raw || {};
  const problems = [], warnings = [];
  const files = (Array.isArray(raw.linkedinFiles) ? raw.linkedinFiles : []).filter((f) => f && str(f.text));
  const hasProfile = Boolean(str(raw.profileText) || str(raw.resumeText) || files.length);
  if (!hasProfile) problems.push({ code: 'no-profile', detail: 'Add a LinkedIn profile export, your resume, or paste your profile text. A profile URL alone is not read.' });
  let linkedinUrl = str(raw.linkedinUrl) || null;
  if (linkedinUrl && !/^https:\/\/([a-z]+\.)?linkedin\.com\/in\/[^\s]+$/i.test(linkedinUrl)) { warnings.push('The LinkedIn URL is not a linkedin.com/in/ profile link, so it was left out.'); linkedinUrl = null; }
  if (linkedinUrl) warnings.push('The LinkedIn profile URL is kept as a reference only. Atlas does not open LinkedIn pages that need a login.');
  const modesRaw = Array.isArray(raw.workModes) ? raw.workModes : listOf(raw.workModes);
  let workModes = uniq(modesRaw.map((m) => low(m).replace(/[^a-z]/g, '')).map((m) => (m === 'onsite' || m === 'inoffice' || m === 'office' ? 'onsite' : m)).filter((m) => WORK_MODES.includes(m)));
  if (!workModes.length) { workModes = ['hybrid', 'remote']; warnings.push('No work mode chosen, so hybrid (preferred) and U.S. remote were used.'); }
  const location = str(raw.location) || 'New York City / Westchester, NY';
  if (!str(raw.location)) warnings.push('No target location given, so the NYC / Westchester area was used.');
  let radiusMiles = num(raw.radiusMiles);
  if (raw.radiusMiles != null && str(raw.radiusMiles) && (radiusMiles == null || radiusMiles <= 0)) { warnings.push('The commute radius is not a positive number, so 30 miles was used.'); radiusMiles = null; }
  const floor = num(raw.salaryFloor), tMin = num(raw.salaryTargetMin), tMax = num(raw.salaryTargetMax);
  if (floor != null && tMax != null && floor > tMax) warnings.push('The salary floor is above the target maximum; check the salary inputs.');
  if (tMin != null && tMax != null && tMin > tMax) problems.push({ code: 'salary-range', detail: 'The target salary minimum is above the maximum.' });
  const families = parseFamilies(raw.roleFamilies);
  const exclusions = listOf(raw.exclusions).map(low);
  const jobUrls = collectJobUrls(raw.jobLinks, raw.alertEmails);
  if (jobUrls.urls.length > LIMITS.maxUrls) warnings.push('Only the first ' + LIMITS.maxUrls + ' job links were checked (' + jobUrls.urls.length + ' found).');
  if (!jobUrls.urls.length) problems.push({ code: 'no-jobs', detail: 'No job links found. Paste public job links or a LinkedIn job-alert email; Atlas has no approved job-search connector and does not search LinkedIn for you.' });
  const areas = areaTerms(location);
  return {
    ok: problems.length === 0,
    problems, warnings,
    prefs: { location, radiusMiles: radiusMiles || 30, areas, workModes, salaryFloor: floor, salaryTargetMin: tMin, salaryTargetMax: tMax, families, exclusions, includeUnverified: raw.includeUnverified === true || /^(yes|true|on|1)$/i.test(str(raw.includeUnverified)), linkedinUrl },
    jobs: { urls: jobUrls.urls.slice(0, LIMITS.maxUrls), fromEmail: jobUrls.fromEmail },
    sources: { linkedinFiles: files.map((f) => str(f.name)), resume: str(raw.resumeText) ? (str(raw.resumeFile) || 'Resume') : null, profileText: Boolean(str(raw.profileText)) },
  };
}

/** Commute radius can't be measured without a map service, so the area is a list of place names. */
function areaTerms(location) {
  const t = low(location);
  const own = t.split(/[\/,;]| or /).map((x) => x.replace(/\b(ny|nj|ct|area|metro|city)\b/g, '').trim()).filter((x) => x.length > 2);
  return uniq((/new york|nyc|westchester/.test(t) ? DEFAULT_AREAS : []).concat(own));
}

/** "Label: term, term" per line, or a plain label that matches a starting theme. Blank means the starting themes. */
function parseFamilies(text) {
  const rows = lines(text);
  if (!rows.length) return DEFAULT_THEMES.map((t) => ({ ...t, edited: false }));
  return rows.map((r, i) => {
    const [label, rest] = r.split(/:(.*)/s);
    const known = DEFAULT_THEMES.find((t) => low(t.label).startsWith(low(label)) || t.id === low(label));
    const terms = rest ? listOf(rest).map(low) : known ? known.terms : [low(label)];
    return { id: known ? known.id : 'family-' + (i + 1), label: str(label), terms, edited: true };
  });
}

// ---------------------------------------------------------------- 1. Profile

/** RFC 4180-ish CSV. */
function parseCsv(text) {
  const rows = []; let row = [], cur = '', q = false;
  const s = str(text).replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"' && s[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

/** Rows of one LinkedIn export CSV as objects, found by a column it must have (LinkedIn puts notes above some headers). */
function csvObjects(text, mustHave) {
  const rows = parseCsv(text);
  const h = rows.findIndex((r) => r.map((x) => x.trim()).includes(mustHave));
  if (h < 0) return [];
  const head = rows[h].map((x) => x.trim());
  return rows.slice(h + 1).map((r) => Object.fromEntries(head.map((k, i) => [k, str(r[i])])));
}

/** A LinkedIn data export: Profile, Positions, Skills, Certifications, Education and Projects. Only what a resume needs is kept. */
function parseLinkedInExport(files) {
  const out = { name: null, headline: null, summary: null, location: null, roles: [], skills: [], certifications: [], education: [], projects: [] };
  for (const f of files || []) {
    const n = low(f.name).replace(/^.*\//, ''), src = 'LinkedIn export: ' + str(f.name).replace(/^.*\//, '');
    if (n.startsWith('profile')) { const p = csvObjects(f.text, 'First Name')[0]; if (p) { out.name = str((p['First Name'] || '') + ' ' + (p['Last Name'] || '')) || null; out.headline = p.Headline || null; out.summary = p.Summary || null; out.location = p['Geo Location'] || null; out.nameSource = src; } }
    else if (n.startsWith('positions')) for (const p of csvObjects(f.text, 'Company Name')) out.roles.push({ title: p.Title, company: p['Company Name'], location: p.Location || null, start: p['Started On'] || null, end: p['Finished On'] || null, current: !p['Finished On'], bullets: lines(p.Description).map((b) => b.replace(/^[•\-*]\s*/, '')), source: src, quote: [p.Title, p['Company Name'], p['Started On'], p['Finished On'] || 'Present'].filter(Boolean).join(' | ') });
    else if (n.startsWith('skills')) for (const p of csvObjects(f.text, 'Name')) out.skills.push({ name: p.Name, source: src });
    else if (n.startsWith('certifications')) for (const p of csvObjects(f.text, 'Name')) out.certifications.push({ name: p.Name, authority: p.Authority || null, date: p['Started On'] || null, source: src, quote: [p.Name, p.Authority, p['Started On']].filter(Boolean).join(' | ') });
    else if (n.startsWith('education')) for (const p of csvObjects(f.text, 'School Name')) out.education.push({ school: p['School Name'], degree: p['Degree Name'] || null, start: p['Start Date'] || null, end: p['End Date'] || null, source: src, quote: [p['School Name'], p['Degree Name'], p['Start Date'], p['End Date']].filter(Boolean).join(' | ') });
    else if (n.startsWith('projects')) for (const p of csvObjects(f.text, 'Title')) out.projects.push({ name: p.Title, description: p.Description || null, url: p.Url || null, start: p['Started On'] || null, end: p['Finished On'] || null, source: src });
  }
  return out;
}

const SECTION = /^(professional summary|summary|profile|about|(?:professional |work |relevant )?experience|employment(?: history)?|(?:technical |core )?skills|technologies|certifications?(?: (?:and|&) licenses)?|licenses|education|projects|selected projects|key projects)\s*:?$/i;
function sectionOf(h) {
  const t = low(h);
  if (/summary|profile|about/.test(t)) return 'summary';
  if (/experience|employment/.test(t)) return 'experience';
  if (/skill|technolog/.test(t)) return 'skills';
  if (/certif|licens/.test(t)) return 'certifications';
  if (/education/.test(t)) return 'education';
  return 'projects';
}

/** Plain resume text with the usual headings. Anything it can't split cleanly is flagged, never guessed. */
function parseResumeText(text, sourceName) {
  const src = 'Resume: ' + (sourceName || 'text');
  const out = { name: null, contact: {}, summary: null, roles: [], skills: [], certifications: [], education: [], projects: [], ambiguous: [] };
  const all = lines(text);
  const email = /[\w.+-]+@[\w-]+\.[\w.-]+/.exec(text || ''); if (email) out.contact.email = email[0];
  const phone = /(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/.exec(text || ''); if (phone) out.contact.phone = phone[0].trim();
  const li = /https?:\/\/(www\.)?linkedin\.com\/in\/[^\s|,]+/i.exec(text || ''); if (li) out.contact.linkedin = li[0];
  if (all[0] && /^[A-Za-z][A-Za-z.'-]+(\s+[A-Za-z][A-Za-z.'-]+){1,3}$/.test(all[0]) && !SECTION.test(all[0])) out.name = all[0];
  let section = null, role = null; const summary = [];
  for (const l of all) {
    if (SECTION.test(l) && l.length < 40) { section = sectionOf(l); role = null; continue; }
    if (!section) continue;
    const bullet = /^[•\-*▪◦]\s*/.test(l), body = l.replace(/^[•\-*▪◦]\s*/, '');
    if (section === 'summary') summary.push(body);
    else if (section === 'experience') {
      const m = RANGE.exec(l);
      if (m && !bullet) {
        const head = l.replace(m[0], '').replace(/[|,–—-]+\s*$/, '').replace(/^\s*[|,–—-]+/, '').trim();
        const sep = [/\s+\|\s+/, /\s+[—–]\s+/, /\s+-\s+/, /\s+at\s+/, /,\s+/].find((r) => r.test(head));
        const parts = (sep ? head.split(sep) : [head]).map((x) => x.trim()).filter(Boolean);
        role = { title: parts[0] || null, company: parts[1] || null, location: parts[2] || null, start: m[1], end: /present|current/i.test(m[2]) ? 'Present' : m[2], current: /present|current/i.test(m[2]), bullets: [], source: src, quote: l };
        if (parts.length < 2) out.ambiguous.push({ field: 'experience', detail: 'Could not tell the job title from the employer in: "' + l + '"' });
        out.roles.push(role);
      } else if (role && bullet) role.bullets.push(body);
      else if (role && !role.company && !bullet) { role.company = body; role.quote += ' / ' + body; out.ambiguous = out.ambiguous.filter((a) => !a.detail.includes(role.quote.split(' / ')[0])); }
    } else if (section === 'skills') for (const s of body.replace(/^[^:]{1,30}:\s*/, '').split(/[,;|•]+/)) { const n = s.trim(); if (n && n.length < 60) out.skills.push({ name: n, source: src }); }
    else if (section === 'certifications') out.certifications.push({ name: body, authority: null, date: (/\b(19|20)\d{2}\b/.exec(body) || [null])[0], source: src, quote: l });
    else if (section === 'education') { if (bullet && out.education.length) out.education[out.education.length - 1].notes = body; else out.education.push({ school: body.split(/\s+[|–—-]\s+|,\s+/)[0], degree: body.split(/\s+[|–—-]\s+|,\s+/)[1] || null, start: null, end: (/\b(19|20)\d{2}\b(?!.*\b(19|20)\d{2}\b)/.exec(body) || [null])[0], source: src, quote: l }); }
    else if (section === 'projects') { if (bullet && out.projects.length) { const p = out.projects[out.projects.length - 1]; p.description = p.description ? p.description + ' ' + body : body; } else out.projects.push({ name: body.split(/\s+[|–—-]\s+|:\s+/)[0], description: body.split(/\s+[|–—-]\s+|:\s+/).slice(1).join(' - ') || null, url: null, source: src }); }
  }
  out.summary = summary.join(' ') || null;
  return out;
}

const normCo = (s) => low(s).replace(/[,.]|\b(inc|llc|ltd|corp|corporation|co|company)\b/g, '').replace(/\s+/g, ' ').trim();

/**
 * One candidate profile from the supplied sources (LinkedIn export, resume, pasted text and confirmed rows of the
 * existing career_verified_facts table). Exact strings are kept; missing and conflicting facts are flagged.
 */
function normalizeProfile(raw, nowMs) {
  const li = parseLinkedInExport(raw.linkedinFiles);
  const resume = str(raw.resumeText) ? parseResumeText(raw.resumeText, raw.resumeFile) : null;
  const pasted = str(raw.profileText) ? parseResumeText(raw.profileText, 'pasted profile text') : null;
  const sources = [resume, pasted].filter(Boolean);
  const review = [];
  // Roles: resume first (Khaneil's own wording), then the export and pasted text; same employer + title is one role.
  const roles = [];
  for (const r of [...(resume ? resume.roles : []), ...li.roles, ...(pasted ? pasted.roles : [])]) {
    if (!str(r.title) && !str(r.company)) continue;
    const same = roles.find((x) => normCo(x.company) && normCo(x.company) === normCo(r.company));
    if (same) {
      if (low(same.title) !== low(r.title) && str(r.title) && str(same.title)) review.push({ field: 'experience', kind: 'conflict', detail: 'Title at ' + same.company + ' differs: "' + same.title + '" (' + same.source + ') vs "' + r.title + '" (' + r.source + ')' });
      const a = [monthIndex(same.start), monthIndex(same.end || 'present')], b = [monthIndex(r.start), monthIndex(r.end || 'present')];
      if (a[0] != null && b[0] != null && (a[0] !== b[0] || a[1] !== b[1])) review.push({ field: 'experience', kind: 'conflict', detail: 'Dates at ' + same.company + ' differ: ' + (same.start || '?') + ' to ' + (same.end || 'Present') + ' (' + same.source + ') vs ' + (r.start || '?') + ' to ' + (r.end || 'Present') + ' (' + r.source + ')' });
      if (!same.bullets.length && r.bullets.length) same.bullets = r.bullets.slice();
      if (low(same.title) === low(r.title)) continue;
      continue;
    }
    roles.push({ title: str(r.title) || null, company: str(r.company) || null, location: r.location || null, start: r.start || null, end: r.current ? 'Present' : r.end || null, current: Boolean(r.current), bullets: r.bullets.slice(), source: r.source, quote: r.quote });
  }
  for (const r of roles) {
    if (!r.title) review.push({ field: 'experience', kind: 'missing', detail: 'Job title missing for ' + (r.company || 'a role') });
    if (!r.company) review.push({ field: 'experience', kind: 'missing', detail: 'Employer missing for ' + (r.title || 'a role') });
    if (!r.start) review.push({ field: 'experience', kind: 'missing', detail: 'Start date missing for ' + (r.title || '?') + ' at ' + (r.company || '?') });
  }
  for (const s of sources) for (const a of s.ambiguous) review.push({ field: a.field, kind: 'ambiguous', detail: a.detail });
  roles.sort((a, b) => sortKey(b.end, b.current) - sortKey(a.end, a.current) || (monthIndex(b.start) || 0) - (monthIndex(a.start) || 0));
  const skills = []; const seenSkill = new Set();
  for (const s of [...(resume ? resume.skills : []), ...li.skills, ...(pasted ? pasted.skills : [])]) { const k = low(s.name); if (k && !seenSkill.has(k)) { seenSkill.add(k); skills.push(s); } }
  const dedupe = (xs, key) => { const seen = new Set(); return xs.filter((x) => { const k = key(x); if (!k || seen.has(k)) return false; seen.add(k); return true; }); };
  const certifications = dedupe([...(resume ? resume.certifications : []), ...li.certifications, ...(pasted ? pasted.certifications : [])], (c) => low(c.name).replace(/\b(19|20)\d{2}\b/g, '').replace(/[^a-z0-9+]/g, ''));
  const education = dedupe([...(resume ? resume.education : []), ...li.education, ...(pasted ? pasted.education : [])], (e) => low(e.school));
  const projects = dedupe([...(resume ? resume.projects : []), ...li.projects, ...(pasted ? pasted.projects : [])], (p) => low(p.name));
  const facts = Array.isArray(raw.verifiedFacts) ? raw.verifiedFacts : [];
  const accomplishments = facts.filter((f) => f && f.confirmed === true && str(f.claim)).map((f) => ({ text: str(f.claim), project: str(f.project) || null, source: 'career_verified_facts:' + str(f.fact_id), factId: str(f.fact_id) }));
  const unconfirmed = facts.filter((f) => f && f.confirmed !== true).length;
  const name = (resume && resume.name) || li.name || (pasted && pasted.name) || null;
  if (resume && li.name && resume.name && low(resume.name) !== low(li.name)) review.push({ field: 'name', kind: 'conflict', detail: 'Name differs: "' + resume.name + '" (resume) vs "' + li.name + '" (LinkedIn export)' });
  const contact = Object.assign({}, pasted ? pasted.contact : {}, resume ? resume.contact : {});
  if (!name) review.push({ field: 'name', kind: 'missing', detail: 'Name not found in the supplied sources' });
  if (!contact.email) review.push({ field: 'contact', kind: 'missing', detail: 'No email address found for the resume header' });
  if (!roles.length) review.push({ field: 'experience', kind: 'missing', detail: 'No work experience could be read' });
  if (!skills.length) review.push({ field: 'skills', kind: 'missing', detail: 'No skills section found' });
  if (!education.length) review.push({ field: 'education', kind: 'missing', detail: 'No education found' });
  const summary = (resume && resume.summary) || li.summary || (pasted && pasted.summary) || null;
  const profile = {
    schema: SCHEMA.profile,
    builtAt: new Date(nowMs).toISOString(),
    name, headline: li.headline || null, contact, location: li.location || null, summary,
    roles, skills, certifications, education, projects, accomplishments,
    sources: [...(li.roles.length || li.skills.length || li.name ? [{ kind: 'linkedin-export', files: (raw.linkedinFiles || []).map((f) => str(f.name)) }] : []), ...(resume ? [{ kind: 'resume', name: str(raw.resumeFile) || 'Resume text' }] : []), ...(pasted ? [{ kind: 'profile-text' }] : []), ...(accomplishments.length ? [{ kind: 'career_verified_facts', confirmed: accomplishments.length, ignoredUnconfirmed: unconfirmed }] : [])],
    review,
    yearsExperience: yearsOf(roles, nowMs),
  };
  profile.themes = verifyThemes(profile, raw.families || DEFAULT_THEMES);
  return profile;
}
function sortKey(end, current) { if (current) return 1e9; const m = monthIndex(end); return m === 'present' ? 1e9 : m || 0; }
function yearsOf(roles, nowMs) {
  const d = new Date(nowMs), now = d.getUTCFullYear() * 12 + d.getUTCMonth();
  const starts = roles.map((r) => monthIndex(r.start)).filter((m) => typeof m === 'number');
  return starts.length ? Math.max(0, Math.round((now - Math.min(...starts)) / 12)) : null;
}
/** Which themes the profile actually backs up. A theme with no evidence stays "not found" for Khaneil to edit. */
function verifyThemes(p, families) {
  const text = profileText(p);
  return families.map((f) => { const hits = termsIn(text, f.terms); return { id: f.id, label: f.label, status: hits.length ? 'supported' : 'not-found', evidence: hits.slice(0, 6) }; });
}

// @profile-end
// ---------------------------------------------------------------- 2. Jobs

const TRACKING = /^(utm_[a-z]+|trk|trkinfo|refid|trackingid|lipi|midtoken|midsig|eid|otptoken|ssid|src|source|ref|gh_src|lever-source|alertaction|savedsearchid|geoid|origin)$/i;
/** One canonical form per listing URL: https, lowercase host, no tracking parameters or fragment. */
function canonicalUrl(u) {
  let url;
  try { url = new URL(str(u)); } catch (e) { return null; }
  if (!/^https?:$/.test(url.protocol)) return null;
  url.protocol = 'https:'; url.hash = ''; url.hostname = url.hostname.toLowerCase();
  const li = /linkedin\.com$/.test(url.hostname) && /\/(?:comm\/)?jobs\/view\/(?:[^/]*-)?(\d+)/.exec(url.pathname);
  if (li) return 'https://www.linkedin.com/jobs/view/' + li[1] + '/';
  const keep = [...url.searchParams.entries()].filter(([k]) => !TRACKING.test(k)).sort(([a], [b]) => a.localeCompare(b));
  url.search = keep.length ? '?' + keep.map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&') : '';
  return url.toString().replace(/\/$/, '');
}
const JOB_LINK = /linkedin\.com\/(comm\/)?jobs\/view\/|greenhouse\.io|lever\.co|ashbyhq\.com|myworkdayjobs\.com|smartrecruiters\.com|icims\.com|workable\.com|indeed\.com\/(viewjob|rc\/clk)|jobvite\.com|bamboohr\.com\/careers|\/careers?\/|\/jobs?\//i;
/** Links Khaneil pasted are all kept; links in a pasted alert email only when they look like a job posting (not unsubscribe or settings links). */
function collectJobUrls(linksText, emailText) {
  const find = (t) => (str(t).match(/https?:\/\/[^\s<>"')\]]+/g) || []).map((u) => u.replace(/[.,;]+$/, ''));
  const urls = [], fromEmail = [];
  for (const u of find(linksText)) { const c = canonicalUrl(u); if (c && !urls.includes(c)) urls.push(c); }
  for (const u of find(emailText)) { if (!JOB_LINK.test(u) || /unsubscribe|settings|preferences|help\//i.test(u)) continue; const c = canonicalUrl(u); if (c && !urls.includes(c)) { urls.push(c); fromEmail.push(c); } }
  return { urls, fromEmail };
}

// @files-start
function jsonLdBlocks(html) {
  const out = [], re = /<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi; let m;
  while ((m = re.exec(html))) { try { out.push(JSON.parse(m[1].trim())); } catch (e) { /* a broken block is skipped */ } }
  return out;
}
function findPosting(v) {
  if (!v || typeof v !== 'object') return null;
  if (Array.isArray(v)) { for (const x of v) { const f = findPosting(x); if (f) return f; } return null; }
  const t = v['@type']; if (t === 'JobPosting' || (Array.isArray(t) && t.includes('JobPosting'))) return v;
  return findPosting(v['@graph']);
}
const asText = (v) => (v && typeof v === 'object' ? str(v.name || v.value || '') : str(v));
function placeOf(loc) {
  const a = (Array.isArray(loc) ? loc[0] : loc) || {}; const ad = a.address || {};
  if (typeof ad === 'string') return ad;
  return [ad.addressLocality, ad.addressRegion, ad.addressCountry && asText(ad.addressCountry)].filter(Boolean).join(', ') || null;
}
const UNIT = { HOUR: 2080, DAY: 260, WEEK: 52, MONTH: 12, YEAR: 1 };
function salaryOf(posting, text) {
  const b = posting && posting.baseSalary;
  if (b && typeof b === 'object') {
    const v = b.value && typeof b.value === 'object' ? b.value : { value: b.value };
    const unit = str(v.unitText || b.unitText || 'YEAR').toUpperCase(), k = UNIT[unit] || 1;
    const min = num(v.minValue != null ? v.minValue : v.value), max = num(v.maxValue != null ? v.maxValue : v.value);
    if (min != null || max != null) return { min: min != null ? min * k : null, max: max != null ? max * k : null, currency: str(b.currency) || 'USD', unit, text: [min, max].filter((x) => x != null).map((x) => '$' + Math.round(x).toLocaleString('en-US')).join(' - ') + (unit !== 'YEAR' ? ' per ' + unit.toLowerCase() : ''), annualized: unit !== 'YEAR' };
  }
  const m = /\$\s?(\d{2,3}(?:,\d{3})+|\d{2,3}k)\s*(?:-|–|to)\s*\$?\s?(\d{2,3}(?:,\d{3})+|\d{2,3}k)/i.exec(text || '');
  if (m) { const min = num(m[1]), max = num(m[2]); if (min > 1000 && max >= min) return { min, max, currency: 'USD', unit: 'YEAR', text: m[0].trim(), annualized: false }; }
  return null;
}
function workModeOf(posting, title, location, text) {
  const t = low([title, location, (text || '').slice(0, 4000)].join(' '));
  if (/\bhybrid\b/.test(t)) return 'hybrid';
  if (posting && /telecommute/i.test(str(posting.jobLocationType))) return 'remote';
  if (/\bremote\b/.test(low([title, location].join(' ')))) return 'remote';
  if (/\b(fully remote|100% remote|remote-first|work from home)\b/.test(t)) return 'remote';
  if (/\b(on-?site|in office|in-office)\b/.test(t)) return 'onsite';
  return location ? 'onsite' : null;
}

/**
 * One job record from a listing check. Open only when the page carries job-posting data and nothing on it says
 * the job closed; a page Atlas couldn't read, or one with no posting data, is "status unverified".
 * page: { url, source, statusCode, body, error, checkedAt }
 */
function parseJobPage(page) {
  const checkedAt = page.checkedAt, url = page.url;
  const base = { schema: SCHEMA.job, sourceUrl: url, canonicalUrl: canonicalUrl(url), source: page.source || 'link', checkedAt, title: null, company: null, location: null, workMode: null, salary: null, datePosted: null, validThrough: null, requisitionId: null, description: null };
  const code = Number(page.statusCode) || 0;
  const id = (j) => 'job-' + hash16(j.requisitionId && j.company ? low(j.company) + '|' + low(j.requisitionId) : j.canonicalUrl || url);
  if (page.error || !code) { const j = { ...base, status: 'unverified', statusEvidence: 'Could not reach the page' + (page.error ? ': ' + str(page.error).slice(0, 120) : '') }; return { ...j, id: id(j) }; }
  if (code === 404 || code === 410) { const j = { ...base, status: 'closed', statusEvidence: 'The page answered HTTP ' + code + ' (gone)' }; return { ...j, id: id(j) }; }
  if (code >= 300) { const j = { ...base, status: 'unverified', statusEvidence: 'The site refused an automated read (HTTP ' + code + '); open the link to check' }; return { ...j, id: id(j) }; }
  const html = str(page.body).slice(0, LIMITS.maxPageChars);
  const posting = jsonLdBlocks(html).map(findPosting).find(Boolean) || null;
  const pageText = stripHtml(html);
  const titleTag = decodeEntities((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1] || '').trim();
  const description = posting ? stripHtml(posting.description).slice(0, LIMITS.maxDescription) : pageText.slice(0, LIMITS.maxDescription);
  const title = posting ? str(posting.title) || null : null;
  const company = posting ? asText(posting.hiringOrganization) || null : null;
  const remoteReq = posting && posting.applicantLocationRequirements ? asText(Array.isArray(posting.applicantLocationRequirements) ? posting.applicantLocationRequirements[0] : posting.applicantLocationRequirements) : '';
  const location = posting ? placeOf(posting.jobLocation) || (remoteReq ? 'Remote (' + remoteReq + ')' : null) : null;
  const ident = posting && posting.identifier; const reqFromText = /req(?:uisition)?\.?\s*(?:id|#|number|no\.?)\s*[:#]?\s*([A-Z0-9-]{3,})/i.exec(pageText);
  const requisitionId = (ident ? asText(ident) || null : null) || (reqFromText ? reqFromText[1] : null);
  const validThrough = posting && posting.validThrough ? str(posting.validThrough) : null;
  const j = { ...base, title: title || (titleTag ? null : null), pageTitle: titleTag || null, company, location, workMode: workModeOf(posting, title, location, description), salary: salaryOf(posting, description), datePosted: posting && posting.datePosted ? str(posting.datePosted).slice(0, 10) : null, validThrough, requisitionId, description, remoteCountry: remoteReq || null };
  let status, statusEvidence;
  if (CLOSED_MARKERS.test(pageText.slice(0, 200000))) { status = 'closed'; statusEvidence = 'The page says: "' + (CLOSED_MARKERS.exec(pageText) || [''])[0] + '"'; }
  else if (validThrough && Date.parse(validThrough) && Date.parse(validThrough) < Date.parse(checkedAt)) { status = 'closed'; statusEvidence = 'The posting was valid through ' + validThrough.slice(0, 10); }
  else if (posting && title) { status = 'open'; statusEvidence = 'Job posting data on the page' + (validThrough ? ', valid through ' + validThrough.slice(0, 10) : '') + '; checked ' + checkedAt.slice(0, 10); }
  else { status = 'unverified'; statusEvidence = 'No job-posting data on the page, so Atlas cannot confirm it is open'; }
  return { ...j, status, statusEvidence, id: id(j) };
}

/** Same listing once: by requisition id (with company), then canonical URL, then company + title + location. An open copy wins. */
function dedupeJobs(jobs) {
  const keys = (j) => [j.requisitionId && j.company ? 'req:' + low(j.company) + '|' + low(j.requisitionId) : null, j.canonicalUrl ? 'url:' + j.canonicalUrl : null, j.company && j.title ? 'ctl:' + [j.company, j.title, j.location || ''].map((x) => low(x).replace(/[^a-z0-9]/g, '')).join('|') : null].filter(Boolean);
  const kept = [], index = new Map(), duplicates = [];
  for (const j of jobs) {
    const k = keys(j), hit = k.map((x) => index.get(x)).find((x) => x != null);
    if (hit == null) { const at = kept.push({ ...j, alsoSeenAt: [] }) - 1; k.forEach((x) => index.set(x, at)); continue; }
    const cur = kept[hit];
    duplicates.push({ kept: cur.id, dropped: j.sourceUrl, key: k.find((x) => index.get(x) === hit) });
    const better = cur.status !== 'open' && j.status === 'open' ? { ...j, alsoSeenAt: cur.alsoSeenAt.concat(cur.sourceUrl) } : { ...cur, alsoSeenAt: cur.alsoSeenAt.concat(j.sourceUrl) };
    kept[hit] = better; keys(better).forEach((x) => index.set(x, hit));
  }
  return { jobs: kept, duplicates };
}

// ---------------------------------------------------------------- 3. Score and rank

function seniorityOf(title) {
  const t = low(title);
  if (/\b(intern|internship|apprentice)\b/.test(t)) return 'intern';
  if (/\b(vp|vice president|director|head of|chief|principal|staff)\b/.test(t)) return 'executive';
  if (/\b(senior|sr\.?|lead|iii|manager)\b/.test(t)) return 'senior';
  if (/\b(junior|jr\.?|associate|entry|i)\b/.test(t)) return 'junior';
  return 'mid';
}
const money = (n) => '$' + Math.round(n).toLocaleString('en-US');

/** One job's score with each part's points and evidence. Parts with nothing to judge are "not listed" and left out. */
function scoreJob(job, profile, prefs) {
  const jt = [job.title, job.description].filter(Boolean).join('\n'), ptext = profileText(profile), plow = ' ' + low(ptext) + ' ';
  const parts = [];
  const families = prefs.families || DEFAULT_THEMES;
  // Experience: a supported career theme in the title, and the job's responsibilities found in the profile's roles.
  const titleFams = families.filter((f) => termsIn(job.title || '', f.terms).length);
  const supported = (profile.themes || []).filter((t) => t.status === 'supported').map((t) => t.id);
  const famHit = titleFams.find((f) => supported.includes(f.id)) || null;
  const respTerms = uniq(families.flatMap((f) => termsIn(jt, f.terms)).concat(termsIn(jt, TOOLS)));
  const respMatched = respTerms.filter((x) => hasTerm(plow, x));
  if (!job.description && !job.title) parts.push({ key: 'experience', points: null, note: 'Job details not listed' });
  else {
    const p = (famHit ? 15 : titleFams.length ? 7 : 0) + (respTerms.length ? 15 * respMatched.length / respTerms.length : 0);
    parts.push({ key: 'experience', points: Math.round(p * 10) / 10, note: (famHit ? 'Title fits "' + famHit.label + '"' : titleFams.length ? 'Title fits "' + titleFams[0].label + '", which the profile does not show yet' : 'Title outside the target role families') + '; ' + respMatched.length + ' of ' + respTerms.length + ' role terms in the profile', evidence: respMatched.slice(0, 6) });
  }
  // Skills: tools the job names that the profile also names.
  const jobSkills = uniq(termsIn(jt, TOOLS).concat(profile.skills.map((s) => low(s.name)).filter((s) => s.length > 1 && hasTerm(' ' + low(jt) + ' ', s))));
  const matched = jobSkills.filter((s) => hasTerm(plow, s));
  parts.push(jobSkills.length ? { key: 'skills', points: Math.round(20 * matched.length / jobSkills.length * 10) / 10, note: matched.length + ' of ' + jobSkills.length + ' named skills match', evidence: matched.slice(0, 8), missing: jobSkills.filter((s) => !matched.includes(s)).slice(0, 6) } : { key: 'skills', points: null, note: 'No specific skills listed' });
  // AI / automation relevance.
  const ai = termsIn(jt, AI_TERMS);
  parts.push(jt ? { key: 'ai', points: Math.round(20 * Math.min(ai.length, 5) / 5 * 10) / 10, note: ai.length ? 'Mentions ' + ai.slice(0, 5).join(', ') : 'No AI or automation work mentioned', evidence: ai.slice(0, 8) } : { key: 'ai', points: null, note: 'Job details not listed' });
  // Seniority.
  const level = seniorityOf(job.title), yrs = profile.yearsExperience;
  if (!job.title) parts.push({ key: 'seniority', points: null, note: 'Title not listed' });
  else { const pts = { intern: 2, junior: 8, mid: 10, senior: yrs == null ? 6 : yrs >= 5 ? 10 : 6, executive: yrs != null && yrs >= 10 ? 8 : 3 }[level]; parts.push({ key: 'seniority', points: pts, note: level[0].toUpperCase() + level.slice(1) + '-level title' + (yrs != null ? '; profile shows about ' + yrs + ' years' : '; years of experience not readable from the profile') }); }
  // Location and work mode.
  const loc = low(job.location || ''), inArea = (prefs.areas || []).some((a) => hasTerm(' ' + loc + ' ', a)), mode = job.workMode;
  const us = !job.remoteCountry || /^(us|usa|united states)/i.test(job.remoteCountry);
  if (!mode) parts.push({ key: 'location', points: null, note: 'Work mode not listed' });
  else if (!prefs.workModes.includes(mode)) parts.push({ key: 'location', points: 0, note: mode[0].toUpperCase() + mode.slice(1) + ' is not one of the chosen work modes' });
  else if (mode === 'remote') parts.push({ key: 'location', points: us ? 9 : 0, note: us ? 'U.S. remote' : 'Remote outside the U.S. (' + job.remoteCountry + ')' });
  else if (!job.location) parts.push({ key: 'location', points: null, note: 'Location not listed' });
  else parts.push({ key: 'location', points: inArea ? (mode === 'hybrid' ? 10 : 7) : mode === 'hybrid' ? 2 : 0, note: (mode === 'hybrid' ? 'Hybrid' : 'On-site') + ' in ' + job.location + (inArea ? ', inside the target area' : ', outside the target area (' + prefs.location + ')') });
  // Salary.
  const s = job.salary, floor = prefs.salaryFloor, tMin = prefs.salaryTargetMin, tMax = prefs.salaryTargetMax;
  if (!s) parts.push({ key: 'salary', points: null, note: 'Salary not listed' });
  else if (floor == null && tMin == null) parts.push({ key: 'salary', points: null, note: 'Posted ' + s.text + '; no salary floor set, so not scored' });
  else {
    const top = s.max != null ? s.max : s.min, bottom = s.min != null ? s.min : s.max;
    let pts, note;
    if (floor != null && top < floor) { pts = 0; note = 'Top of range ' + money(top) + ' is below the floor ' + money(floor); }
    else if (tMin != null && bottom >= tMin) { pts = 10; note = 'Range starts at or above the target minimum'; }
    else if (tMin != null && top >= tMin && (tMax == null || bottom <= tMax)) { pts = 8; note = 'Range overlaps the target range'; }
    else { pts = 6; note = 'Range clears the floor but sits below the target'; }
    parts.push({ key: 'salary', points: pts, note: 'Posted ' + s.text + (s.annualized ? ' (annualized for comparison)' : '') + '. ' + note });
  }
  const byKey = Object.fromEntries(parts.map((p) => [p.key, p]));
  const breakdown = WEIGHTS.map((w) => ({ key: w.key, label: w.label, max: w.max, points: byKey[w.key].points, note: byKey[w.key].note, evidence: byKey[w.key].evidence || [] }));
  const scored = breakdown.filter((b) => b.points != null), avail = scored.reduce((a, b) => a + b.max, 0), earned = scored.reduce((a, b) => a + b.points, 0);
  const score = avail ? Math.round(earned / avail * 100) : 0;
  const gaps = [];
  if (byKey.skills.missing && byKey.skills.missing.length) gaps.push('Skills the job names that the profile does not: ' + byKey.skills.missing.join(', '));
  for (const b of breakdown) if (b.points != null && b.points / b.max < 0.5 && b.key !== 'skills') gaps.push(b.label + ': ' + b.note);
  for (const b of breakdown) if (b.points == null) gaps.push(b.label + ': not listed');
  const evidence = strongestEvidence(profile, respMatched.concat(matched));
  const top2 = scored.slice().sort((a, b) => b.points / b.max - a.points / a.max).slice(0, 2);
  const why = top2.map((b) => b.label.split(/[,(]/)[0].trim() + ' (' + b.points + '/' + b.max + '): ' + b.note).join('. ');
  return { schema: SCHEMA.score, jobId: job.id, score, available: avail, breakdown, why, evidence, gaps };
}
/** The profile line (a role bullet, role or confirmed fact) that shares the most terms with the job, with its source. */
function strongestEvidence(profile, terms) {
  const cands = [];
  for (const r of profile.roles) { cands.push({ text: [r.title, r.company].filter(Boolean).join(', '), source: r.source }); for (const b of r.bullets) cands.push({ text: b + ' (' + [r.title, r.company].filter(Boolean).join(', ') + ')', source: r.source }); }
  for (const a of profile.accomplishments) cands.push({ text: a.text, source: a.source });
  for (const p of profile.projects) cands.push({ text: p.name + (p.description ? ': ' + p.description : ''), source: p.source });
  for (const c of profile.certifications) cands.push({ text: c.name, source: c.source });
  let best = null, bestN = 0;
  for (const c of cands) { const n = termsIn(c.text, terms).length; if (n > bestN) { best = c; bestN = n; } }
  return best ? { text: best.text, source: best.source, terms: termsIn(best.text, terms) } : null;
}

/** Score every job and pick the shortlist: open listings (or unverified when Khaneil opts in), not excluded, at least the minimum score, at most 10. Never padded. */
function rankJobs(jobs, profile, prefs) {
  const scored = jobs.map((j) => {
    const excludedBy = (prefs.exclusions || []).find((x) => x && (hasTerm(' ' + low(j.title) + ' ', x) || hasTerm(' ' + low(j.company) + ' ', x)));
    return { job: j, score: j.status === 'closed' ? null : scoreJob(j, profile, prefs), excludedBy: excludedBy || null };
  });
  const reasonOut = (x) => x.job.status === 'closed' ? 'Listing closed' : x.excludedBy ? 'Excluded by "' + x.excludedBy + '"' : x.job.status === 'unverified' && !prefs.includeUnverified ? 'Status unverified' : x.score.score < LIMITS.minScore ? 'Score below ' + LIMITS.minScore : null;
  const eligible = scored.filter((x) => !reasonOut(x));
  eligible.sort((a, b) => b.score.score - a.score.score || str(b.job.datePosted).localeCompare(str(a.job.datePosted)) || str(a.job.title).localeCompare(str(b.job.title)));
  const shortlist = eligible.slice(0, LIMITS.maxShortlist).map((x, i) => ({ rank: i + 1, ...x }));
  const ids = new Set(shortlist.map((x) => x.job.id));
  const others = scored.filter((x) => !ids.has(x.job.id)).map((x) => ({ ...x, reason: reasonOut(x) || 'Below the top ' + LIMITS.maxShortlist }));
  return { shortlist, others };
}

// ---------------------------------------------------------------- 4. Spreadsheet

const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
/** A zip with no compression: enough for a valid .xlsx without a library. */
function zipStored(files) {
  const locals = [], centrals = []; let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8'), data = Buffer.from(f.data, 'utf8'), crc = crc32(data);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(0x5b21, 12);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(0x5b21, 14);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, name, data); centrals.push(ch, name); offset += 30 + name.length + data.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
const xmlText = (s) => String(s).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = (i) => (i >= 26 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + (i % 26));
/**
 * A workbook from [{ name, columns: [{ key, title, width, link }], rows, filter }]. Styles: 1 header, 2 wrapped text,
 * 3 hyperlink. A column with link: true becomes a clickable link; filter: true adds an AutoFilter over the table.
 */
function buildXlsx(sheets) {
  const sheetXml = (s) => {
    const links = [];
    const cell = (v, ref, st) => (v === '' || v == null ? '<c r="' + ref + '" s="' + st + '"/>' : typeof v === 'number' ? '<c r="' + ref + '" s="' + st + '"><v>' + v + '</v></c>' : '<c r="' + ref + '" t="inlineStr" s="' + st + '"><is><t xml:space="preserve">' + xmlText(String(v).slice(0, 32000)) + '</t></is></c>');
    const head = '<row r="1">' + s.columns.map((c, i) => cell(c.title, colName(i) + 1, 1)).join('') + '</row>';
    const body = s.rows.map((r, ri) => '<row r="' + (ri + 2) + '">' + s.columns.map((c, i) => { const ref = colName(i) + (ri + 2), v = r[c.key]; if (c.link && typeof v === 'string' && /^https:\/\//.test(v)) { links.push({ ref, url: v }); return cell(v, ref, 3); } return cell(v, ref, 2); }).join('') + '</row>').join('');
    const last = colName(s.columns.length - 1) + (s.rows.length + 1);
    const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'
      + s.columns.map((c, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + (c.width || 18) + '" customWidth="1"/>').join('') + '</cols><sheetData>' + head + body + '</sheetData>'
      + (s.filter ? '<autoFilter ref="A1:' + last + '"/>' : '')
      + (links.length ? '<hyperlinks>' + links.map((l, i) => '<hyperlink ref="' + l.ref + '" r:id="rId' + (i + 1) + '"/>').join('') + '</hyperlinks>' : '') + '</worksheet>';
    const rels = links.length ? '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + links.map((l, i) => '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="' + xmlText(l.url) + '" TargetMode="External"/>').join('') + '</Relationships>' : null;
    return { xml, rels };
  };
  const built = sheets.map(sheetXml);
  const ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
    + sheets.map((_, i) => '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') + '</Types>';
  const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
  const filters = sheets.map((s, i) => (s.filter ? '<definedName name="_xlnm._FilterDatabase" localSheetId="' + i + '" hidden="1">\'' + xmlText(s.name.slice(0, 31)).replace(/'/g, "''") + '\'!$A$1:$' + colName(s.columns.length - 1) + '$' + (s.rows.length + 1) + '</definedName>' : '')).join('');
  const wb = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
    + sheets.map((s, i) => '<sheet name="' + xmlText(s.name.slice(0, 31)) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') + '</sheets>' + (filters ? '<definedNames>' + filters + '</definedNames>' : '') + '</workbook>';
  const wbRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + sheets.map((_, i) => '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('')
    + '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
  const styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><u/><sz val="11"/><color rgb="FF1D4ED8"/><name val="Calibri"/></font></fonts>'
    + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0B2545"/><bgColor indexed="64"/></patternFill></fill></fills>'
    + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + '<cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs></styleSheet>';
  return zipStored([{ name: '[Content_Types].xml', data: ct }, { name: '_rels/.rels', data: rels }, { name: 'xl/workbook.xml', data: wb }, { name: 'xl/_rels/workbook.xml.rels', data: wbRels }, { name: 'xl/styles.xml', data: styles },
    ...built.flatMap((b, i) => [{ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', data: b.xml }].concat(b.rels ? [{ name: 'xl/worksheets/_rels/sheet' + (i + 1) + '.xml.rels', data: b.rels }] : []))]);
}
const COL = (key, title, width, link) => ({ key, title, width, link: Boolean(link) });
/** The shortlist's columns, in the order Khaneil asked for. */
const SHORTLIST_COLUMNS = [COL('rank', 'Rank', 6), COL('score', 'Match score', 8), COL('title', 'Job title', 28), COL('company', 'Company', 20), COL('location', 'Location', 20), COL('workMode', 'Work mode', 10), COL('salary', 'Salary range', 18), COL('datePosted', 'Date posted', 12), COL('checkedAt', 'Date checked', 12), COL('status', 'Listing status', 14), COL('requisitionId', 'Requisition ID', 14), COL('sourceUrl', 'Source URL', 36, true), COL('why', 'Why it matches', 50), COL('evidence', 'Strongest profile evidence', 45), COL('gaps', 'Gaps or concerns', 45), COL('next', 'Suggested next action', 30), COL('decision', 'User decision / application status', 22)];
const NL = 'Not listed';
const STATUS_LABEL = { open: 'Open', closed: 'Closed', unverified: 'Status unverified' };
function shortlistRow(x) {
  const j = x.job, s = x.score;
  return { rank: x.rank, score: s.score, title: j.title || NL, company: j.company || NL, location: j.location || NL, workMode: j.workMode ? j.workMode[0].toUpperCase() + j.workMode.slice(1) : NL, salary: j.salary ? j.salary.text : NL, datePosted: j.datePosted || NL, checkedAt: str(j.checkedAt).slice(0, 10), status: STATUS_LABEL[j.status], requisitionId: j.requisitionId || NL, sourceUrl: j.sourceUrl, why: s.why, evidence: s.evidence ? s.evidence.text + ' [' + s.evidence.source + ']' : 'No single profile line stands out', gaps: s.gaps.join('; ') || 'None noted', next: j.status === 'open' ? 'Read the posting, then choose it in Atlas for tailored drafts' : 'Open the link to confirm it is still open', decision: '' };
}
function workbookSheets(run) {
  const breakdownRows = run.shortlist.flatMap((x) => x.score.breakdown.map((b) => ({ rank: x.rank, title: x.job.title || NL, part: b.label, points: b.points == null ? NL : b.points, max: b.max, note: b.note, evidence: b.evidence.join(', ') })));
  const otherRows = run.others.map((x) => ({ title: x.job.title || x.job.pageTitle || NL, company: x.job.company || NL, status: STATUS_LABEL[x.job.status], statusEvidence: x.job.statusEvidence, score: x.score ? x.score.score : NL, reason: x.reason, sourceUrl: x.job.sourceUrl, checkedAt: str(x.job.checkedAt).slice(0, 10) }));
  const method = [
    { item: 'Run', value: run.runId + ' (' + run.dateLabel + ')' },
    { item: 'Run date', value: run.finishedAt },
    { item: 'Profile sources', value: run.profileSources.join('; ') || 'None' },
    { item: 'Job sources', value: run.counts.urls + ' links (' + run.counts.fromEmail + ' from pasted job-alert emails); no job-search connector was used' },
    ...WEIGHTS.map((w) => ({ item: 'Weight: ' + w.label, value: w.max + ' points' })),
    { item: 'Scaling', value: 'Parts that are not listed (for example salary) are left out and the rest is scaled to 100, so a missing detail is never counted against a job.' },
    { item: 'Shortlist rule', value: 'Open listings only' + (run.prefs.includeUnverified ? ' plus "status unverified" (you opted in)' : '') + ', not excluded, score ' + LIMITS.minScore + ' or more, at most ' + LIMITS.maxShortlist + '. Fewer are shown when fewer qualify.' },
    { item: 'Listing status', value: 'Open = the page carries job-posting data and nothing on it says it closed. Closed = gone (404/410), says it closed, or past its valid-through date. Status unverified = the page could not be read or has no posting data.' },
    { item: 'Location', value: run.prefs.location + ', ' + run.prefs.radiusMiles + '-mile commute radius approximated by place names (' + run.prefs.areas.slice(0, 8).join(', ') + (run.prefs.areas.length > 8 ? ', ...' : '') + '); work modes: ' + run.prefs.workModes.join(', ') },
    { item: 'Salary', value: run.prefs.salaryFloor != null ? 'Floor ' + money(run.prefs.salaryFloor) + (run.prefs.salaryTargetMin != null ? ', target ' + money(run.prefs.salaryTargetMin) + (run.prefs.salaryTargetMax != null ? ' - ' + money(run.prefs.salaryTargetMax) : '+') : '') : 'No floor set; salary not scored' },
    { item: 'Role families', value: run.themes.map((t) => t.label + (t.status === 'supported' ? '' : ' (not found in the profile; review)')).join('; ') },
    { item: 'Limitations', value: 'Only links you supplied were checked. LinkedIn pages that need a login are not opened, so they show as status unverified. Commute radius is not measured on a map. Scores compare words in the posting with words in your profile; they are a starting point for your judgement, not a decision.' },
  ];
  return [
    { name: 'Shortlist', columns: SHORTLIST_COLUMNS, rows: run.shortlist.map(shortlistRow), filter: true },
    { name: 'Score breakdown', columns: [COL('rank', 'Rank', 6), COL('title', 'Job title', 28), COL('part', 'Part', 34), COL('points', 'Points', 8), COL('max', 'Out of', 8), COL('note', 'Why', 50), COL('evidence', 'Evidence', 36)], rows: breakdownRows, filter: true },
    { name: 'Not shortlisted', columns: [COL('title', 'Job title', 28), COL('company', 'Company', 20), COL('status', 'Listing status', 14), COL('statusEvidence', 'Status evidence', 40), COL('score', 'Match score', 8), COL('reason', 'Why not shortlisted', 26), COL('sourceUrl', 'Source URL', 36, true), COL('checkedAt', 'Date checked', 12)], rows: otherRows, filter: true },
    { name: 'Method and sources', columns: [COL('item', 'Item', 30), COL('value', 'Detail', 100)], rows: method },
  ];
}

// ---------------------------------------------------------------- 5. Resume reference

/** The master resume as lines with their sources. Unresolved details become visible "Review required" placeholders. */
function resumeModel(profile, runId, nowMs) {
  const ph = (what) => '[' + REVIEW + ': ' + what + ']';
  const placeholders = [];
  const need = (v, what) => { if (str(v)) return str(v); placeholders.push(what); return ph(what); };
  const header = { name: need(profile.name, 'your name'), contact: [profile.contact.email || (placeholders.push('email address'), ph('email address')), profile.contact.phone, profile.contact.linkedin || null, profile.location].filter(Boolean) };
  const sections = [];
  sections.push({ title: 'Summary', items: [{ text: profile.summary ? profile.summary : (placeholders.push('a short summary in your own words'), ph('a short summary in your own words')), source: profile.summary ? 'supplied summary' : null }] });
  if (profile.skills.length) sections.push({ title: 'Skills', items: [{ text: profile.skills.map((s) => s.name).join(', '), source: uniq(profile.skills.map((s) => s.source)).join('; ') }] });
  else { placeholders.push('skills'); sections.push({ title: 'Skills', items: [{ text: ph('skills'), source: null }] }); }
  sections.push({ title: 'Experience', items: profile.roles.length ? profile.roles.map((r) => ({ heading: [r.title || ph('job title'), r.company || ph('employer'), r.location].filter(Boolean).join(' | '), dates: (r.start || ph('start date')) + ' - ' + (r.end || (r.current ? 'Present' : ph('end date'))), bullets: r.bullets, source: r.source })) : [{ text: ph('work experience'), source: null }] });
  for (const r of profile.roles) { if (!r.title) placeholders.push('job title at ' + (r.company || '?')); if (!r.company) placeholders.push('employer for ' + (r.title || '?')); if (!r.start) placeholders.push('start date for ' + (r.title || '?')); }
  if (!profile.roles.length) placeholders.push('work experience');
  if (profile.projects.length) sections.push({ title: 'Projects', items: profile.projects.map((p) => ({ heading: p.name, bullets: p.description ? [p.description] : [], source: p.source })) });
  if (profile.certifications.length) sections.push({ title: 'Certifications', items: profile.certifications.map((c) => ({ text: [c.name, c.authority, c.date && !str(c.name).includes(str(c.date)) ? c.date : null].filter(Boolean).join(' - '), source: c.source })) });
  sections.push({ title: 'Education', items: profile.education.length ? profile.education.map((e) => ({ text: [e.school, e.degree, [e.start, e.end].filter(Boolean).join(' - ')].filter(Boolean).join(' | '), source: e.source })) : [{ text: (placeholders.push('education'), ph('education')), source: null }] });
  return { schema: SCHEMA.resume, runId, kind: 'master-reference', tailored: false, targetJob: null, generatedAt: new Date(nowMs).toISOString(), header, sections, placeholders: uniq(placeholders), review: profile.review, factsOnly: 'Every line comes from the supplied profile sources or confirmed career_verified_facts rows; nothing was added.' };
}

/** An ATS-friendly one-column PDF: real text in Helvetica, plain headings, no tables or images. */
function buildResumePdf(model) {
  const W = 612, H = 792, X0 = 54, X1 = W - 54;
  const pages = []; let ops = [], y = 0;
  const lat = (s) => String(s == null ? '' : s).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/[•▪◦]/g, '-').replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
  const escp = (s) => lat(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const widthOf = (s, size, bold) => lat(s).length * size * (bold ? 0.55 : 0.5);
  const text = (x, yy, s, size, bold, color) => ops.push('BT /' + (bold ? 'F2' : 'F1') + ' ' + size + ' Tf ' + (color || '0 0 0') + ' rg ' + x.toFixed(1) + ' ' + yy.toFixed(1) + ' Td (' + escp(s) + ') Tj ET');
  const wrap = (s, size, maxW, bold) => { const words = lat(s).split(/\s+/).filter(Boolean), out = []; let cur = ''; for (const w of words) { const t = cur ? cur + ' ' + w : w; if (widthOf(t, size, bold) > maxW && cur) { out.push(cur); cur = w; } else cur = t; } if (cur) out.push(cur); return out.length ? out : ['']; };
  const footer = () => text(X0, 30, 'Master resume reference draft - run ' + model.runId + ' - not tailored to a specific job. Items marked "' + REVIEW + '" need your input.', 7, false, '0.42 0.45 0.5');
  const newPage = () => { if (ops.length) { footer(); pages.push(ops.join('\n')); } ops = []; y = H - 56; };
  const need = (h) => { if (y - h < 54) newPage(); };
  const para = (s, size, bold, x, color) => { for (const l of wrap(s, size, X1 - x, bold)) { need(size * 1.35); text(x, y, l, size, bold, /\[Review required/.test(s) ? '0.70 0.33 0.04' : color); y -= size * 1.35; } };
  newPage();
  para(model.header.name, 18, true, X0);
  y -= 2; para(model.header.contact.join(' | '), 9.5, false, X0);
  for (const s of model.sections) {
    need(30); y -= 8; text(X0, y, s.title.toUpperCase(), 11, true); y -= 4; ops.push('0.6 0.6 0.6 RG 0.5 w ' + X0 + ' ' + y.toFixed(1) + ' m ' + X1 + ' ' + y.toFixed(1) + ' l S'); y -= 12;
    for (const it of s.items) {
      if (it.heading) { para(it.heading, 10.5, true, X0); if (it.dates) para(it.dates, 9.5, false, X0); for (const b of it.bullets || []) para('- ' + b, 9.5, false, X0 + 10); y -= 3; }
      else para(it.text, 10, false, X0);
    }
  }
  footer(); pages.push(ops.join('\n'));
  const info = (s) => '(' + escp(s) + ')';
  const objs = [];
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  objs[5] = '<< /Title ' + info((model.header.name || 'Resume') + ' - master resume reference') + ' /Subject ' + info('Atlas career run ' + model.runId + '; not tailored to a job') + ' /Keywords ' + info('atlas-career-studio ' + model.runId + ' master-reference') + ' /Creator (Atlas Career Studio) >>';
  const kids = [];
  pages.forEach((p, i) => { const pid = 6 + i * 2, cid = pid + 1; kids.push(pid + ' 0 R');
    objs[pid] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + cid + ' 0 R >>';
    objs[cid] = '<< /Length ' + Buffer.byteLength(p, 'latin1') + ' >>\nstream\n' + p + '\nendstream'; });
  objs[2] = '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + pages.length + ' >>';
  let out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'; const offs = [];
  for (let i = 1; i < objs.length; i++) { offs[i] = Buffer.byteLength(out, 'latin1'); out += i + ' 0 obj\n' + objs[i] + '\nendobj\n'; }
  const xref = Buffer.byteLength(out, 'latin1');
  out += 'xref\n0 ' + objs.length + '\n0000000000 65535 f \n' + offs.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += 'trailer\n<< /Size ' + objs.length + ' /Root 1 0 R /Info 5 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return Buffer.from(out, 'latin1');
}

// ---------------------------------------------------------------- 6. Run, files and the selection gate

// @files-end
/** Run states, in the words Atlas shows. */
const RUN_STATUS = { 'waiting-profile': 'Waiting for profile', searching: 'Searching', reviewing: 'Reviewing matches', 'shortlist-ready': 'Shortlist ready', 'waiting-selection': 'Waiting for job selection', 'drafts-ready': 'Resume drafts ready', 'needs-review': 'Needs user review', 'source-unavailable': 'Error / source unavailable' };
const STAGES = ['profile', 'discover', 'score', 'spreadsheet', 'resume', 'selection', 'tailor'];

// @profile-start
/** Same inputs on the same New York day give the same run id, so a repeat sends nothing new to the Library. */
function runIdOf(raw, valid, nowMs) {
  const fp = { profile: hash16(str(raw.profileText)) + hash16(str(raw.resumeText)) + hash16((raw.linkedinFiles || []).map((f) => str(f.name) + ':' + hash16(str(f.text))).sort().join('|')), facts: (raw.verifiedFacts || []).filter((f) => f && f.confirmed === true).map((f) => str(f.fact_id)).sort(), prefs: { ...valid.prefs, families: valid.prefs.families.map((f) => f.label + ':' + f.terms.join(',')) }, urls: valid.jobs.urls.slice().sort() };
  return 'cr-' + nyDate(nowMs).replace(/-/g, '') + '-' + hash16(stableJson(fp)).slice(0, 10);
}

/** Stage 1 in the workflow: validated inputs, the profile and the list of listings to check. */
function prepare(raw, nowMs) {
  const valid = validateInputs(raw);
  const runId = runIdOf(raw, valid, nowMs);
  const noProfile = valid.problems.some((p) => p.code === 'no-profile');
  const profile = noProfile ? null : normalizeProfile({ ...raw, families: valid.prefs.families }, nowMs);
  const checks = valid.ok ? valid.jobs.urls.map((url) => ({ url, source: valid.jobs.fromEmail.includes(url) ? 'alert-email' : 'link' })) : [];
  return { runId, startedAt: new Date(nowMs).toISOString(), valid, profile, checks };
}

// @profile-end
// @files-start
/**
 * Everything one run makes. Each file is built on its own, so one failing never stops the others and partial
 * results are kept. prep: from prepare(); pages: [{ url, source, statusCode, body, error }] in check order.
 */
function buildRun(prep, pages, meta) {
  const nowIso = new Date(meta.nowMs).toISOString();
  const v = prep.valid, stages = {}; const problems = v.problems.map((p) => p.detail);
  const set = (k, state, detail) => { stages[k] = { state, detail }; };
  const run = { schema: SCHEMA.run, runId: prep.runId, execution: meta.execution, runUrl: meta.runUrl, startedAt: prep.startedAt, finishedAt: nowIso, dateLabel: nyDate(meta.nowMs), prefs: v.prefs, warnings: v.warnings, problems, profileSources: v.sources.linkedinFiles.map((f) => 'LinkedIn export ' + f).concat(v.sources.resume ? ['Resume (' + v.sources.resume + ')'] : [], v.sources.profileText ? ['Pasted profile text'] : [], prep.profile && prep.profile.accomplishments.length ? [prep.profile.accomplishments.length + ' confirmed career_verified_facts rows'] : []), themes: prep.profile ? prep.profile.themes : [], review: prep.profile ? prep.profile.review : [], shortlist: [], others: [], duplicates: [], files: {} };
  if (!prep.profile) {
    set('profile', 'waiting', problems[0] || 'No profile supplied');
    STAGES.slice(1).forEach((k) => set(k, 'not-started', 'Waiting for a profile'));
    run.status = 'waiting-profile';
  } else {
    set('profile', prep.profile.review.length ? 'partial' : 'done', prep.profile.roles.length + ' roles, ' + prep.profile.skills.length + ' skills, ' + prep.profile.certifications.length + ' certifications' + (prep.profile.review.length ? '; ' + prep.profile.review.length + ' items to review' : ''));
    const jobs = (pages || []).map((p, i) => parseJobPage({ ...p, url: p.url || (prep.checks[i] || {}).url, source: p.source || (prep.checks[i] || {}).source, checkedAt: p.checkedAt || nowIso }));
    const d = dedupeJobs(jobs); run.duplicates = d.duplicates;
    const read = jobs.filter((j) => j.status !== 'unverified' || !/Could not reach/.test(j.statusEvidence)).length;
    if (!v.ok) set('discover', 'failed', problems.join(' '));
    else set('discover', !jobs.length ? 'failed' : read < jobs.length ? 'partial' : 'done', jobs.length + ' links checked: ' + d.jobs.filter((j) => j.status === 'open').length + ' open, ' + d.jobs.filter((j) => j.status === 'closed').length + ' closed, ' + d.jobs.filter((j) => j.status === 'unverified').length + ' status unverified, ' + d.duplicates.length + ' duplicates');
    const ranked = rankJobs(d.jobs, prep.profile, v.prefs);
    run.shortlist = ranked.shortlist; run.others = ranked.others; run.counts = countsOf(run, v, pages);
    set('score', d.jobs.length ? 'done' : 'not-started', d.jobs.length ? ranked.shortlist.length + ' of ' + d.jobs.length + ' listings made the shortlist' : 'Nothing to score');
    run.files.spreadsheet = tryBuild(() => buildXlsx(workbookSheets(run)).toString('base64'));
    set('spreadsheet', run.files.spreadsheet.ok ? 'done' : 'failed', run.files.spreadsheet.ok ? 'Ranked spreadsheet with ' + ranked.shortlist.length + ' rows and a Method and sources sheet' : run.files.spreadsheet.error);
    const model = resumeModel(prep.profile, prep.runId, meta.nowMs);
    run.files.resumePdf = tryBuild(() => buildResumePdf(model).toString('base64'));
    run.files.resumeSource = tryBuild(() => JSON.stringify({ ...model, profile: prep.profile }, null, 2));
    run.placeholders = model.placeholders;
    set('resume', run.files.resumePdf.ok ? (model.placeholders.length ? 'partial' : 'done') : 'failed', run.files.resumePdf.ok ? 'Master resume reference PDF' + (model.placeholders.length ? ' with ' + model.placeholders.length + ' "Review required" items' : '') : run.files.resumePdf.error);
    run.status = !v.ok ? 'source-unavailable' : !ranked.shortlist.length ? 'needs-review' : 'waiting-selection';
    set('selection', run.status === 'waiting-selection' ? 'waiting' : 'not-started', run.status === 'waiting-selection' ? 'Choose one job from the shortlist' : 'No shortlist to choose from');
    set('tailor', 'not-started', 'Starts only after a job is chosen');
  }
  run.counts = countsOf(run, v, pages);
  run.stages = stages;
  run.files.jobs = tryBuild(() => JSON.stringify({ schema: SCHEMA.job + '-list', runId: run.runId, checkedAt: nowIso, jobs: run.shortlist.concat(run.others).map((x) => ({ ...x.job, description: x.job.description ? x.job.description.slice(0, 4000) : null, score: x.score, rank: x.rank || null, notShortlistedBecause: x.reason || null })), duplicates: run.duplicates }, null, 2));
  return run;
}
function countsOf(run, v, pages) {
  const all = run.shortlist.concat(run.others);
  return { urls: v.jobs.urls.length, fromEmail: v.jobs.fromEmail.length, checked: (pages || []).length, open: all.filter((x) => x.job.status === 'open').length, closed: all.filter((x) => x.job.status === 'closed').length, unverified: all.filter((x) => x.job.status === 'unverified').length, duplicates: run.duplicates.length, excluded: all.filter((x) => x.excludedBy).length, shortlisted: run.shortlist.length, review: run.review.length, placeholders: (run.placeholders || []).length };
}
function tryBuild(fn) { try { return { ok: true, data: fn() }; } catch (e) { return { ok: false, error: String(e && e.message || e).slice(0, 200) }; } }

/** The run record Atlas reads (no profile text, no contact details). */
function runSummary(run, uploads) {
  const failures = (uploads && uploads.failures) || [];
  return {
    schema: SCHEMA.run, runId: run.runId, execution: run.execution, runUrl: run.runUrl, startedAt: run.startedAt, finishedAt: run.finishedAt,
    status: failures.length && run.status === 'waiting-selection' ? 'needs-review' : run.status,
    stages: run.stages, counts: run.counts, warnings: run.warnings, problems: run.problems.concat(failures), review: run.review.slice(0, 20), themes: run.themes,
    shortlist: run.shortlist.map((x) => ({ rank: x.rank, jobId: x.job.id, score: x.score.score, title: x.job.title, company: x.job.company, location: x.job.location, workMode: x.job.workMode, salary: x.job.salary ? x.job.salary.text : null, datePosted: x.job.datePosted, checkedAt: x.job.checkedAt, status: x.job.status, requisitionId: x.job.requisitionId, sourceUrl: x.job.sourceUrl, why: x.score.why, gaps: x.score.gaps.slice(0, 4) })),
    selection: null,
  };
}

/** Output Library files for one run, keyed so each run adds a new version and earlier runs stay. */
const FILES = {
  spreadsheet: { id: 'career-shortlist.xlsx', outputKey: OWNER + ':shortlist', mime: XLSX_MIME, title: 'Career shortlist (ranked jobs)' },
  resumePdf: { id: 'resume-reference.pdf', outputKey: OWNER + ':resume-reference', mime: 'application/pdf', title: 'Master resume reference (not tailored)' },
  resumeSource: { id: 'resume-reference-source.json', outputKey: OWNER + ':resume-reference-source', mime: 'application/json', title: 'Master resume reference source data' },
  jobs: { id: 'career-job-records.json', outputKey: OWNER + ':job-records', mime: 'application/json', title: 'Career job records and scores' },
  run: { id: 'career-run.json', outputKey: OWNER + ':run', mime: 'application/json', title: 'Career Studio run record' },
};
function libraryBodies(run, meta) {
  const source = { agent: OWNER, execution: run.runId, workflow: STUDIO, task: 'career-research', runUrl: meta.runUrl || null, project: 'portfolio-site', building: LIBRARY_BUILDING, producedAt: run.finishedAt, via: 'n8n' };
  const items = [], failures = [];
  for (const [key, f] of Object.entries(run.files)) {
    const m = FILES[key];
    if (!f.ok) { failures.push(m.title + ' not built: ' + f.error); continue; }
    const binary = m.mime === 'application/pdf' || m.mime === XLSX_MIME;
    const summary = (m.title + ' · run ' + run.runId + ' · ' + RUN_STATUS[run.status] + '. ' + run.counts.shortlisted + ' shortlisted of ' + run.counts.checked + ' links checked.' + (key === 'resumePdf' ? ' Not tailored to a job.' : '')).slice(0, 2000);
    items.push({ file: key, body: { source, artifacts: [{ id: m.id, outputKey: m.outputKey, title: m.title, mime: m.mime, summary, ...(binary ? { base64: f.data } : { text: f.data }), requiresApproval: key === 'resumePdf' }] } });
  }
  return { items, failures };
}

/**
 * The gate before any tailored resume: a finished run waiting for a selection, and a job from its shortlist that
 * is still open (or unverified when Khaneil opted in). Without both, nothing targeted may be generated.
 */
function canTailor(run, jobId) {
  if (!run || run.schema !== SCHEMA.run) return { ok: false, reason: 'No Career Studio run to tailor from.' };
  if (run.status !== 'waiting-selection' && run.status !== 'drafts-ready') return { ok: false, reason: 'The run is "' + (RUN_STATUS[run.status] || run.status) + '", not waiting for a job selection.' };
  if (!str(jobId)) return { ok: false, reason: 'Choose one job from the shortlist first.' };
  const job = (run.shortlist || []).find((x) => x.jobId === jobId);
  if (!job) return { ok: false, reason: 'That job is not on this run’s shortlist.' };
  if (job.status === 'closed') return { ok: false, reason: 'That listing has closed.' };
  return { ok: true, job, selection: { schema: SCHEMA.selection, runId: run.runId, jobId: job.jobId, company: job.company, title: job.title, sourceUrl: job.sourceUrl, checkedAt: job.checkedAt } };
}

// @files-end
// @export-start (left out when pasted into n8n)
module.exports = { STUDIO, OWNER, SCHEMA, WEIGHTS, LIMITS, DEFAULT_THEMES, FILES, RUN_STATUS, STAGES, SHORTLIST_COLUMNS, XLSX_MIME, validateInputs, parseCsv, parseLinkedInExport, parseResumeText, normalizeProfile, canonicalUrl, collectJobUrls, parseJobPage, dedupeJobs, scoreJob, rankJobs, buildXlsx, workbookSheets, resumeModel, buildResumePdf, runIdOf, prepare, buildRun, runSummary, libraryBodies, canTailor, monthIndex };
// @export-end
