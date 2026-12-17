// Compass · AI Solutions Engineering mission (n8n, unpublished draft; run by hand only). Khaneil, 2026-12-07.
// The mission in src/outcomes/missions.ts "compass-ai-solutions", as one chain with structured handoffs:
//   Grace (career-studio-lead)   qualifies one live AI Solutions Engineering posting against confirmed facts
//   Elijah (development-hub-lead) picks one of Grace's gaps and specs a proof project of 14 days or less
//   Nina (site-builder)           drafts a portfolio case study that cites merged pull requests only
//   Jordan (github-profile-manager) proposes GitHub changes for the project and the case study
//   Priya (atlas-health-monitor)  checks every handoff with fixed rules (no model) and says how far the
//                                 mission got on the six-step ladder; the result goes to Yusuf and Atlas Executive.
// Reads only: free job APIs, n8n data tables, GitHub (merged PRs, repo list). Four capped Claude Haiku calls
// (at most $0.02 each). Writes only to the Output Library (add-only) and the usage log. Nothing is sent,
// applied, published or pushed: every deliverable waits for Khaneil. Source of the n8n workflow: this file.
import { workflow, node, trigger, ifElse, expr } from '@n8n/workflow-sdk';

const HELPERS = `
const MISSION = 'compass-ai-solutions';
const PRICE = { in: 0.1, out: 0.5 };
const MODEL = 'claude-haiku-5-5';
const OWNER_RULES = 'Refer to the owner only as Khaneil. Plain words, short sentences, no em dashes. Use only the facts given; never add a skill, number, employer or project that is not in them. If the facts are thin, say so.';
const str = (v) => (v == null ? '' : String(v).replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&amp;|&#39;|&quot;/g, ' ').replace(/\\s+/g, ' ').trim());
const firstJson = (n) => { try { const j = $(n).first().json; return j && typeof j === 'object' ? j : {}; } catch (e) { return {}; } };
const allJson = (n) => { try { return $(n).all().map((i) => i.json); } catch (e) { return []; } };
const ranNode = (n) => { try { return $(n).all().length > 0; } catch (e) { return false; } };
function claudeBody(system, brief, schema, maxTokens, capUsd) {
  const text = brief.slice(0, 24000);
  const est = (Math.ceil((text.length + system.length) / 3) + 800) / 1e6 * PRICE.in + maxTokens / 1e6 * PRICE.out;
  if (est > capUsd) return { skip: 'Estimated $' + est.toFixed(4) + ' is over the $' + capUsd + ' cap, so Claude was not called.' };
  return { estimateUsd: Math.round(est * 1e6) / 1e6, body: { model: MODEL, max_tokens: maxTokens, output_config: { effort: 'low', format: { type: 'json_schema', schema } }, system, messages: [{ role: 'user', content: text }] } };
}
function readClaude(node) {
  if (!ranNode(node)) return { ok: false, error: 'Claude was not called' };
  const res = firstJson(node);
  if (res.statusCode !== 200 || !res.body) return { ok: false, error: 'Claude answered ' + (res.statusCode ? 'HTTP ' + res.statusCode : 'nothing') + (res.body && res.body.error ? ' ' + str(res.body.error.message).slice(0, 160) : '') };
  const b = res.body;
  if (b.stop_reason === 'refusal') return { ok: false, error: 'Claude declined' };
  if (b.stop_reason === 'max_tokens') return { ok: false, error: 'Claude ran out of room (max_tokens)' };
  let data;
  try { data = JSON.parse((b.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('')); } catch (e) { return { ok: false, error: 'Claude answer was not JSON' }; }
  const u = b.usage || {}, i = Number(u.input_tokens) || 0, o = Number(u.output_tokens) || 0;
  return { ok: true, data, usage: { model: b.model || MODEL, inputTokens: i, outputTokens: o, costUsd: Math.round((i / 1e6 * PRICE.in + o / 1e6 * PRICE.out) * 1e6) / 1e6 } };
}
const s = (props, req) => ({ type: 'object', additionalProperties: false, required: req || Object.keys(props), properties: props });
const T = { type: 'string' }, N = { type: 'integer' }, B = { type: 'boolean' }, A = (items) => ({ type: 'array', items });
`;

// ---- Grace: pick and qualify one live posting -----------------------------------------------------
const GRACE_CODE = HELPERS + `
const DAY = 86400000, now = Date.now();
const TITLE = /(solutions? (engineer|architect|consultant)|forward[- ]deployed|implementation engineer|customer engineer|sales engineer|ai engineer|applied ai|ai automation|automation engineer|ai specialist|technical account)/i;
const AI = /(\\bai\\b|\\bllm|genai|generative|machine learning|\\bagents?\\b|claude|openai|anthropic|automation)/i;
const SENIOR = /\\b(senior|sr\\.?|staff|principal|lead|director|head of|vp|vice president|manager)\\b/i;
const US = /(usa|united states|\\bus\\b|u\\.s\\.|north america|americas|worldwide|anywhere|global|remote)/i;
const norm = (u) => str(u).toLowerCase().replace(/[?#].*$/, '').replace(/\\/+$/, '');
const applied = new Set(allJson('Career applications').map((a) => norm(a.job_url)).filter(Boolean));
const raw = [];
const when = (v) => (typeof v === 'number' ? new Date(v < 1e12 ? v * 1000 : v).toISOString() : v);
for (const n of ['Himalayas: solutions engineer', 'Himalayas: AI engineer']) for (const j of firstJson(n).jobs || []) raw.push({ source: 'Himalayas', url: j.applicationLink || j.guid, title: j.title, company: j.companyName, location: (j.locationRestrictions || []).join(', ') || 'Worldwide', posted: when(j.pubDate), text: str(j.description || j.excerpt) });
for (const j of firstJson('Jobicy: AI jobs').jobs || []) raw.push({ source: 'Jobicy', url: j.url, title: j.jobTitle, company: j.companyName, location: j.jobGeo, posted: j.pubDate, text: str(j.jobDescription || j.jobExcerpt) });
for (const j of firstJson('Remotive: software jobs').jobs || []) raw.push({ source: 'Remotive', url: j.url, title: j.title, company: j.company_name, location: j.candidate_required_location, posted: j.publication_date, text: str(j.description) });
for (const r of allJson('Job feed so far')) raw.push({ source: r.source + ' (Grace job feed)', url: r.job_url, title: r.title, company: r.company, location: r.location, posted: r.posted_at, text: r.matched || '' });
const seen = new Set(), cands = [], counts = { fetched: raw.length, notRole: 0, senior: 0, old: 0, location: 0, applied: 0 };
for (const r of raw) {
  const u = norm(r.url), title = str(r.title);
  if (!u || !title || seen.has(u)) continue; seen.add(u);
  if (!TITLE.test(title) || !AI.test(title + ' ' + r.text)) { counts.notRole++; continue; }
  if (SENIOR.test(title)) { counts.senior++; continue; }
  const posted = Date.parse(r.posted || '');
  if (!Number.isFinite(posted) || posted < now - 30 * DAY) { counts.old++; continue; }
  if (r.location && !US.test(str(r.location))) { counts.location++; continue; }
  if (applied.has(u)) { counts.applied++; continue; }
  let score = 0;
  if (/solutions? (engineer|architect|consultant)|forward[- ]deployed|implementation|customer engineer|sales engineer/i.test(title)) score += 4;
  if (/\\bai\\b|llm|genai|generative|agent/i.test(title)) score += 3;
  for (const k of ['n8n', 'workflow', 'automation', 'api', 'python', 'claude', 'llm', 'agent', 'customer', 'integration', 'prompt']) if ((' ' + r.text + ' ').toLowerCase().includes(k)) score += 1;
  score += Math.max(0, 3 - Math.floor((now - posted) / (7 * DAY)));
  cands.push({ url: str(r.url), title, company: str(r.company), location: str(r.location) || 'Remote', posted: new Date(posted).toISOString(), source: r.source, score, text: r.text.slice(0, 7000) });
}
cands.sort((a, b) => b.score - a.score || b.posted.localeCompare(a.posted));
const pick = cands[0] || null;
const facts = allJson('Verified facts').filter((f) => f.confirmed && f.claim).map((f) => ({ id: str(f.fact_id), claim: str(f.claim), project: str(f.project) }));
let r = { skip: 'No live posting matched AI Solutions Engineering this run, so Claude was not called ($0).' };
if (pick) {
  const SYSTEM = 'You are Grace Mwangi, Personal & Career Strategist on Atlas. Qualify one job posting for Khaneil, who is moving into AI Solutions Engineering. ' + OWNER_RULES
    + ' List the posting\\'s real requirements (at most 10, from its text only). Mark each met, partial or gap. A met or partial requirement must cite the ids of the confirmed facts that show it; a gap cites none. verdict: qualified (most must-haves met), stretch (some must-haves are gaps but closable in weeks) or not_qualified. top_gaps: at most 3 gaps worth closing with a project, never years of experience.';
  const SCHEMA = s({ verdict: { type: 'string', enum: ['qualified', 'stretch', 'not_qualified'] }, reason: T, requirements: A(s({ requirement: T, must_have: B, status: { type: 'string', enum: ['met', 'partial', 'gap'] }, fact_ids: A(T) })), top_gaps: A(T) });
  const brief = 'Posting: ' + pick.title + ' at ' + (pick.company || 'unknown') + ' (' + pick.location + ', posted ' + pick.posted.slice(0, 10) + ')\\n' + pick.url + '\\n\\n' + pick.text + '\\n\\nKhaneil\\'s confirmed facts:\\n' + facts.map((f) => f.id + ': ' + f.claim).join('\\n');
  r = claudeBody(SYSTEM, brief, SCHEMA, 2500, 0.02);
}
return [{ json: { pick, runnersUp: cands.slice(1, 4).map((c) => ({ title: c.title, company: c.company, url: c.url, score: c.score })), counts, candidates: cands.length, factIds: facts.map((f) => f.id), needsClaude: !!r.body, claudeBody: r.body || null, skip: r.skip || null } }];
`;

// ---- Elijah: one gap, one proof project -----------------------------------------------------------
const ELIJAH_CODE = HELPERS + `
const g = firstJson('Grace · qualify opportunity');
const grace = readClaude('Ask Claude · Grace');
const gaps = grace.ok ? (grace.data.top_gaps || []).slice(0, 3) : [];
const handoff = { from: 'career-studio-lead', to: ['development-hub-lead', 'site-builder'], opportunity: g.pick ? { title: g.pick.title, company: g.pick.company, url: g.pick.url, posted: g.pick.posted } : null, verdict: grace.ok ? grace.data.verdict : null, reason: grace.ok ? str(grace.data.reason) : null, requirements: grace.ok ? grace.data.requirements : [], gaps, error: grace.ok ? null : (g.skip || grace.error) };
let r = { skip: 'Grace handed over no gaps, so Claude was not called ($0).' };
if (gaps.length) {
  const SYSTEM = 'You are Elijah Brooks, Professional Development Specialist on Atlas. Grace qualified a posting and listed gaps. Pick the ONE gap a practical project closes best, and spec a project Khaneil can build alone in 14 days or less on free tiers, that a hiring manager for this posting would want to see. ' + OWNER_RULES
    + ' gap: copy one of the gaps exactly. project.days: 14 or less. build_steps: 3 to 6. acceptance_criteria: 3 to 5 checks anyone can verify. evidence_required: what Khaneil shows afterwards (a public repo, a short demo, a README with results).';
  const SCHEMA = s({ gap: T, why_this_gap: T, project: s({ name: T, summary: T, days: N, build_steps: A(T), acceptance_criteria: A(T), evidence_required: A(T) }), learning: A(T) });
  const brief = 'Posting: ' + handoff.opportunity.title + ' at ' + handoff.opportunity.company + '\\nVerdict: ' + handoff.verdict + ' (' + handoff.reason + ')\\nGaps Grace found:\\n' + gaps.map((x) => '- ' + x).join('\\n') + '\\n\\nRequirements already met or partial:\\n' + handoff.requirements.filter((q) => q.status !== 'gap').map((q) => '- ' + q.requirement + ' (' + q.status + ')').join('\\n');
  r = claudeBody(SYSTEM, brief, SCHEMA, 2000, 0.02);
}
return [{ json: { handoff, needsClaude: !!r.body, claudeBody: r.body || null, skip: r.skip || null } }];
`;

// ---- Nina: case study from verified release evidence --------------------------------------------
const NINA_CODE = HELPERS + `
const prev = firstJson('Elijah · pick gap and project');
const eli = readClaude('Ask Claude · Elijah');
const handoff = { from: 'development-hub-lead', to: ['site-builder', 'github-profile-manager'], gap: eli.ok ? str(eli.data.gap) : null, whyThisGap: eli.ok ? str(eli.data.why_this_gap) : null, project: eli.ok ? eli.data.project : null, learning: eli.ok ? eli.data.learning : [], error: eli.ok ? null : (prev.skip || eli.error) };
const prs = allJson('Merged pull requests').flatMap((x) => (Array.isArray(x) ? x : [x])).filter((p) => p && p.number && p.merged_at)
  .map((p) => ({ number: p.number, title: str(p.title).slice(0, 140), merged: String(p.merged_at).slice(0, 10), url: p.html_url }))
  .sort((a, b) => b.number - a.number).slice(0, 40);
const grace = prev.handoff || {};
let r = { skip: !grace.opportunity ? 'No opportunity from Grace, so Claude was not called ($0).' : 'No merged pull requests could be read, so there is no evidence to write from ($0).' };
if (grace.opportunity && prs.length) {
  const SYSTEM = 'You are Nina Petrova, website engineer for Khaneil\\'s portfolio site. Draft one case study about Atlas for the posting below, using ONLY the merged pull requests listed as evidence. ' + OWNER_RULES
    + ' Every result must cite one pull request number from the list (evidence_pr); never cite a number that is not listed. Aim the story at the posting\\'s requirements. No metrics that the list does not state. draft_markdown: 250 to 450 words with a title, the problem, what Khaneil built, and results that cite PRs as (#123). This is a draft for Khaneil to review; do not say it is published.';
  const SCHEMA = s({ title: T, angle: T, results: A(s({ claim: T, evidence_pr: N })), skills_shown: A(T), draft_markdown: T });
  const brief = 'Posting: ' + grace.opportunity.title + ' at ' + grace.opportunity.company + '\\nRequirements:\\n' + (grace.requirements || []).map((q) => '- ' + q.requirement).join('\\n') + '\\n\\nMerged pull requests in khaneilcampbell/ai-ops-atlas (verified release evidence):\\n' + prs.map((p) => '#' + p.number + ' (' + p.merged + '): ' + p.title).join('\\n');
  r = claudeBody(SYSTEM, brief, SCHEMA, 3000, 0.02);
}
return [{ json: { handoff, prs, needsClaude: !!r.body, claudeBody: r.body || null, skip: r.skip || null } }];
`;

// ---- Jordan: GitHub improvements, proposals only ------------------------------------------------
const JORDAN_CODE = HELPERS + `
const prev = firstJson('Nina · draft case study');
const nina = readClaude('Ask Claude · Nina');
const handoff = { from: 'site-builder', to: ['github-profile-manager'], caseStudy: nina.ok ? { title: str(nina.data.title), angle: str(nina.data.angle), results: nina.data.results, skills: nina.data.skills_shown } : null, error: nina.ok ? null : (prev.skip || nina.error) };
const repos = allJson('Public repositories').flatMap((x) => (Array.isArray(x) ? x : [x])).filter((x) => x && x.name).map((x) => ({ name: x.name, description: str(x.description).slice(0, 120), pushed: String(x.pushed_at || '').slice(0, 10), stars: x.stargazers_count || 0 }));
const eli = firstJson('Elijah · pick gap and project');
const project = prev.handoff && prev.handoff.project;
let r = { skip: !project ? 'No project from Elijah, so Claude was not called ($0).' : 'The repository list could not be read ($0).' };
if (project && repos.length) {
  const SYSTEM = 'You are Jordan Reyes, GitHub profile manager on Atlas. Propose at most 5 GitHub changes that make Khaneil\\'s profile show the proof project and the case study to a hiring manager for this posting. ' + OWNER_RULES
    + ' repo: an existing repository name from the list, or the new project repository (kind new_repo). kind: readme, pin, topics, new_repo or profile_readme. Each change says what and why it helps this posting. These are proposals; nothing is pushed until Khaneil approves.';
  const SCHEMA = s({ changes: A(s({ repo: T, kind: { type: 'string', enum: ['readme', 'pin', 'topics', 'new_repo', 'profile_readme'] }, change: T, why: T })), first_change: T });
  const brief = 'Posting: ' + ((eli.handoff && eli.handoff.opportunity) ? eli.handoff.opportunity.title + ' at ' + eli.handoff.opportunity.company : 'unknown') + '\\nProof project (not built yet): ' + project.name + ': ' + project.summary + '\\nCase study draft: ' + (handoff.caseStudy ? handoff.caseStudy.title : 'none') + '\\n\\nRepositories of khaneilcampbell:\\n' + repos.map((x) => '- ' + x.name + ' (pushed ' + x.pushed + '): ' + x.description).join('\\n');
  r = claudeBody(SYSTEM, brief, SCHEMA, 1500, 0.02);
}
return [{ json: { handoff, repos: repos.map((x) => x.name), needsClaude: !!r.body, claudeBody: r.body || null, skip: r.skip || null } }];
`;

// ---- Priya: fixed-rule checks, ladder, feedback; then the Library bodies ------------------------
const PRIYA_CODE = HELPERS + `
const now = new Date(), at = now.toISOString(), exec = String($execution.id);
const runUrl = 'https://khancam15.app.n8n.cloud/workflow/' + $workflow.id + '/executions/' + exec;
const G = firstJson('Grace · qualify opportunity'), E = firstJson('Elijah · pick gap and project'), Nn = firstJson('Nina · draft case study'), J = firstJson('Jordan · propose GitHub changes');
const grace = readClaude('Ask Claude · Grace'), eli = readClaude('Ask Claude · Elijah'), nina = readClaude('Ask Claude · Nina'), jordan = readClaude('Ask Claude · Jordan');
const factIds = new Set(G.factIds || []), prNums = new Set((Nn.prs || []).map((p) => p.number)), repoNames = new Set(J.repos || []);
const check = (label, pass, detail) => ({ label, pass: !!pass, detail: detail || '' });
const checks = {
  grace: !grace.ok ? [check('Grace produced a qualification', false, G.skip || grace.error)] : [
    check('a live posting with a link, newer than 30 days', G.pick && /^https?:/.test(G.pick.url) && Date.parse(G.pick.posted) > now.getTime() - 30 * 86400000, G.pick && G.pick.posted.slice(0, 10)),
    check('each requirement marked met, partial or gap', (grace.data.requirements || []).length > 0 && grace.data.requirements.every((q) => ['met', 'partial', 'gap'].includes(q.status)), (grace.data.requirements || []).length + ' requirements'),
    check('every met requirement cites a confirmed fact id', grace.data.requirements.filter((q) => q.status !== 'gap').every((q) => (q.fact_ids || []).length && q.fact_ids.every((id) => factIds.has(id))), grace.data.requirements.filter((q) => q.status !== 'gap').flatMap((q) => q.fact_ids || []).filter((id) => !factIds.has(id)).join(', ') || 'all cited ids exist'),
    check('a verdict', ['qualified', 'stretch', 'not_qualified'].includes(grace.data.verdict), grace.data.verdict),
  ],
  elijah: !eli.ok ? [check('Elijah produced a project', false, E.skip || eli.error)] : [
    check("one gap taken from Grace's list", (E.handoff.gaps || []).includes(str(eli.data.gap)), str(eli.data.gap)),
    check('a project of 14 days or less on free tiers', eli.data.project && eli.data.project.days > 0 && eli.data.project.days <= 14, eli.data.project && eli.data.project.days + ' days'),
    check('acceptance criteria and the evidence that proves it', eli.data.project && eli.data.project.acceptance_criteria.length >= 3 && eli.data.project.evidence_required.length >= 1),
  ],
  nina: !nina.ok ? [check('Nina produced a draft', false, Nn.skip || nina.error)] : [
    check("aimed at the posting's requirements", str(nina.data.angle).length > 0 && (G.pick ? true : false)),
    check('every result cites a merged pull request from the release evidence', (nina.data.results || []).length > 0 && nina.data.results.every((x) => prNums.has(Number(x.evidence_pr))), nina.data.results.filter((x) => !prNums.has(Number(x.evidence_pr))).map((x) => '#' + x.evidence_pr).join(', ') || nina.data.results.length + ' results, all cite real PRs'),
    check('marked draft until Khaneil approves publishing', true, 'Filed as a draft that needs approval'),
  ],
  jordan: !jordan.ok ? [check('Jordan produced proposals', false, J.skip || jordan.error)] : [
    check('changes only to repositories that exist, or one new repository for the project', (jordan.data.changes || []).length > 0 && jordan.data.changes.every((c) => c.kind === 'new_repo' || repoNames.has(c.repo)) && jordan.data.changes.filter((c) => c.kind === 'new_repo').length <= 1, jordan.data.changes.filter((c) => c.kind !== 'new_repo' && !repoNames.has(c.repo)).map((c) => c.repo).join(', ') || 'all repositories exist'),
    check('each change says why it helps this posting', jordan.data.changes.every((c) => str(c.why).length > 10)),
    check('nothing pushed until Khaneil approves', true, 'Proposals only; this workflow has no GitHub write step'),
  ],
};
const passed = (k) => checks[k].every((c) => c.pass);
const produced = ['grace', 'elijah', 'nina', 'jordan'].filter(passed);
const sent = G.pick ? allJson('Career applications').some((a) => String(a.job_url || '').toLowerCase().replace(/[?#].*$/, '').replace(/\\/+$/, '') === G.pick.url.toLowerCase().replace(/[?#].*$/, '').replace(/\\/+$/, '') && a.submitted_at) : false;
const ladder = [
  { step: 'executed', reached: true, evidence: 'n8n execution ' + exec },
  { step: 'task_completed', reached: produced.length === 4, evidence: produced.length + ' of 4 handoffs passed every check' },
  { step: 'deliverable_produced', reached: produced.length > 0, evidence: produced.join(', ') || 'none' },
  { step: 'deliverable_verified', reached: false, evidence: 'Khaneil has not approved any of them in the Library yet' },
  { step: 'outcome_achieved', reached: sent, evidence: sent ? 'Application recorded as submitted' : 'No application to this posting is recorded as sent' },
  { step: 'goal_advanced', reached: false, evidence: 'LS-001 has no verified measurement from this mission' },
];
const highest = [...ladder].reverse().find((l) => l.reached).step;
const costs = [grace, eli, nina, jordan].filter((x) => x.ok).map((x) => x.usage);
const costUsd = Math.round(costs.reduce((a, u) => a + u.costUsd, 0) * 1e6) / 1e6;
const verdict = sent ? 'Outcome reached: the application was sent.' : produced.length === 4 ? 'Deliverables produced and handed over; none verified by Khaneil, and the objective has not advanced yet.' : 'Mission incomplete: ' + (4 - produced.length) + ' of 4 handoffs failed a check.';
const nextActions = [];
if (G.pick) nextActions.push({ owner: 'Khaneil', action: 'Review Grace\\'s qualification of ' + G.pick.title + ' at ' + G.pick.company + ' and keep or drop the role.' });
if (passed('elijah')) nextActions.push({ owner: 'Khaneil', action: 'Approve or change Elijah\\'s proof project (' + eli.data.project.name + ', ' + eli.data.project.days + ' days) before building it.' });
if (passed('nina')) nextActions.push({ owner: 'Khaneil', action: 'Review Nina\\'s case study draft; publishing on the site stays your call.' });
if (passed('jordan')) nextActions.push({ owner: 'Khaneil', action: 'Approve Jordan\\'s first GitHub change: ' + str(jordan.data.first_change) });
nextActions.push({ owner: 'Khaneil', action: 'When you send the application, record it in Compass (LS-001) so Priya can count it.' });
const signal = sent ? 'keep' : produced.length === 4 ? 'needs_owner' : 'unblock';
const feedback = [
  { to: 'agent-operations-lead', signal, note: 'Compass mission: ' + verdict + ' Plan the next run after Khaneil reviews; do not start another opportunity until this one is sent or dropped.' },
  { to: 'atlas-executive', signal, note: 'Compass mission result: ' + highest.replace(/_/g, ' ') + '. ' + (signal === 'needs_owner' ? 'Waiting on Khaneil\\'s review.' : signal === 'unblock' ? 'A handoff failed; fix it before planning more.' : 'Keep the chain as it is.') },
];
const handoffs = { grace: E.handoff || null, elijah: Nn.handoff || null, nina: J.handoff || null, jordan: jordan.ok ? { from: 'github-profile-manager', to: [], changes: jordan.data.changes, firstChange: jordan.data.first_change } : null };
// ---- Markdown deliverables
const md = [];
const L = (title, lines) => '# ' + title + '\\n\\n' + lines.join('\\n') + '\\n';
const P = G.pick;
const graceMd = L('Qualified opportunity · AI Solutions Engineering', grace.ok ? ['Grace Mwangi, Personal & Career Strategist. Mission ' + MISSION + ', n8n execution ' + exec + '. Written by Claude Haiku from the posting and your confirmed facts.', '', '**' + P.title + '** at ' + P.company + ' (' + P.location + ', posted ' + P.posted.slice(0, 10) + ')', P.url, '', '**Verdict: ' + grace.data.verdict.replace('_', ' ') + '.** ' + str(grace.data.reason), '', '| Requirement | Must have | Status | Facts |', '|---|---|---|---|', ...grace.data.requirements.map((q) => '| ' + str(q.requirement).replace(/\\|/g, '/') + ' | ' + (q.must_have ? 'yes' : 'no') + ' | ' + q.status + ' | ' + ((q.fact_ids || []).join(', ') || '-') + ' |'), '', '**Gaps handed to Elijah:** ' + (grace.data.top_gaps || []).join('; '), '', 'Runners-up: ' + (G.runnersUp || []).map((x) => x.title + ' at ' + x.company).join('; '), '', 'Checked ' + G.counts.fetched + ' postings; ' + G.candidates + ' matched. Nothing was applied for.'] : ['No qualification this run: ' + (G.skip || grace.error)]);
const eliMd = L('Competency gap and proof project', eli.ok ? ['Elijah Brooks, Professional Development Specialist, from Grace\\'s handoff. Not built yet: Khaneil builds it after approving it.', '', '**Gap:** ' + str(eli.data.gap), str(eli.data.why_this_gap), '', '## ' + eli.data.project.name + ' (' + eli.data.project.days + ' days)', '', str(eli.data.project.summary), '', '### Build steps', ...eli.data.project.build_steps.map((x, i) => (i + 1) + '. ' + str(x)), '', '### Acceptance criteria', ...eli.data.project.acceptance_criteria.map((x) => '- [ ] ' + str(x)), '', '### Evidence to show afterwards', ...eli.data.project.evidence_required.map((x) => '- ' + str(x)), '', '### Learning', ...(eli.data.learning || []).map((x) => '- ' + str(x))] : ['No project this run: ' + (E.skip || eli.error)]);
const ninaMd = nina.ok ? '<!-- Draft for Khaneil to review. Not published. Mission ' + MISSION + ', n8n execution ' + exec + '. Every result cites a merged pull request. -->\\n\\n' + String(nina.data.draft_markdown).trim() + '\\n\\n---\\n\\nEvidence: ' + nina.data.results.map((x) => '#' + x.evidence_pr).join(', ') + ' in khaneilcampbell/ai-ops-atlas.\\n' : L('Case study draft', ['No draft this run: ' + (Nn.skip || nina.error)]);
const jordanMd = L('GitHub improvements (proposed)', jordan.ok ? ['Jordan Reyes, GitHub profile manager. Proposals only: nothing is pushed until Khaneil approves.', '', '**First change:** ' + str(jordan.data.first_change), '', ...jordan.data.changes.map((c, i) => (i + 1) + '. **' + c.repo + '** (' + c.kind.replace('_', ' ') + '): ' + str(c.change) + '. Why: ' + str(c.why))] : ['No proposals this run: ' + (J.skip || jordan.error)]);
const label = { grace: 'Grace: qualified opportunity', elijah: 'Elijah: gap and project', nina: 'Nina: case study draft', jordan: 'Jordan: GitHub plan' };
const priyaMd = L('Compass mission check · AI Solutions Engineering', ['Priya Raman, outcome verifier. Fixed rules, no model. n8n execution ' + exec + ', ' + at.slice(0, 16).replace('T', ' ') + ' UTC.', '', '**' + verdict + '**', '', '## Six steps', ...ladder.map((l) => '- ' + (l.reached ? 'Yes' : 'No') + ' · ' + l.step.replace(/_/g, ' ') + ': ' + l.evidence), '', '## Handoff checks', ...Object.keys(checks).flatMap((k) => ['', '**' + label[k] + '**: ' + (passed(k) ? 'passed' : 'failed'), ...checks[k].map((c) => '- ' + (c.pass ? 'Pass' : 'Fail') + ' · ' + c.label + (c.detail ? ' (' + c.detail + ')' : ''))]), '', '## Next actions', ...nextActions.map((a, i) => (i + 1) + '. ' + a.action), '', '## Resources', '- Claude Haiku: ' + costs.length + ' calls, $' + costUsd.toFixed(4) + ' (cap $0.08 a run, inside the $40 a month AI budget)', '- Reads only: Remotive, Grace\\'s job feed, career tables, GitHub merged PRs and repo list', '', 'Feedback sent to Yusuf (agent-operations-lead) and Atlas Executive: signal ' + signal + '. A workflow run is not an outcome; only an application Khaneil sends and records counts.']);
const src = (agent, task, project) => ({ agent, execution: 'compass-' + exec + '-' + task, workflow: $workflow.id, task: 'compass-mission', runUrl, project, producedAt: at, via: 'n8n' });
const art = (outputKey, id, title, mime, text, summary, needsOk) => ({ id, outputKey, title, mime, text, summary: summary.slice(0, 2000), requiresApproval: !!needsOk });
const bodies = [
  { source: src('career-studio-lead', 'grace', 'github-profile'), artifacts: [art('career-studio-lead:compass-opportunity', 'compass-opportunity.md', 'Compass mission · qualified opportunity', 'text/markdown', graceMd, P ? P.title + ' at ' + P.company + ': ' + (grace.ok ? grace.data.verdict : 'not qualified this run') : 'No posting this run', true)] },
  { source: src('development-hub-lead', 'elijah', 'github-profile'), artifacts: [art('development-hub-lead:compass-project', 'compass-project.md', 'Compass mission · gap and proof project', 'text/markdown', eliMd, eli.ok ? eli.data.project.name + ' closes: ' + str(eli.data.gap) : 'No project this run', true)] },
  { source: src('site-builder', 'nina', 'github-profile'), artifacts: [art('site-builder:compass-case-study-draft', 'compass-case-study-draft.md', 'Compass mission · case study (draft)', 'text/markdown', ninaMd, nina.ok ? str(nina.data.title) : 'No draft this run', true)] },
  { source: src('github-profile-manager', 'jordan', 'github-profile'), artifacts: [art('github-profile-manager:compass-github-plan', 'compass-github-plan.md', 'Compass mission · GitHub plan (proposed)', 'text/markdown', jordanMd, jordan.ok ? str(jordan.data.first_change) : 'No proposals this run', true)] },
  { source: src('atlas-health-monitor', 'priya', 'ai-ops-atlas'), artifacts: [
    art('atlas-health-monitor:compass-mission-check', 'compass-mission-check.md', 'Compass mission · outcome check', 'text/markdown', priyaMd, verdict, false),
    art('atlas-health-monitor:compass-mission-run', 'compass-mission-run.json', 'Compass mission · run record and handoffs', 'application/json', JSON.stringify({ schema: 'atlas/compass-mission-run-v1', mission: MISSION, execution: exec, at, highest, verdict, ladder, checks, handoffs, nextActions, feedback, costUsd }, null, 2), 'Highest step: ' + highest.replace(/_/g, ' '), false),
  ] },
  ...feedback.map((f) => ({ source: src(f.to, 'feedback', 'ai-ops-atlas'), artifacts: [art(f.to + ':compass-mission-feedback', 'compass-mission-feedback.json', 'Compass mission · result for planning', 'application/json', JSON.stringify({ schema: 'atlas/mission-feedback-v1', mission: MISSION, from: 'atlas-health-monitor', ...f, highest, verdict, nextActions, execution: exec, at }, null, 2), f.note, false)] })),
];
const usage = costs.map((u) => ({ at, provider: 'anthropic', model: u.model, agent: 'career-studio-lead', project: 'khaneilcampbell/khaneilcampbell', requests: 1, input_tokens: u.inputTokens, output_tokens: u.outputTokens, cost_usd: u.costUsd, cost_type: 'estimate' }));
return bodies.map((b, i) => ({ json: { body: b, usage: i === 0 ? usage : null, verdict, highest, costUsd } }));
`;

const byHand = trigger({ type: 'n8n-nodes-base.manualTrigger', version: 1, config: { name: 'Start mission (by hand)' } });
const getJson = (name, url) => node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name, executeOnce: true, onError: 'continueRegularOutput', parameters: { method: 'GET', url, options: { timeout: 30000 } } } });
const himaSe = getJson('Himalayas: solutions engineer', 'https://himalayas.app/jobs/api/search?q=solutions%20engineer&limit=50');
const himaAi = getJson('Himalayas: AI engineer', 'https://himalayas.app/jobs/api/search?q=ai%20engineer&limit=50');
const jobicy = getJson('Jobicy: AI jobs', 'https://jobicy.com/api/v2/remote-jobs?count=50&tag=ai');
const remotive = getJson('Remotive: software jobs', 'https://remotive.com/api/remote-jobs?category=software-dev&limit=100');
const table = (name, id, cached) => node({ type: 'n8n-nodes-base.dataTable', version: 1.1, config: { name, executeOnce: true, alwaysOutputData: true, parameters: { resource: 'row', operation: 'get', dataTableId: { __rl: true, mode: 'id', value: id, cachedResultName: cached }, returnAll: true } } });
const apps = table('Career applications', 'hFhMgfm236UyA8ii', 'career_applications');
const feedSoFar = table('Job feed so far', '4tWrfFjp0waukRJU', 'career_job_feed');
const facts = table('Verified facts', '8OMExF9yYdnHwwvj', 'career_verified_facts');
const ghGet = (name, url) => node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name, executeOnce: true, onError: 'continueRegularOutput', parameters: { method: 'GET', url, authentication: 'predefinedCredentialType', nodeCredentialType: 'githubOAuth2Api', sendHeaders: true, headerParameters: { parameters: [{ name: 'accept', value: 'application/vnd.github+json' }] }, options: { timeout: 30000 } }, credentials: { githubOAuth2Api: { id: 'iISaOB2UuBq5A7zz', name: 'GitHub account' } } } });
const prs = ghGet('Merged pull requests', 'https://api.github.com/repos/khaneilcampbell/ai-ops-atlas/pulls?state=closed&base=main&sort=updated&direction=desc&per_page=60');
const repos = ghGet('Public repositories', 'https://api.github.com/users/khaneilcampbell/repos?per_page=100&sort=pushed');
const code = (name, jsCode) => node({ type: 'n8n-nodes-base.code', version: 2, config: { name, executeOnce: true, parameters: { mode: 'runOnceForAllItems', jsCode } } });
const grace = code('Grace · qualify opportunity', GRACE_CODE);
const elijah = code('Elijah · pick gap and project', ELIJAH_CODE);
const nina = code('Nina · draft case study', NINA_CODE);
const jordan = code('Jordan · propose GitHub changes', JORDAN_CODE);
const priya = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Priya · check the mission', executeOnce: true, parameters: { mode: 'runOnceForAllItems', jsCode: PRIYA_CODE } } });
const cond = (name, test = '{{ $json.needsClaude }}') => ifElse({ version: 2.2, config: { name, parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' }, conditions: [{ leftValue: expr(test), operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' } } } });
const ask = (name) => node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name, onError: 'continueRegularOutput', parameters: { method: 'POST', url: 'https://api.anthropic.com/v1/messages', authentication: 'predefinedCredentialType', nodeCredentialType: 'anthropicApi', sendHeaders: true, headerParameters: { parameters: [{ name: 'anthropic-version', value: '2023-06-01' }] }, sendBody: true, specifyBody: 'json', jsonBody: expr('{{ JSON.stringify($json.claudeBody) }}'), options: { response: { response: { fullResponse: true, neverError: true } }, timeout: 120000 } }, credentials: { anthropicApi: { id: 'i2Qnw0322lJu6UAf', name: 'Anthropic (Benjaire)' } } } });
const ifGrace = cond('Qualify with Claude?');
const askGrace = ask('Ask Claude · Grace');
const ifElijah = cond('Plan with Claude?');
const askElijah = ask('Ask Claude · Elijah');
const ifNina = cond('Draft with Claude?');
const askNina = ask('Ask Claude · Nina');
const ifJordan = cond('Propose with Claude?');
const askJordan = ask('Ask Claude · Jordan');
const atlasPost = (name, url, body, once) => node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name, executeOnce: !!once, onError: 'continueRegularOutput', parameters: { method: 'POST', url, authentication: 'genericCredentialType', genericAuthType: 'httpBearerAuth', sendBody: true, specifyBody: 'json', jsonBody: expr(body), options: { response: { response: { fullResponse: true, neverError: true } }, timeout: 60000 } }, credentials: { httpBearerAuth: { id: 'Hs3VBO57UfcebZux', name: 'Atlas reports' } } } });
const saveLibrary = atlasPost('Save to Output Library', 'https://ai-ops-atlas.pages.dev/api/hooks/outputs', '{{ JSON.stringify($json.body) }}');
const ifCost = cond('Any Claude cost?', "{{ $('Priya · check the mission').first().json.costUsd > 0 }}");
const recordCost = atlasPost('Record Claude cost', 'https://ai-ops-atlas.pages.dev/api/hooks/usage', "{{ JSON.stringify({ records: $('Priya · check the mission').first().json.usage }) }}", true);

export default workflow('compass-mission', 'Compass · AI Solutions Engineering mission')
  .add(byHand).to(facts).to(apps).to(feedSoFar).to(himaSe).to(himaAi).to(jobicy).to(remotive).to(prs).to(repos).to(grace)
  .add(grace).to(ifGrace.onTrue(askGrace.to(elijah)).onFalse(elijah))
  .add(elijah).to(ifElijah.onTrue(askElijah.to(nina)).onFalse(nina))
  .add(nina).to(ifNina.onTrue(askNina.to(jordan)).onFalse(jordan))
  .add(jordan).to(ifJordan.onTrue(askJordan.to(priya)).onFalse(priya))
  .add(priya).to(saveLibrary).to(ifCost.onTrue(recordCost));
