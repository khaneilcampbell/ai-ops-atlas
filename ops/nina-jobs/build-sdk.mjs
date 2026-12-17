// Writes ops/n8n/nina-<task>.sdk.js for Nina's remaining jobs (NINA-002, 004, 005, 008, 009, 010): the n8n
// Workflow SDK source of each workflow, with engine.cjs pasted into its Decide node. Run after changing the engine:
//   node ops/nina-jobs/build-sdk.mjs
// then paste each file into n8n (validate_workflow + update_workflow). They stay unpublished drafts until Khaneil
// says to publish them. Credentials are existing ones: "GitHub account" (read-only GETs), "Atlas Sync" (read the
// Output Library) and "Atlas reports" (write the run record), plus "Atlas data (Nina)" for NINA-005's read of
// Grace's opportunity (Nina's key in ATLAS_DATA_KEYS; left for Khaneil to pick). No model nodes.
import { readFileSync, writeFileSync } from 'node:fs';

const ATLAS = 'https://ai-ops-atlas.pages.dev';
const SITE = 'https://khaneilcampbell.com';
const GH = 'https://api.github.com';
const REPO = 'khaneilcampbell/khaneilcampbell.com';
const here = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const HEADER = '// Generated from ops/nina-jobs/ in the Atlas repo (node ops/nina-jobs/build-sdk.mjs). Edit there, not here: the tests run that code.\n';
const WEEK = '7 * DAY_MS';

const page = (name, path) => ({ name, kind: 'page', url: SITE + path });
const gh = (name, path) => ({ name, kind: 'github', url: GH + path });
/** Grace's latest qualified opportunity, read back from the Output Library with Nina's own data key
 * (server/data/policy.ts `nina`, library: NINA_READS). Its n8n credential "Atlas data (Nina)" is picked by Khaneil. */
const GRACE_OPPORTUNITY = { name: 'Read Grace opportunity', kind: 'data', url: `${ATLAS}/api/hooks/data/library?agent=career-studio-lead&key=career-studio-lead:compass-opportunity` };

/** Each job: its n8n name, schedule (New York time), what it reads, and the engine call in its Decide node. */
export const JOBS = {
  'nina-002': {
    name: 'Nina · Engineering Operations', when: 'Every day at 8 AM', rule: { field: 'days', triggerAtHour: 8 },
    reads: [gh('Read open pull requests', `/repos/${REPO}/pulls?state=open&per_page=50`), gh('Read workflow runs', `/repos/${REPO}/actions/runs?branch=main&per_page=50`)],
    call: "engineeringOps($('Read open pull requests').first().json, $('Read workflow runs').first().json, nowMs)", heartbeat: WEEK,
    about: 'Every morning: open pull requests on the site repo (stale, conflicting) and the latest run of each site workflow on main (failing, gone quiet). Records only when that changes, or weekly.',
  },
  'nina-004': {
    name: 'Nina · Portfolio Synchronization', when: 'Mondays at 8:15 AM', rule: { field: 'weeks', triggerAtDay: [1], triggerAtHour: 8, triggerAtMinute: 15 },
    reads: [gh('Read repositories', '/users/khaneilcampbell/repos?per_page=100&type=owner&sort=pushed'), page('Read projects page', '/projects.html'), page('Read labs page', '/labs.html')],
    call: `portfolioSync($('Read repositories').first().json, { '${SITE}/projects.html': htmlOf('Read projects page'), '${SITE}/labs.html': htmlOf('Read labs page') }, nowMs)`, heartbeat: '0',
    about: 'Weekly: public GitHub repositories active in the last 180 days that the projects and labs pages do not mention, archived repositories the site links to, and links to repositories that are gone. Suggestions only.',
  },
  'nina-005': {
    name: 'Nina · Career Opportunity Optimization', when: 'Mondays at 8:20 AM', rule: { field: 'weeks', triggerAtDay: [1], triggerAtHour: 8, triggerAtMinute: 20 },
    reads: [page('Read home page', '/'), page('Read about page', '/about.html'), page('Read contact page', '/contact.html'), GRACE_OPPORTUNITY],
    call: `careerAlignment({ '${SITE}/': htmlOf('Read home page'), '${SITE}/about.html': htmlOf('Read about page'), '${SITE}/contact.html': htmlOf('Read contact page') }, ROLE_REQUIREMENTS.length ? ROLE_REQUIREMENTS : requirementsFromLibrary($('${GRACE_OPPORTUNITY.name}').first().json))`, heartbeat: '0',
    about: "Weekly: whether the home, about and contact pages name the target role (AI Solutions Engineer) and give recruiters a way in, and whether the site shows evidence for the must-haves of Grace's latest qualified opportunity, read back from the Output Library. No opportunity saved or readable: a gap, never a guess.",
  },
  'nina-008': {
    name: 'Nina · Website Experience Engineering', when: 'Mondays at 8:25 AM', rule: { field: 'weeks', triggerAtDay: [1], triggerAtHour: 8, triggerAtMinute: 25 },
    reads: [page('Read sitemap', '/sitemap.xml')], perPage: true,
    call: "websiteExperience($('Read sitemap').first().json, $('List pages').all().map((p, i) => ({ url: p.json.url, res: ($('Read page').all()[i] || {}).json })))", heartbeat: '0',
    about: 'Weekly: every sitemap page checked for mobile viewport, language, title and description length, headings, image alt text and sizes, page weight and vague link text.',
  },
  'nina-009': {
    name: 'Nina · Professional Brand Intelligence', when: 'Mondays at 8:30 AM', rule: { field: 'weeks', triggerAtDay: [1], triggerAtHour: 8, triggerAtMinute: 30 },
    reads: [gh('Read GitHub profile', '/users/khaneilcampbell'), page('Read home page', '/')],
    call: "brandConsistency($('Read GitHub profile').first().json, htmlOf('Read home page'))", heartbeat: '0',
    about: 'Weekly: the GitHub profile and the site agree on name, website link and headline, the site lists GitHub in sameAs, and link previews have an image. LinkedIn only from an export Khaneil supplies.',
  },
  'nina-010': {
    name: 'Nina · Weekly Executive Report', when: 'Mondays at 9 AM', rule: { field: 'weeks', triggerAtDay: [1], triggerAtHour: 9 },
    reads: [{ name: "Read Nina library", kind: 'atlas', url: `${ATLAS}/api/hooks/library?agent=site-builder` }],
    call: "weeklyReport($('Read Nina library').first().json, nowMs, isoWeek(nowMs))", heartbeat: '0',
    about: "Mondays after the weekly jobs: one Markdown report of the latest run of each of Nina's jobs, marking stale and missing ones, written from her Output Library records with plain code.",
  },
};

const TASK = { 'nina-002': 'engineering-operations', 'nina-004': 'portfolio-sync', 'nina-005': 'career-alignment', 'nina-008': 'website-experience', 'nina-009': 'brand-consistency', 'nina-010': 'weekly-report' };
export const fileOf = (job) => `nina-${TASK[job]}.sdk.js`;

/** The Decide node: the engine without its export block, then the job's n8n glue. */
export function decideCode(job) {
  const j = JOBS[job];
  // The shared helpers plus this job's own section only, so each node carries just the code it runs.
  const parts = here('./engine.cjs').replace(/\/\/ @export-start[\s\S]*?\/\/ @export-end\n?/, '').split(/^(?=\/\/ ---- )/m);
  const engine = parts.filter((p, i) => i === 0 || p.startsWith('// ---- small helpers') || p.startsWith('// ---- ' + job.toUpperCase() + ' ')).join('')
    // Full-line comments stay in engine.cjs; the node keeps only code, to stay small.
    .split('\n').filter((l) => !/^\s*(\/\/|\/\*\*.*\*\/\s*$)/.test(l)).join('\n').replace(/\n{3,}/g, '\n\n');
  const key = job.replace('-', '');
  return HEADER + engine + `
const htmlOf = (name) => { const b = bodyOf($(name).first().json, name); return b.ok && b.body != null ? String(b.body) : null; };
const nowMs = Date.now();
const result = ${j.call};
const store = $getWorkflowStaticData('global');
const g = gate({ findings: result.findings, gaps: result.gaps }, store.${key}, nowMs, ${j.heartbeat});
store.${key} = g.state;
if (!g.record) return [];
return [{ json: { body: runRecord('${job}', result, { execution: $execution.id, nowMs }), summary: result.summary, reason: g.reason } }];
`;
}

export function sdkSource(job) {
  const j = JOBS[job];
  const T = (fmt) => JSON.stringify({ response: { response: { fullResponse: true, neverError: true, ...(fmt ? { responseFormat: 'text' } : {}) } }, timeout: 30000 });
  const v = (s) => s.replace(/[^A-Za-z]/g, '');
  const reader = (r) => {
    const auth = r.kind === 'github'
      ? `authentication: "predefinedCredentialType", nodeCredentialType: "githubOAuth2Api", sendHeaders: true, headerParameters: { parameters: [{ name: "Accept", value: "application/vnd.github+json" }] }, `
      : r.kind === 'atlas' || r.kind === 'data' ? 'authentication: "genericCredentialType", genericAuthType: "httpBearerAuth", ' : '';
    const cred = r.kind === 'github' ? ', credentials: { githubOAuth2Api: { id: "iISaOB2UuBq5A7zz", name: "GitHub account" } }' : r.kind === 'atlas' ? ', credentials: { httpBearerAuth: { id: "UNXLgEDNnHMOKO4x", name: "Atlas Sync" } }' : '';
    return `const ${v(r.name)} = node({ type: "n8n-nodes-base.httpRequest", version: 4.2, config: { name: ${JSON.stringify(r.name)}, executeOnce: true, onError: "continueRegularOutput", parameters: { method: "GET", url: ${JSON.stringify(r.url)}, ${auth}options: ${T(r.kind === 'page')} }${cred} } });`;
  };
  const per = j.perPage
    ? `
const listPages = node({ type: "n8n-nodes-base.code", version: 2, config: { name: "List pages", parameters: { jsCode: ${JSON.stringify(`// Every sitemap page, one item each; the home page alone if the sitemap could not be read.\nconst r = $('Read sitemap').first().json;\nconst urls = r && r.statusCode === 200 ? Array.from(String(typeof r.data === "string" ? r.data : r.body).matchAll(/<loc>\\s*([^<\\s]+)\\s*<\\/loc>/gi), (m) => m[1]) : [];\nreturn (urls.length ? urls : ['${SITE}/']).slice(0, 60).map((url) => ({ json: { url } }));\n`)} } } });
const readPage = node({ type: "n8n-nodes-base.httpRequest", version: 4.2, config: { name: "Read page", onError: "continueRegularOutput", parameters: { method: "GET", url: expr("{{ $json.url }}"), options: ${T(true)} } } });`
    : '';
  const chain = [...j.reads.map((r) => v(r.name)), ...(j.perPage ? ['listPages', 'readPage'] : []), 'decide', 'record'];
  return `import { workflow, node, trigger, expr } from "@n8n/workflow-sdk";

// ${j.name} (${job.toUpperCase()}). Generated by ops/nina-jobs/build-sdk.mjs; edit there and regenerate.
// ${j.about}
// Plain code, no model calls, nothing changed anywhere. Draft: Khaneil publishes it.

const schedule = trigger({ type: "n8n-nodes-base.scheduleTrigger", version: 1.2, config: { name: ${JSON.stringify(j.when)}, parameters: { rule: { interval: [${JSON.stringify(j.rule)}] } } } });
const byHand = trigger({ type: "n8n-nodes-base.manualTrigger", version: 1, config: { name: "Run by hand" } });
${j.reads.map(reader).join('\n')}${per}
const decide = node({ type: "n8n-nodes-base.code", version: 2, config: { name: "Decide", parameters: { jsCode: ${JSON.stringify(decideCode(job))} } } });
const record = node({ type: "n8n-nodes-base.httpRequest", version: 4.2, config: { name: "Send run record", retryOnFail: true, maxTries: 3, waitBetweenTries: 5000, onError: "continueRegularOutput", parameters: { method: "POST", url: "${ATLAS}/api/hooks/outputs", authentication: "genericCredentialType", genericAuthType: "httpBearerAuth", sendBody: true, specifyBody: "json", jsonBody: expr("{{ JSON.stringify($json.body) }}"), options: { timeout: 30000 } }, credentials: { httpBearerAuth: { id: "Hs3VBO57UfcebZux", name: "Atlas reports" } } } });

export default workflow(${JSON.stringify('nina-' + TASK[job])}, ${JSON.stringify(j.name)}, { timezone: "America/New_York", executionOrder: "v1" })
  .add(schedule).to(${chain[0]})
  .add(byHand).to(${chain[0]})
  .add(${chain[0]})${chain.slice(1).map((c) => `.to(${c})`).join('')};
`;
}

if (import.meta.url === `file://${process.argv[1]}`) for (const job of Object.keys(JOBS)) writeFileSync(new URL('../n8n/' + fileOf(job), import.meta.url), sdkSource(job));
