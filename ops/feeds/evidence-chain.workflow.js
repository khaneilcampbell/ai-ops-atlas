// Compass · Evidence chain (n8n, unpublished draft; run by hand only). Khaneil, 2026-12-07 ("finish the 4 dashed handoffs").
// The planned plays that stopped the LS-008 chain, built as one chain with structured handoffs:
//   Elijah (development-hub-lead) prototype         turns his latest proof project into a prototype pack: repo,
//                                                   branch, files, first steps, pull request text, checks to pass
//   Grace (career-studio-lead)     case-study-pick  picks merged Atlas pull requests that best evidence the must-haves
//                                                   of her latest qualified opportunity (plain-code ranking) and
//                                                   writes the case-study brief
//   Nina (site-builder)            publish-evidence drafts the case-study page from the brief; every claim cites a PR
//   Priya (atlas-health-monitor)   checks every handoff with fixed rules (no model) and hands the page to Jordan
//                                  (github-profile-manager/profile-refresh) only when all checks pass
// Reads only: the Output Library (Compass key, read-only, latest text files), GitHub merged PRs. Three capped
// Claude Haiku calls (at most $0.02 each). Writes only to the Output Library (add-only) and the usage log. Nothing
// is pushed, opened or published: the prototype pull request and the site pull request wait for Khaneil.
import { workflow, node, trigger, ifElse, expr } from '@n8n/workflow-sdk';

const HELPERS = `
const CHAIN = 'evidence-chain';
const PRICE = { in: 0.1, out: 0.5 };
const MODEL = 'claude-haiku-5-5';
const OWNER_RULES = 'Refer to the owner only as Khaneil. Plain words, short sentences, no em dashes. Use only the facts given; never add a skill, number, employer, result or project that is not in them. If the facts are thin, say so.';
const str = (v) => (v == null ? '' : String(v).replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&amp;|&#39;|&quot;/g, ' ').replace(/\\s+/g, ' ').trim());
const firstJson = (n) => { try { const j = $(n).first().json; return j && typeof j === 'object' ? j : {}; } catch (e) { return {}; } };
const allJson = (n) => { try { return $(n).all().map((i) => i.json); } catch (e) { return []; } };
const ranNode = (n) => { try { return $(n).all().length > 0; } catch (e) { return false; } };
function libItem(n) {
  const r = firstJson(n);
  if (r.statusCode !== 200) return { error: n + ': ' + (r.statusCode ? 'HTTP ' + r.statusCode : str(r.error || 'no answer')) };
  const it = r.body && Array.isArray(r.body.items) ? r.body.items[0] : null;
  return it && it.text ? { item: it } : { error: n + ': nothing saved yet' };
}
function claudeBody(system, brief, schema, maxTokens, capUsd) {
  const text = brief.slice(0, 24000);
  const est = (Math.ceil((text.length + system.length) / 3) + 800) / 1e6 * PRICE.in + maxTokens / 1e6 * PRICE.out;
  if (est > capUsd) return { skip: 'Estimated $' + est.toFixed(4) + ' is over the $' + capUsd + ' cap, so Claude was not called.' };
  return { estimateUsd: Math.round(est * 1e6) / 1e6, body: { model: MODEL, max_tokens: maxTokens, output_config: { effort: 'low', format: { type: 'json_schema', schema } }, system, messages: [{ role: 'user', content: text }] } };
}
function readClaude(node) {
  if (!ranNode(node)) return { ok: false, error: 'Claude was not called' };
  const res = firstJson(node);
  if (res.statusCode !== 200 || !res.body) return { ok: false, error: 'Claude answered ' + (res.statusCode ? 'HTTP ' + res.statusCode : 'nothing') };
  const b = res.body;
  if (b.stop_reason === 'refusal') return { ok: false, error: 'Claude declined' };
  if (b.stop_reason === 'max_tokens') return { ok: false, error: 'Claude ran out of room (max_tokens)' };
  let data;
  try { data = JSON.parse((b.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('')); } catch (e) { return { ok: false, error: 'Claude answer was not JSON' }; }
  const u = b.usage || {}, i = Number(u.input_tokens) || 0, o = Number(u.output_tokens) || 0;
  return { ok: true, data, usage: { model: b.model || MODEL, inputTokens: i, outputTokens: o, costUsd: Math.round((i / 1e6 * PRICE.in + o / 1e6 * PRICE.out) * 1e6) / 1e6 } };
}
const s = (props, req) => ({ type: 'object', additionalProperties: false, required: req || Object.keys(props), properties: props });
const T = { type: 'string' }, N = { type: 'integer' }, A = (items) => ({ type: 'array', items });
const STOP = new Set('and the for with such into from that this your their have has are was were will can our role ability strong experience years year plus knowledge understanding comfortable working work quick who across other using use based prospective proficiency proficient familiarity skills excellent solid lead leads handle such concepts motions application development self-learner complexity simplify complex technical ability'.split(' '));
const terms = (t) => Array.from(new Set(String(t).toLowerCase().match(/[a-z0-9][a-z0-9+#.-]*[a-z0-9+#]/g) || [])).filter((w) => w.length >= 3 && !STOP.has(w));
const section = (md, head) => { const m = String(md).split(/\\n(?=#{2,3} )/).find((p) => p.replace(/^#+\\s*/, '').toLowerCase().startsWith(head)); return m ? m.split('\\n').slice(1).map((l) => l.replace(/^\\s*(?:- \\[ \\]|\\d+\\.|-)\\s*/, '').trim()).filter(Boolean) : []; };
`;

// ---- Elijah: prototype pack from his latest proof project -------------------------------------------
const ELIJAH_CODE = HELPERS + `
const p = libItem('Read Elijah project');
if (p.error) return [{ json: { needsClaude: false, skip: p.error } }];
const md = String(p.item.text);
const nameLine = (md.match(/^## (.+)$/m) || [])[1] || '';
const project = { name: str(nameLine.replace(/\\(\\d+ days\\)/, '')), days: Number((nameLine.match(/\\((\\d+) days\\)/) || [])[1]) || null, gap: str((md.match(/\\*\\*Gap:\\*\\*([^\\n]+)/) || [])[1]), steps: section(md, 'build steps'), criteria: section(md, 'acceptance criteria'), evidence: section(md, 'evidence to show') };
if (!project.name || !project.steps.length || !project.criteria.length) return [{ json: { needsClaude: false, skip: 'Elijah\\'s latest project has no name, build steps or acceptance criteria', source: { outputId: p.item.outputId, version: p.item.version } } }];
const system = 'You are Elijah Brooks, Professional Development Specialist for Khaneil. Turn an approved proof project into a prototype pack Khaneil can open as one pull request. ' + OWNER_RULES + ' Never say the prototype exists or works: it is not built yet. Use only the project facts given. Files are a plan: paths and one-line purposes, no code.';
const schema = s({ repo: T, branch: T, files: A(s({ path: T, purpose: T })), first_steps: A(T), pr_title: T, pr_body: T, checks: A(T), proves: T });
const cb = claudeBody(system, 'Project: ' + JSON.stringify(project) + '\\nKhaneil\\'s GitHub account: khaneilcampbell. Prefer a new small public repository named in kebab case, unless the project says otherwise. Branch name starts with prototype/.', schema, 1500, 0.02);
return [{ json: { needsClaude: !!cb.body, claudeBody: cb.body || null, skip: cb.skip || null, estimateUsd: cb.estimateUsd || 0, project, source: { outputId: p.item.outputId, version: p.item.version } } }];
`;

// ---- Grace: pick merged pull requests that evidence the target role ---------------------------------
const GRACE_CODE = HELPERS + `
const prev = firstJson('Elijah · prototype pack');
const eli = readClaude('Ask Claude · Elijah');
const handoff = { from: 'development-hub-lead', play: 'prototype', to: 'career-studio-lead/case-study-pick', pack: eli.ok ? eli.data : null, error: eli.ok ? null : (prev.skip || eli.error) };
const o = libItem('Read Grace opportunity');
if (o.error) return [{ json: { needsClaude: false, skip: o.error, handoff } }];
const text = String(o.item.text);
const rows = text.split('\\n').filter((l) => /^\\|/.test(l.trim()) && !/^\\|\\s*-/.test(l.trim())).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
const head = rows.length ? rows[0].map((c) => c.toLowerCase()) : [];
const ri = head.indexOf('requirement'), mi = head.indexOf('must have');
const musts = ri < 0 ? [] : rows.slice(1).filter((c) => c[ri] && (mi < 0 || /^yes/i.test(c[mi] || ''))).map((c) => c[ri]).slice(0, 10);
const role = str(((text.match(/\\*\\*([^*]+)\\*\\* at ([^(\\n]+)/) || []).slice(1).join(' at ')).replace(/,\\s*at/, ' at')) || 'AI Solutions Engineer';
if (!musts.length) return [{ json: { needsClaude: false, skip: 'Grace\\'s latest opportunity has no must-have requirements', handoff } }];
const prs = allJson('Merged pull requests').flatMap((x) => (Array.isArray(x) ? x : [x])).filter((x) => x && x.number && x.merged_at)
  .map((x) => ({ number: x.number, title: str(x.title).slice(0, 140), body: str(x.body).slice(0, 600), merged: String(x.merged_at).slice(0, 10), url: x.html_url }));
const want = musts.map((m) => ({ requirement: m, terms: terms(m) }));
const scored = prs.map((x) => { const t = (x.title + ' ' + x.body).toLowerCase(); const hits = want.filter((w) => w.terms.filter((k) => new RegExp('(^|[^a-z0-9])' + k.replace(/[.+#]/g, '\\\\$&') + '([^a-z0-9]|$)').test(t)).length >= (w.terms.length >= 5 ? 2 : 1)).map((w) => w.requirement); return { ...x, hits, score: hits.length }; })
  .filter((x) => x.score > 0).sort((a, b) => b.score - a.score || b.number - a.number).slice(0, 5);
if (!scored.length) return [{ json: { needsClaude: false, skip: 'No merged pull request in the last 60 matches a must-have of ' + role, handoff, musts } }];
const system = 'You are Grace Mwangi, Personal & Career Strategist for Khaneil. Choose verified work for one portfolio case study aimed at the target role. ' + OWNER_RULES + ' Cite only the pull request numbers given; a pull request is evidence of what was merged, not of results or usage. The prototype pack is a plan, never evidence.';
const schema = s({ angle: T, target_role: T, evidence: A(s({ pr: N, shows: T, requirement: T })), gaps_left: A(T), headline: T });
const brief = 'Target role: ' + role + '\\nMust-haves: ' + JSON.stringify(musts) + '\\nMerged pull requests (khaneilcampbell/ai-ops-atlas): ' + JSON.stringify(scored.map((x) => ({ number: x.number, title: x.title, summary: x.body.slice(0, 300), merged: x.merged, matches: x.hits }))) + '\\nPrototype in progress (plan only): ' + JSON.stringify(handoff.pack ? { repo: handoff.pack.repo, proves: handoff.pack.proves } : null) + '\\nPick 2 or 3 pull requests.';
const cb = claudeBody(system, brief, schema, 1200, 0.02);
return [{ json: { needsClaude: !!cb.body, claudeBody: cb.body || null, skip: cb.skip || null, handoff, role, musts, candidates: scored, opportunity: { outputId: o.item.outputId, version: o.item.version } } }];
`;

// ---- Nina: case-study page draft from Grace's brief ---------------------------------------------------
const NINA_CODE = HELPERS + `
const prev = firstJson('Grace · pick case study evidence');
const grace = readClaude('Ask Claude · Grace');
const handoff = { from: 'career-studio-lead', play: 'case-study-pick', to: 'site-builder/publish-evidence', brief: grace.ok ? grace.data : null, error: grace.ok ? null : (prev.skip || grace.error) };
if (!grace.ok) return [{ json: { needsClaude: false, skip: 'No case-study brief: ' + handoff.error, handoff } }];
const cited = new Set((prev.candidates || []).map((x) => x.number));
const evidence = (grace.data.evidence || []).filter((e) => cited.has(e.pr));
if (!evidence.length) return [{ json: { needsClaude: false, skip: 'Grace\\'s brief cites no pull request from the list', handoff } }];
const system = 'You are Nina Petrova, website engineer for khaneilcampbell.com. Draft one case-study page in Markdown for Khaneil to review. ' + OWNER_RULES + ' Every claim cites a pull request as (#123). No numbers, users, revenue or results that are not in the pull request facts. No testimonials. Sections: Problem, What I built, How it works, Evidence, What I would do next.';
const schema = s({ title: T, slug: T, description: T, page_markdown: T, claims: A(s({ claim: T, pr: N })) });
const facts = evidence.map((e) => { const x = (prev.candidates || []).find((c) => c.number === e.pr) || {}; return { pr: e.pr, title: x.title, summary: x.body, merged: x.merged, url: x.url, shows: e.shows, requirement: e.requirement }; });
const cb = claudeBody(system, 'Brief: ' + JSON.stringify({ angle: grace.data.angle, headline: grace.data.headline, targetRole: grace.data.target_role }) + '\\nPull request facts: ' + JSON.stringify(facts), schema, 2000, 0.02);
return [{ json: { needsClaude: !!cb.body, claudeBody: cb.body || null, skip: cb.skip || null, handoff, facts } }];
`;

// ---- Priya: fixed-rule checks, Library files, hand to Jordan ------------------------------------------
const PRIYA_CODE = HELPERS + `
const now = new Date(), at = now.toISOString(), exec = String($execution.id);
const runUrl = 'https://khancam15.app.n8n.cloud/workflow/' + $workflow.id + '/executions/' + exec;
const E = firstJson('Elijah · prototype pack'), G = firstJson('Grace · pick case study evidence'), Nn = firstJson('Nina · case study page draft');
const eli = readClaude('Ask Claude · Elijah'), grace = readClaude('Ask Claude · Grace'), nina = readClaude('Ask Claude · Nina');
const merged = new Set((G.candidates || []).map((x) => x.number));
const check = (label, pass, detail) => ({ label, pass: !!pass, detail: detail || '' });
const pack = eli.ok ? eli.data : null, brief = grace.ok ? grace.data : null, page = nina.ok ? nina.data : null;
const prRefs = (t) => Array.from(String(t || '').matchAll(/#(\\d{1,5})\\b/g), (m) => Number(m[1]));
const checks = {
  elijah: [check('A prototype pack came back', pack, pack ? '' : (E.skip || eli.error)), check('It names a repository, a prototype/ branch and at least 3 files', pack && pack.repo && /^prototype\\//.test(pack.branch) && (pack.files || []).length >= 3), check('Each acceptance criterion from the project is a check', pack && (E.project || { criteria: [] }).criteria.length > 0 && (pack.checks || []).length >= Math.min(3, E.project.criteria.length)), check('It does not claim the prototype works', pack && !/\\b(is live|works today|already built|in production)\\b/i.test(pack.pr_body + ' ' + pack.proves))],
  grace: [check('A case-study brief came back', brief, brief ? '' : (G.skip || grace.error)), check('It cites 2 or 3 pull requests, all merged and in the list', brief && brief.evidence.length >= 2 && brief.evidence.length <= 3 && brief.evidence.every((e) => merged.has(e.pr))), check('Each cited pull request is tied to a must-have', brief && brief.evidence.every((e) => (G.musts || []).some((m) => str(m).toLowerCase() === str(e.requirement).toLowerCase()))), check('It names the target role', brief && str(brief.target_role).length > 3)],
  nina: [check('A page draft came back', page, page ? '' : (Nn.skip || nina.error)), check('Every claim cites a pull request from the brief', page && page.claims.length > 0 && page.claims.every((c) => (brief ? brief.evidence.map((e) => e.pr) : []).includes(c.pr))), check('Every #number in the page is a merged pull request from the list', page && prRefs(page.page_markdown).length > 0 && prRefs(page.page_markdown).every((n) => merged.has(n))), check('The page has the five sections', page && ['problem', 'what i built', 'how it works', 'evidence', 'next'].every((h) => new RegExp('^#+\\\\s.*' + h, 'im').test(page.page_markdown)))],
};
const passed = (k) => checks[k].every((c) => c.pass);
const allPass = ['elijah', 'grace', 'nina'].every(passed);
const costs = [eli, grace, nina].filter((x) => x.ok).map((x) => x.usage);
const costUsd = Math.round(costs.reduce((a, u) => a + u.costUsd, 0) * 1e6) / 1e6;
const L = (title, lines) => '# ' + title + '\\n\\n' + lines.join('\\n') + '\\n';
const packMd = L('Prototype pack · ' + (E.project ? E.project.name : 'no project'), pack ? ['Elijah Brooks, from his approved proof project (Output Library ' + E.source.outputId + ' v' + E.source.version + '). A plan: nothing is built or pushed until Khaneil approves it and opens the pull request.', '', '**Repository:** ' + pack.repo + ' · **Branch:** ' + pack.branch, '', '**What it proves:** ' + str(pack.proves), '', '## Files', ...pack.files.map((f) => '- ' + f.path + ': ' + str(f.purpose)), '', '## First steps', ...pack.first_steps.map((x, i) => (i + 1) + '. ' + str(x)), '', '## Checks the pull request must pass', ...pack.checks.map((x) => '- [ ] ' + str(x)), '', '## Pull request text', '', '**' + str(pack.pr_title) + '**', '', String(pack.pr_body)] : ['No prototype pack this run: ' + (E.skip || eli.error)]);
const briefMd = L('Case-study brief', brief ? ['Grace Mwangi, from her qualified opportunity (Output Library ' + G.opportunity.outputId + ' v' + G.opportunity.version + ') and merged Atlas pull requests. For Khaneil to approve.', '', '**Target role:** ' + str(brief.target_role), '', '**Angle:** ' + str(brief.angle), '', '**Headline:** ' + str(brief.headline), '', '| Pull request | Shows | Must-have |', '|---|---|---|', ...brief.evidence.map((e) => '| #' + e.pr + ' | ' + str(e.shows).replace(/\\|/g, '/') + ' | ' + str(e.requirement).replace(/\\|/g, '/') + ' |'), '', '**Still missing:** ' + (brief.gaps_left || []).map(str).join('; ')] : ['No brief this run: ' + (G.skip || grace.error)]);
const pageMd = page ? '<!-- Draft for Khaneil to review. Not published: the site pull request is opened after Khaneil approves. Evidence chain, n8n execution ' + exec + '. -->\\n\\n' + String(page.page_markdown).trim() + '\\n' : L('Case-study page draft', ['No page this run: ' + (Nn.skip || nina.error)]);
const label = { elijah: 'Elijah: prototype pack', grace: 'Grace: case-study brief', nina: 'Nina: case-study page' };
const verdict = allPass ? 'All three handoffs passed. Jordan gets the page for the profile refresh once Khaneil approves it.' : 'Chain stopped: ' + ['elijah', 'grace', 'nina'].filter((k) => !passed(k)).map((k) => label[k]).join(', ') + ' failed a check.';
const priyaMd = L('Evidence chain check', ['Priya Raman, outcome verifier. Fixed rules, no model. n8n execution ' + exec + ', ' + at.slice(0, 16).replace('T', ' ') + ' UTC.', '', '**' + verdict + '**', ...Object.keys(checks).flatMap((k) => ['', '**' + label[k] + '**: ' + (passed(k) ? 'passed' : 'failed'), ...checks[k].map((c) => '- ' + (c.pass ? 'Pass' : 'Fail') + ' · ' + c.label + (c.detail ? ' (' + c.detail + ')' : ''))]), '', 'Claude Haiku: ' + costs.length + ' calls, $' + costUsd.toFixed(4) + ' (cap $0.06 a run). A draft is not an outcome: LS-008 moves only when Khaneil publishes a case study and confirms it.']);
const src = (agent, task, project) => ({ agent, execution: CHAIN + '-' + exec + '-' + task, workflow: $workflow.id, task, runUrl, project, producedAt: at, via: 'n8n' });
const art = (outputKey, id, title, mime, text, summary, needsOk) => ({ id, outputKey, title, mime, text, summary: summary.slice(0, 2000), requiresApproval: !!needsOk });
const bodies = [
  { source: src('development-hub-lead', 'prototype', 'ai-ops-atlas'), artifacts: [art('development-hub-lead:prototype-pack', 'prototype-pack.md', 'Prototype pack', 'text/markdown', packMd, pack ? 'Prototype pack for ' + E.project.name + ': ' + pack.repo + ' ' + pack.branch : 'No prototype pack: ' + (E.skip || eli.error), true)] },
  { source: src('career-studio-lead', 'case-study-pick', 'ai-ops-atlas'), artifacts: [art('career-studio-lead:case-study-brief', 'case-study-brief.md', 'Case-study brief', 'text/markdown', briefMd, brief ? 'Case study for ' + str(brief.target_role) + ' citing ' + brief.evidence.map((e) => '#' + e.pr).join(', ') : 'No brief: ' + (G.skip || grace.error), true)] },
  { source: src('site-builder', 'publish-evidence', 'portfolio-site'), artifacts: [art('site-builder:case-study-page-draft', 'case-study-page.md', page ? str(page.title) : 'Case-study page draft', 'text/markdown', pageMd, page ? 'Draft page /' + str(page.slug) + ', ' + page.claims.length + ' cited claims; not published' : 'No page: ' + (Nn.skip || nina.error), true)] },
  { source: src('atlas-health-monitor', 'evidence-chain-check', 'ai-ops-atlas'), artifacts: [art('atlas-health-monitor:evidence-chain-check', 'evidence-chain-check.md', 'Evidence chain check', 'text/markdown', priyaMd, verdict, false)] },
];
if (allPass) bodies.push({ source: src('github-profile-manager', 'handoff', 'khaneilcampbell'), artifacts: [art('github-profile-manager:evidence-chain-handoff', 'evidence-chain-handoff.json', 'Handoff: case study for the profile refresh', 'application/json', JSON.stringify({ schema: 'atlas/handoff-v1', from: 'site-builder/publish-evidence', to: 'github-profile-manager/profile-refresh', page: { title: page.title, slug: page.slug, description: page.description }, prototype: { repo: pack.repo, branch: pack.branch }, evidencePrs: brief.evidence.map((e) => e.pr), waitsFor: 'Khaneil approves the page and merges the site pull request', execution: exec, at }, null, 2), 'Case study ' + str(page.title) + ' waits for Khaneil; profile refresh after it is published', false)] });
const usage = costs.map((u) => ({ at, provider: 'anthropic', model: u.model, agent: 'career-studio-lead', project: 'khaneilcampbell/khaneilcampbell', requests: 1, input_tokens: u.inputTokens, output_tokens: u.outputTokens, cost_usd: u.costUsd, cost_type: 'estimate' }));
return bodies.map((b, i) => ({ json: { body: b, usage: i === 0 ? usage : null, verdict, allPass, costUsd } }));
`;

const byHand = trigger({ type: 'n8n-nodes-base.manualTrigger', version: 1, config: { name: 'Start chain (by hand)' } });
const libGet = (name, agent, key) => node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name, executeOnce: true, onError: 'continueRegularOutput', parameters: { method: 'GET', url: 'https://ai-ops-atlas.pages.dev/api/hooks/data/library?agent=' + agent + '&key=' + key, authentication: 'genericCredentialType', genericAuthType: 'httpBearerAuth', options: { response: { response: { fullResponse: true, neverError: true } }, timeout: 30000 } } } });
const readProject = libGet('Read Elijah project', 'development-hub-lead', 'development-hub-lead:compass-project');
const readOpportunity = libGet('Read Grace opportunity', 'career-studio-lead', 'career-studio-lead:compass-opportunity');
const ghGet = (name, url) => node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name, executeOnce: true, onError: 'continueRegularOutput', parameters: { method: 'GET', url, authentication: 'predefinedCredentialType', nodeCredentialType: 'githubOAuth2Api', sendHeaders: true, headerParameters: { parameters: [{ name: 'accept', value: 'application/vnd.github+json' }] }, options: { timeout: 30000 } }, credentials: { githubOAuth2Api: { id: 'iISaOB2UuBq5A7zz', name: 'GitHub account' } } } });
const prs = ghGet('Merged pull requests', 'https://api.github.com/repos/khaneilcampbell/ai-ops-atlas/pulls?state=closed&base=main&sort=updated&direction=desc&per_page=60');
const code = (name, jsCode) => node({ type: 'n8n-nodes-base.code', version: 2, config: { name, executeOnce: true, parameters: { mode: 'runOnceForAllItems', jsCode } } });
const elijah = code('Elijah · prototype pack', ELIJAH_CODE);
const grace = code('Grace · pick case study evidence', GRACE_CODE);
const nina = code('Nina · case study page draft', NINA_CODE);
const priya = code('Priya · check the chain', PRIYA_CODE);
const cond = (name, test = '{{ $json.needsClaude }}') => ifElse({ version: 2.2, config: { name, parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' }, conditions: [{ leftValue: expr(test), operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' } } } });
const ask = (name) => node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name, onError: 'continueRegularOutput', parameters: { method: 'POST', url: 'https://api.anthropic.com/v1/messages', authentication: 'predefinedCredentialType', nodeCredentialType: 'anthropicApi', sendHeaders: true, headerParameters: { parameters: [{ name: 'anthropic-version', value: '2023-06-01' }] }, sendBody: true, specifyBody: 'json', jsonBody: expr('{{ JSON.stringify($json.claudeBody) }}'), options: { response: { response: { fullResponse: true, neverError: true } }, timeout: 120000 } }, credentials: { anthropicApi: { id: 'i2Qnw0322lJu6UAf', name: 'Anthropic (Benjaire)' } } } });
const ifElijah = cond('Pack with Claude?');
const askElijah = ask('Ask Claude · Elijah');
const ifGrace = cond('Brief with Claude?');
const askGrace = ask('Ask Claude · Grace');
const ifNina = cond('Draft with Claude?');
const askNina = ask('Ask Claude · Nina');
const atlasPost = (name, url, body, once) => node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name, executeOnce: !!once, onError: 'continueRegularOutput', parameters: { method: 'POST', url, authentication: 'genericCredentialType', genericAuthType: 'httpBearerAuth', sendBody: true, specifyBody: 'json', jsonBody: expr(body), options: { response: { response: { fullResponse: true, neverError: true } }, timeout: 60000 } }, credentials: { httpBearerAuth: { id: 'Hs3VBO57UfcebZux', name: 'Atlas reports' } } } });
const saveLibrary = atlasPost('Save to Output Library', 'https://ai-ops-atlas.pages.dev/api/hooks/outputs', '{{ JSON.stringify($json.body) }}');
const ifCost = cond('Any Claude cost?', "{{ $('Priya · check the chain').first().json.costUsd > 0 }}");
const recordCost = atlasPost('Record Claude cost', 'https://ai-ops-atlas.pages.dev/api/hooks/usage', "{{ JSON.stringify({ records: $('Priya · check the chain').first().json.usage }) }}", true);

export default workflow('evidence-chain', 'Compass · Evidence chain (prototype to case study)')
  .add(byHand).to(readProject).to(readOpportunity).to(prs).to(elijah)
  .add(elijah).to(ifElijah.onTrue(askElijah.to(grace)).onFalse(grace))
  .add(grace).to(ifGrace.onTrue(askGrace.to(nina)).onFalse(nina))
  .add(nina).to(ifNina.onTrue(askNina.to(priya)).onFalse(priya))
  .add(priya).to(saveLibrary).to(ifCost.onTrue(recordCost));
