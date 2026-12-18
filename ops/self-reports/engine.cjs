// Agent self-reports engine (docs/agent-self-reports.md). Plain JavaScript with no imports and no AI:
// the n8n workflow "Data Intelligence · Agent Self-Reports" pastes this whole file into its Build
// Reports Code node (ops/self-reports/build-n8n.mjs), and the tests and the synthetic preview load the same file,
// so what is tested is what runs. Everything here is a pure function of its inputs.
//
// Words that mean different things and are never mixed up:
//   "No data"        the agent has no workflow linked, so there is nothing to count
//   "0 runs"         its workflows were read and none ran in the window
//   "Not connected"  a source could not be read (no key, an error); its numbers are unknown, not zero
//   "Not documented" the catalog says nothing (budgets, limits)

const DEFAULT_TZ = 'America/New_York';
const DAY_START = 7 * 60, DAY_END = 21 * 60 + 30, STEP = 30, VISIT = 15;
const GITHUB_DAYS = 30, QUIET_DAYS = 7;
const NO_DATA = 'No data: no workflow linked';
const NOT_DOCUMENTED = 'Not documented';
const REVIEW_STATUS = 'Not reviewed: suggestion only, nothing was changed';

// ---------------------------------------------------------------- time, in the Atlas time zone

const partsCache = new Map();
function zonedParts(ms, tz) {
  let f = partsCache.get(tz);
  if (!f) { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }); partsCache.set(tz, f); }
  const o = {}; for (const p of f.formatToParts(new Date(ms))) o[p.type] = p.value;
  return { y: +o.year, mo: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute };
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const clock12 = (h, mi) => (h % 12 || 12) + ':' + String(mi).padStart(2, '0') + ' ' + (h < 12 ? 'AM' : 'PM');
const hourLabel = (h) => (h % 12 || 12) + ' ' + (h < 12 ? 'AM' : 'PM');
/** "16 Nov, 7:23 AM" in the zone; '' for no time. */
function fmtLocal(iso, tz) { if (!iso) return ''; const z = zonedParts(Date.parse(iso), tz); return z.d + ' ' + MONTHS[z.mo - 1] + ', ' + clock12(z.h, z.mi); }
/** "16 Nov 2026" in the zone. */
function fmtDay(ms, tz) { const z = zonedParts(ms, tz); return z.d + ' ' + MONTHS[z.mo - 1] + ' ' + z.y; }
/** "Sun 22 Nov 2026, 11:07 PM" in the zone. */
function fmtStamp(ms, tz) { const d = new Date(ms); const wd = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short' }).format(d); const z = zonedParts(ms, tz); return wd + ' ' + z.d + ' ' + MONTHS[z.mo - 1] + ' ' + z.y + ', ' + clock12(z.h, z.mi); }
const minOfDay = (iso, tz) => { const z = zonedParts(Date.parse(iso), tz); return z.h * 60 + z.mi; };
const hhmm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
function fmtDur(s) { if (s == null) return ''; return s < 90 ? Math.round(s) + ' s' : s < 5400 ? Math.round(s / 60) + ' min' : (s / 3600).toFixed(1) + ' h'; }
function median(xs) { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
const hashOf = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; } return h; };
const plural = (n, word) => n + ' ' + (n === 1 ? word : /[^aeiou]y$/.test(word) ? word.slice(0, -1) + 'ies' : word + 's');

// ---------------------------------------------------------------- schedules and report times

/** Busy windows (minutes of the day): each run 15 min either side (weight 1), each schedule time -20/+15 (weight 5). */
function busyOf(runs, schedules, tz) {
  const out = [];
  for (const r of runs) { if (!r.startedAt) continue; const s = minOfDay(r.startedAt, tz); const d = Math.max(1, Math.round((r.durationS || 0) / 60)); out.push({ from: s - 15, to: s + d + 15, w: 1 }); }
  for (const t of schedules) out.push({ from: t - 20, to: t + 15, w: 5 });
  return out;
}
function scoreSlot(slot, busy) {
  let score = 0;
  for (const b of busy) for (const shift of [-1440, 0, 1440]) {
    const from = b.from + shift, to = b.to + shift;
    if (slot < to && slot + VISIT > from) score += b.w * 3;
    else if (Math.min(Math.abs(slot - to), Math.abs(slot + VISIT - from)) <= 60) score += b.w;
  }
  return score;
}
/**
 * One report time per agent on a 30 minute grid from 07:00 to 21:30: the agent with the most history
 * picks first, lowest clash score wins, no two agents share a slot. More agents than slots: the rest
 * get "No free slot" instead of a clash.
 */
function pickSlots(agents) {
  const grid = []; for (let m = DAY_START; m <= DAY_END; m += STEP) grid.push(m);
  const taken = new Set(), result = {};
  const weight = (a) => a.busy.reduce((s, x) => s + x.w, 0);
  const order = [...agents].sort((a, b) => weight(b) - weight(a) || a.id.localeCompare(b.id));
  for (const a of order) {
    const free = grid.filter((m) => !taken.has(m));
    if (!free.length) { result[a.id] = { slot: '', score: null, reason: 'No free slot left on the grid: add slots or report less often' }; continue; }
    const typical = median(a.busy.filter((b) => b.w === 1).map((b) => b.from + 15));
    const target = typical == null ? 10 * 60 + (hashOf(a.id) % 8) * 30 : Math.min(DAY_END, Math.max(DAY_START, typical + 120));
    const best = free.map((m) => ({ m, s: scoreSlot(m, a.busy), d: Math.abs(m - target), h: hashOf(a.id + m) })).sort((x, y) => x.s - y.s || x.d - y.d || x.h - y.h)[0];
    taken.add(best.m);
    const reason = !a.busy.length ? 'No run history or schedule yet: a quiet default time'
      : best.s === 0 ? 'Clear of every run and schedule seen (none within an hour)'
      : 'Fewest overlaps with its runs and schedules (score ' + best.s + ')';
    result[a.id] = { slot: hhmm(best.m), score: best.s, reason };
  }
  return result;
}
/** Report times that two agents share, as "HH:MM: a, b" lines (the yaml and the trigger must not have any). */
function slotConflicts(slots) {
  const by = {}; for (const [id, t] of Object.entries(slots)) if (t) (by[t] = by[t] || []).push(id);
  return Object.entries(by).filter(([, ids]) => ids.length > 1).map(([t, ids]) => t + ': ' + ids.sort().join(', '));
}
/** Times of day (minutes, in `tz`) from a cron line. GitHub crons are UTC; n8n cron may carry seconds. */
function cronTimes(expr, cronZone, tz, maybeSeconds) {
  let f = String(expr || '').trim().split(/\s+/); if (maybeSeconds && f.length === 6) f = f.slice(1);
  if (f.length < 5) return [];
  const list = (s, max) => { const out = new Set(); for (const part of s.split(',')) { const [r, st] = part.split('/'); const step = Number(st || 1); let [a, b] = r === '*' ? [0, max - 1] : r.split('-').map(Number); if (b == null) b = st ? max - 1 : a; if (!Number.isFinite(a) || !Number.isFinite(b) || step < 1) return []; for (let v = a; v <= b; v += step) out.add(v); } return [...out]; };
  const mins = list(f[0], 60), hours = list(f[1], 24), out = [];
  for (const h of hours) for (const m of mins) {
    if (cronZone === 'UTC') { const z = zonedParts(Date.UTC(2026, 10, 23, h, m), tz); out.push(z.h * 60 + z.mi); } else out.push(h * 60 + m);
  }
  return out.length > 96 ? [] : out;
}
/** Schedule Trigger times (minutes of the day) of an n8n workflow. */
function n8nSchedules(wf, tz) {
  const out = [];
  for (const n of (wf && wf.nodes) || []) {
    if (n.type !== 'n8n-nodes-base.scheduleTrigger' || n.disabled) continue;
    for (const r of (n.parameters && n.parameters.rule && n.parameters.rule.interval) || []) {
      const min = Number(r.triggerAtMinute ?? 0) || 0, hr = Number(r.triggerAtHour ?? 0) || 0;
      if (r.field === 'hours') { const step = Math.max(1, Number(r.hoursInterval || 1)); for (let h = 0; h < 24; h += step) out.push(h * 60 + min); }
      else if (r.field === 'minutes') { const step = Math.max(5, Number(r.minutesInterval || 5)); for (let m = 0; m < 1440; m += step) out.push(m); }
      else if (r.field === 'cronExpression') out.push(...cronTimes(r.expression, 'local', tz, true));
      else out.push(hr * 60 + min);
    }
  }
  return out;
}
const scheduleLine = (label, times, suffix) => { const u = [...new Set(times)].sort((x, y) => x - y); return label + ': ' + u.slice(0, 6).map(hhmm).join(', ') + (u.length > 6 ? ' (' + u.length + ' a day)' : '') + (suffix || ''); };

// ---------------------------------------------------------------- runs from each source

function n8nRun(e, label) {
  const status = e.status === 'success' ? 'succeeded' : (e.status === 'error' || e.status === 'crashed') ? 'failed' : e.status === 'running' || e.status === 'waiting' || e.status === 'new' ? 'running' : (e.status || 'other');
  const mode = e.mode === 'trigger' ? 'scheduled' : e.mode === 'webhook' || e.mode === 'error' || e.mode === 'integrated' ? 'event' : e.mode === 'manual' ? 'manual' : 'other';
  return { source: 'n8n', workflow: label, startedAt: e.startedAt, durationS: e.stoppedAt && e.startedAt ? Math.max(0, (Date.parse(e.stoppedAt) - Date.parse(e.startedAt)) / 1000) : null, status, mode };
}
function githubRun(r, file) {
  const st = r.run_started_at || r.created_at;
  const status = r.status !== 'completed' ? 'running' : r.conclusion === 'success' ? 'succeeded' : ['failure', 'timed_out', 'startup_failure'].includes(r.conclusion) ? 'failed' : (r.conclusion || 'other');
  return { source: 'GitHub', workflow: file, startedAt: st, durationS: r.updated_at && st && status !== 'running' ? Math.max(0, (Date.parse(r.updated_at) - Date.parse(st)) / 1000) : null, status, mode: r.event === 'schedule' ? 'scheduled' : r.event === 'workflow_dispatch' ? 'manual' : 'event' };
}

// ---------------------------------------------------------------- recommendation rules

/** Every rule, in priority order. The id and the condition are shown with each recommendation. */
const RULES = [
  { id: 'failed-runs', condition: 'At least one failed run in the window' },
  { id: 'source-unavailable', condition: 'A linked workflow could not be read, so its runs are unknown' },
  { id: 'successes-not-kept', condition: 'An n8n workflow does not save successful executions' },
  { id: 'active-but-quiet', condition: 'Catalog says active, its workflows were read, and no run was seen in the last ' + QUIET_DAYS + ' days' },
  { id: 'drafts-as-operational', condition: 'Catalog says active but some of its n8n workflows are unpublished drafts' },
  { id: 'no-workflow', condition: 'No n8n or GitHub workflow is linked in the catalog' },
  { id: 'slow-run', condition: 'Longest run over 60 s and more than 3 times the median' },
  { id: 'mostly-manual', condition: 'At least 5 runs and more than half started by hand' },
  { id: 'memory-empty', condition: 'Atlas memory is connected and holds no lessons for its runs' },
  { id: 'dependency-failing', condition: 'Something its work depends on (another entry in the catalog) failed its latest run this cycle' },
  { id: 'relied-on-unproven', condition: 'Other entries depend on its work, but its successful runs cannot be seen (none in view, or successes not kept)' },
  { id: 'no-team', condition: 'The teams were read and no team lists this agent (src/catalog/essentialRoles.ts)' },
  { id: 'catalog-behind', condition: 'The newest run seen is more than 2 days after the last_run its catalog entries record' },
  { id: 'model-without-cap', condition: 'The catalog names an AI model for it but documents no budget or spend cap' },
  { id: 'outputs-undocumented', condition: 'Its registry entry lists no outputs, so its team lead cannot check what it delivers' },
];
const PRIORITY = { High: 0, Medium: 1, Low: 2 };
const ruleOf = (id) => RULES.find((r) => r.id === id);

// ---------------------------------------------------------------- team, organization and how the work flows

const CHART_DAYS = 14;
const AI_MODEL = /claude|sonnet|opus|haiku|gpt|gemini|llama|mistral/i;
/** The n8n workflows linked on the agent's own entry (not the automations it owns). */
const ownN8n = (a) => a.n8nOwn || (a.n8n || []).filter((id) => !(a.owned || []).some((o) => (o.n8n || []).includes(id)));
/**
 * Who works with whom, from the catalog and the teams in src/catalog/essentialRoles.ts (Agent Organization
 * 2.0). ctx.teams: [{ id (lead's agent id), name, purpose, agents }]; ctx.catalog: [{ id, name, agent, ownedBy,
 * status, deps }]. Both are optional: without them the report says the team and links are not read.
 */
function orgOf(agents, ctx) {
  const teams = ctx.teams || [], catalog = ctx.catalog || [];
  const teamOf = new Map(); for (const t of teams) for (const id of t.agents || []) if (!teamOf.has(id)) teamOf.set(id, t);
  // Skills run inside their team lead's run (essentialRoles.ts EssentialRole.skills): part of the lead's own work.
  const skillOf = new Map(); for (const t of teams) for (const id of t.skills || []) if (t.agents && t.agents[0]) skillOf.set(id, t.agents[0]);
  const entry = new Map(catalog.map((e) => [e.id, e]));
  for (const a of agents) { if (!entry.has(a.id)) entry.set(a.id, { id: a.id, name: a.name, agent: true, status: a.status, deps: a.deps || [] });
    for (const o of a.owned || []) if (!entry.has(o.id)) entry.set(o.id, { id: o.id, name: o.name, agent: false, ownedBy: a.id, status: o.status, deps: o.deps || [] }); }
  const ownerOf = (id) => { if (skillOf.has(id)) return skillOf.get(id); const e = entry.get(id); return !e ? null : e.agent ? e.id : e.ownedBy || null; };
  const nameOf = (id) => { const a = agents.find((x) => x.id === id); if (a) return a.name; const e = entry.get(id); return e ? e.name : id; };
  return { teams, teamsRead: teams.length > 0, catalogRead: catalog.length > 0, teamOf, skillOf, entry, ownerOf, nameOf, agents };
}
/** Runs of one catalog entry's own workflows (an agent or an automation it owns), when they were read this cycle. */
function entryRuns(agents, id, ctx) {
  for (const a of agents) {
    const own = a.id === id ? { n8n: ownN8n(a), gh: (a.gh || []).filter((g) => (g.entry || a.id) === id) } : (() => { const o = (a.owned || []).find((x) => x.id === id); return o ? { n8n: o.n8n || [], gh: (a.gh || []).filter((g) => g.entry === id) } : null; })();
    if (!own) continue;
    const runs = []; let read = 0, linked = 0;
    for (const w of own.n8n) { linked++; if (ctx.n8nErr && ctx.n8nErr.has(w)) continue; if (!ctx.execs.has(w) && !ctx.wf.has(w)) continue; read++; for (const e of ctx.execs.get(w) || []) if (e.startedAt) runs.push(n8nRun(e, w)); }
    for (const g of own.gh) { linked++; const k = g.repo + '/' + g.file; if ((ctx.ghErr && ctx.ghErr.has(k)) || !ctx.ghRuns.has(k)) continue; read++; for (const r of ctx.ghRuns.get(k) || []) runs.push(githubRun(r, g.file)); }
    runs.sort((x, y) => Date.parse(y.startedAt) - Date.parse(x.startedAt));
    return { linked, read, runs, failed: runs.filter((r) => r.status === 'failed').length, last: runs[0] || null };
  }
  return null;
}
/** One line about a linked entry's health this cycle, never a guess: unread entries say so. */
function healthOf(st, tz) {
  if (!st) return 'Not read this cycle';
  if (!st.linked) return 'No workflow linked';
  if (!st.read) return 'Not connected';
  if (!st.runs.length) return 'No runs in the window';
  return st.last.status === 'failed' ? 'Latest run failed ' + fmtLocal(st.last.startedAt, tz) : plural(st.runs.length, 'run') + ', ' + st.failed + ' failed, latest ' + st.last.status + ' ' + fmtLocal(st.last.startedAt, tz);
}
/** Team, place in the organization and cross-team links of one agent. */
function orgDetail(agent, org, ctx) {
  const tz = ctx.tz || DEFAULT_TZ;
  const team = org.teamOf.get(agent.id) || null;
  const skills = [...(org.skillOf || new Map()).entries()].filter(([, lead]) => lead === agent.id).map(([id]) => id);
  const work = new Set([agent.id, ...(agent.owned || []).map((o) => o.id), ...skills]);
  const teamName = (id) => { const t = org.teamOf.get(org.ownerOf(id)); return t ? t.name : org.teamsRead ? 'No team' : 'Team not read'; };
  const deps = [...new Set([...(agent.deps || []), ...(agent.owned || []).flatMap((o) => o.deps || [])])].filter((id) => !work.has(id));
  // Free-text dependencies (a runner, a token, a person) are not catalog entries: listed apart, never given a health.
  const needs = org.catalogRead ? deps.filter((id) => !org.entry.has(id)) : [];
  const dependsOn = deps.filter((id) => !needs.includes(id)).map((id) => { const owner = org.ownerOf(id), st = entryRuns(org.agents, id, ctx);
    return { id, name: org.nameOf(id), owner: owner ? org.nameOf(owner) : 'No owner in the catalog', team: org.entry.has(id) ? teamName(id) : 'Not in the catalog', crossTeam: !!(team && org.teamOf.get(owner) && org.teamOf.get(owner) !== team), status: (org.entry.get(id) || {}).status || '', health: healthOf(st, tz), failing: !!(st && st.last && st.last.status === 'failed'), lastFail: st && st.last && st.last.status === 'failed' ? st.last.startedAt : null }; });
  const dependents = [...org.entry.values()].filter((e) => !work.has(e.id) && e.status !== 'retired' && (e.deps || []).some((d) => work.has(d)))
    .map((e) => { const owner = org.ownerOf(e.id); return { id: e.id, name: e.name, owner: owner ? org.nameOf(owner) : 'No owner in the catalog', team: teamName(e.id), on: (e.deps || []).filter((d) => work.has(d)).map((d) => org.nameOf(d)), crossTeam: !!(team && org.teamOf.get(owner) && org.teamOf.get(owner) !== team) }; });
  const lead = team ? team.agents[0] : null;
  return { team: team ? team.name : org.teamsRead ? 'No team' : 'Team not read', teamPurpose: team ? team.purpose : '', lead: lead ? org.nameOf(lead) : '', isLead: lead === agent.id,
    members: team ? team.agents.filter((id) => id !== agent.id).map((id) => org.nameOf(id)) : [], commandLead: org.teams[0] ? org.nameOf(org.teams[0].agents[0]) : '', commandTeam: org.teams[0] ? org.teams[0].name : '',
    dependsOn, dependents, needs, skills: skills.map((id) => org.nameOf(id)) };
}
/** Runs per workflow, for the report's workflow table and flow diagram. */
function workflowsOf(agent, ctx) {
  const tz = ctx.tz || DEFAULT_TZ, out = [];
  const ownerName = (id) => { if (ownN8n(agent).includes(id)) return agent.name; const o = (agent.owned || []).find((x) => (x.n8n || []).includes(id)); return o ? o.name : agent.name; };
  const stat = (runs) => { const ok = runs.filter((r) => r.status === 'succeeded').length, bad = runs.filter((r) => r.status === 'failed').length; return { runs: runs.length, ok, bad, rate: ok + bad ? Math.round((ok / (ok + bad)) * 100) + '%' : '', last: runs[0] ? fmtLocal(runs[0].startedAt, tz) + ' · ' + runs[0].status : '', lastStatus: runs[0] ? runs[0].status : '' }; };
  for (const id of agent.n8n || []) {
    if (ctx.n8nErr && ctx.n8nErr.has(id)) { out.push({ name: 'n8n ' + id, source: 'n8n', owner: ownerName(id), state: 'Not connected (' + ctx.n8nErr.get(id) + ')', read: false }); continue; }
    const wf = ctx.wf.get(id), runs = (ctx.execs.get(id) || []).filter((e) => e.startedAt).map((e) => n8nRun(e, id)).sort((x, y) => Date.parse(y.startedAt) - Date.parse(x.startedAt));
    out.push({ name: wf ? wf.name : 'n8n ' + id, source: 'n8n', owner: ownerName(id), state: !wf ? 'Not read this cycle' : wf.active ? 'Published' : 'Draft', read: !!wf, ...(wf ? stat(runs) : {}) });
  }
  for (const g of agent.gh || []) {
    const k = g.repo + '/' + g.file, o = (agent.owned || []).find((x) => x.id === g.entry);
    if (ctx.ghErr && ctx.ghErr.has(k)) { out.push({ name: g.file, source: 'GitHub', owner: o ? o.name : agent.name, state: 'Not connected (' + ctx.ghErr.get(k) + ')', read: false }); continue; }
    const runs = (ctx.ghRuns.get(k) || []).map((r) => githubRun(r, g.file)).sort((x, y) => Date.parse(y.startedAt) - Date.parse(x.startedAt));
    out.push({ name: g.file, source: 'GitHub', owner: o ? o.name : agent.name, state: ctx.ghRuns.has(k) ? 'Active' : 'Not read this cycle', read: ctx.ghRuns.has(k), ...(ctx.ghRuns.has(k) ? stat(runs) : {}) });
  }
  return out;
}
/**
 * What the Atlas database (the memory service, server/data/agentReports.ts) recorded for an agent and the
 * automations it owns, counts only, over its window. Not connected says why; it never reads as zero.
 */
const DB_KEYS = ['runs', 'succeeded', 'failed', 'running', 'inputTokens', 'outputTokens', 'costUsd', 'memoryItems', 'memoryVerified', 'memoryToCheck', 'memoryProcedures', 'memoryLessons', 'feedback', 'feedbackPassed',
  'goalRuns', 'tasksAssigned', 'tasksCompleted', 'tasksFailed', 'tasksBlocked', 'tasksAwaitingApproval', 'goalTasks', 'deliverables', 'deliverablesVerified', 'approvalsPending'];
function databaseOf(agent, ctx) {
  const atlas = ctx.atlas || { connected: false, note: 'Not connected', by: new Map() };
  if (!atlas.connected) return { connected: false, note: atlas.note || 'Not connected', windowDays: null };
  const ids = [agent.id, ...(agent.owned || []).map((o) => o.id)];
  const later = (a, b) => (!a ? b || null : !b ? a : a > b ? a : b);
  const entries = ids.map((id) => [id, atlas.by.get(id)]).filter(([, x]) => x).map(([id, x]) => ({ id, name: id === agent.id ? agent.name : ((agent.owned || []).find((o) => o.id === id) || {}).name || id,
    ...Object.fromEntries(DB_KEYS.map((k) => [k, Number(x[k]) || 0])), lastRunAt: x.lastRunAt || null, lastFailureAt: x.lastFailureAt || null, memoryUpdatedAt: x.memoryUpdatedAt || null }));
  const total = Object.fromEntries(DB_KEYS.map((k) => [k, entries.reduce((n, e) => n + e[k], 0)]));
  total.costUsd = Math.round(total.costUsd * 10000) / 10000;
  // Newest deliverables by identifier (mission code, key, goal area): never titles or goal wording.
  const recentDeliverables = ids.flatMap((id) => { const x = atlas.by.get(id); return x && Array.isArray(x.recentDeliverables) ? x.recentDeliverables : []; })
    .filter((x) => x && x.mission && x.key).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))).slice(0, 8);
  return { connected: true, note: 'Connected', windowDays: atlas.windowDays || 30, workRecorded: !!atlas.workRecorded, ...total, recentDeliverables,
    lastRunAt: entries.reduce((m, e) => later(m, e.lastRunAt), null), lastFailureAt: entries.reduce((m, e) => later(m, e.lastFailureAt), null), memoryUpdatedAt: entries.reduce((m, e) => later(m, e.memoryUpdatedAt), null), entries };
}
/** Same text as src/data/records.ts DATABASE_HOST (a test keeps them equal). */
const DATABASE_HOST = 'Supabase Postgres · project "atlas" · via Cloudflare Hyperdrive';
/** Same link as src/data/records.ts DATABASE_URL: the Atlas project in the Supabase dashboard (sign-in required). */
const DATABASE_URL = 'https://supabase.com/dashboard/project/rbpvyoaggwysyrxwmndm';
/** Levels from src/registry/types.ts AUTONOMY_INFO (keep the labels in step). */
const AUTONOMY_LEVELS = ['Observe', 'Recommend', 'Approval required', 'Limited autonomous execution', 'Advanced orchestration'];
/** Evidence an agent needs before Khaneil considers a higher autonomy level. Fixed numbers, never a model's opinion. */
const AUTONOMY_MIN_RUNS = 10, AUTONOMY_MIN_RATE = 95;
/**
 * Where an agent stands on autonomy (Khaneil, 2026-12-04: "know more data when these agents become
 * autonomous"): its level and limits from the catalog, and a readiness checklist for the next level from
 * this cycle's evidence. Each check is Met, Not met or Unknown with its evidence. It never raises a level:
 * that stays Khaneil's decision.
 */
function autonomyOf(agent, f) {
  const level = Number.isInteger(agent.autonomy) && agent.autonomy >= 0 && agent.autonomy <= 4 ? agent.autonomy : null;
  const check = (id, label, state, evidence) => ({ id, label, state, evidence });
  const db = f.database || {};
  const checks = [
    !f.readable ? check('runs', 'At least ' + AUTONOMY_MIN_RUNS + ' runs seen', 'Unknown', f.linked ? 'Run source not read this cycle' : 'No workflow linked, so no runs can be counted')
      : check('runs', 'At least ' + AUTONOMY_MIN_RUNS + ' runs seen', f.runs >= AUTONOMY_MIN_RUNS ? 'Met' : 'Not met', plural(f.runs, 'run') + ' in the window'),
    f.successRate == null ? check('success', AUTONOMY_MIN_RATE + '% or more of finished runs succeeded', 'Unknown', f.readable ? 'No finished runs' : 'Runs not read')
      : check('success', AUTONOMY_MIN_RATE + '% or more of finished runs succeeded', f.successRate >= AUTONOMY_MIN_RATE ? 'Met' : 'Not met', f.successRate + '% succeeded'),
    !f.lastStatus ? check('latest', 'Latest run succeeded', 'Unknown', 'No run seen') : check('latest', 'Latest run succeeded', f.lastStatus === 'succeeded' ? 'Met' : 'Not met', 'Latest run ' + f.lastStatus),
    check('successes-kept', 'Successful runs are kept, so health can be proven', f.notKept.length ? 'Not met' : f.readable ? 'Met' : 'Unknown', f.notKept.length ? 'Not kept on ' + f.notKept.join(', ') : f.readable ? 'Successes visible' : 'Runs not read'),
    check('kill-switch', 'A documented way to stop it', agent.killSwitch ? 'Met' : 'Not met', agent.killSwitch ? String(agent.killSwitch).slice(0, 160) : 'kill_switch not in its catalog entry'),
    check('limits', 'Documented limits (caps or budget)', agent.caps || agent.budget ? 'Met' : 'Not met', String(agent.caps || agent.budget || 'caps and budget not in its catalog entry').slice(0, 160)),
    !db.connected ? check('records', 'Runs recorded in the Atlas database', 'Unknown', db.note || 'Atlas database not connected')
      : check('records', 'Runs recorded in the Atlas database', db.runs > 0 ? 'Met' : 'Not met', plural(db.runs, 'run') + ' recorded in ' + db.windowDays + ' days' + (db.feedback ? '; ' + db.feedbackPassed + ' of ' + db.feedback + ' reviews passed' : '')),
    check('team', 'A team lead reviews its work', f.team && !/^No team|not read/i.test(f.team) ? 'Met' : f.team === 'Team not read' ? 'Unknown' : 'Not met', f.team || 'Team not read'),
  ];
  const met = checks.filter((c) => c.state === 'Met').length, unknown = checks.filter((c) => c.state === 'Unknown').length;
  const next = level == null || level >= 4 ? null : level + 1;
  const verdict = level == null ? 'Autonomy level not documented in the catalog'
    : next == null ? 'Already at the highest level'
    : met === checks.length ? 'Evidence supports considering level ' + next + ' (' + AUTONOMY_LEVELS[next] + '). Khaneil decides.'
    : unknown ? met + ' of ' + checks.length + ' checks met, ' + unknown + ' unknown: not enough evidence for level ' + next + ' yet'
    : met + ' of ' + checks.length + ' checks met: stay at level ' + level + ' for now';
  return { level, label: level == null ? 'Not documented' : AUTONOMY_LEVELS[level], note: agent.autonomyNote || '', risk: agent.risk || '', killSwitch: agent.killSwitch || '', caps: agent.caps || '', budget: agent.budget || '',
    next, nextLabel: next == null ? '' : AUTONOMY_LEVELS[next], checks, met, unknown, verdict };
}
/** Runs per day for the last CHART_DAYS days and per hour of day, in the Atlas time zone. */
function seriesOf(runs, nowMs, tz) {
  const keyOf = (ms) => { const z = zonedParts(ms, tz); return z.y + '-' + z.mo + '-' + z.d; };
  const days = []; for (let i = CHART_DAYS - 1; i >= 0; i--) { const ms = nowMs - i * 86400000, z = zonedParts(ms, tz); days.push({ key: keyOf(ms), label: z.d + ' ' + MONTHS[z.mo - 1], ok: 0, bad: 0, other: 0 }); }
  const byKey = new Map(days.map((d) => [d.key, d])), hours = new Array(24).fill(0);
  for (const r of runs) { const ms = Date.parse(r.startedAt); hours[zonedParts(ms, tz).h]++; const d = byKey.get(keyOf(ms)); if (d) d[r.status === 'succeeded' ? 'ok' : r.status === 'failed' ? 'bad' : 'other']++; }
  return { days, hours };
}

// ---------------------------------------------------------------- one agent's report

/**
 * One agent's report from the reads of one cycle.
 * ctx: { nowMs, tz, wf: Map id->workflow|null, execs: Map id->executions[], n8nErr: Map id->message,
 *        ghRuns: Map key->runs[], ghTotal: Map key->total runs GitHub has, ghCron: Map key->cron[], ghErr: Map key->message,
 *        atlas: { connected, note, by: Map catalogId->counts }, n8nFrom: iso|null }
 * agent: { id, name, role, project, status, slot, budget, n8n: [ids], gh: [{repo,file}], owned: [{id}] }
 */
function agentReport(agent, ctx) {
  const tz = ctx.tz || DEFAULT_TZ, now = ctx.nowMs;
  const runs = [], schedules = [], scheduleText = [], drafts = [], published = [], notKept = [], unreadable = [];
  for (const id of agent.n8n || []) {
    if (ctx.n8nErr && ctx.n8nErr.has(id)) { unreadable.push('n8n ' + id + ' (' + ctx.n8nErr.get(id) + ')'); continue; }
    const wf = ctx.wf.get(id);
    const label = wf ? wf.name : id;
    if (wf) {
      if (wf.active) { published.push(label); const t = n8nSchedules(wf, tz); schedules.push(...t); if (t.length) scheduleText.push(scheduleLine(label, t)); } else drafts.push(label);
      if ((wf.settings || {}).saveDataSuccessExecution === 'none') notKept.push(label);
    }
    for (const e of ctx.execs.get(id) || []) if (e.startedAt) runs.push(n8nRun(e, label));
  }
  const ghFiles = [], ghCut = [], ghCutInfo = [];
  for (const g of agent.gh || []) {
    const k = g.repo + '/' + g.file; ghFiles.push(g.file);
    const total = ctx.ghTotal && ctx.ghTotal.get(k), got = (ctx.ghRuns.get(k) || []).length;
    if (total && total > got) { ghCut.push(g.file + ' (newest ' + got + ' of ' + total + ')'); ghCutInfo.push({ file: g.file, k, got, total }); }
    if (ctx.ghErr && ctx.ghErr.has(k)) { unreadable.push('GitHub ' + g.file + ' (' + ctx.ghErr.get(k) + ')'); continue; }
    for (const c of ctx.ghCron.get(k) || []) { const t = cronTimes(c, 'UTC', tz); schedules.push(...t); if (t.length) scheduleText.push(scheduleLine(g.file, t, ' (GitHub cron)')); }
    for (const r of ctx.ghRuns.get(k) || []) if (r.run_started_at || r.created_at) runs.push(githubRun(r, g.file));
  }
  runs.sort((x, y) => Date.parse(y.startedAt) - Date.parse(x.startedAt));
  const linked = (agent.n8n || []).length + (agent.gh || []).length;
  const readable = linked - unreadable.length;
  const state = !linked ? 'no-workflow' : !readable ? 'not-connected' : unreadable.length ? 'partial' : 'ok';
  const ok = runs.filter((r) => r.status === 'succeeded'), bad = runs.filter((r) => r.status === 'failed');
  // Exact totals for GitHub files with more runs than one page: GitHub's own counts per outcome (ctx.ghCount)
  // replace the sampled page in the figures; charts and timings still use the newest runs read.
  const tot = { runs: runs.length, ok: ok.length, bad: bad.length }, ghExact = [];
  for (const c of ghCutInfo) {
    const cnt = ctx.ghCount && ctx.ghCount.get(c.k); if (!cnt || !(cnt.success >= 0) || !(cnt.failure >= 0)) continue;
    const page = runs.filter((r) => r.source === 'GitHub' && r.workflow === c.file);
    tot.runs += c.total - page.length; tot.ok += cnt.success - page.filter((r) => r.status === 'succeeded').length; tot.bad += cnt.failure - page.filter((r) => r.status === 'failed').length;
    ghExact.push(c.file);
  }
  const finished = tot.ok + tot.bad;
  const durs = runs.map((r) => r.durationS).filter((d) => d != null && d >= 0);
  const md = median(durs), mx = durs.length ? Math.max(...durs) : null;
  const recent = runs.filter((r) => now - Date.parse(r.startedAt) < QUIET_DAYS * 86400000);
  const manual = runs.filter((r) => r.mode === 'manual').length, scheduled = runs.filter((r) => r.mode === 'scheduled').length, event = runs.filter((r) => r.mode === 'event').length;
  const hours = {}; for (const r of runs) { const h = zonedParts(Date.parse(r.startedAt), tz).h; hours[h] = (hours[h] || 0) + 1; }
  const busiest = runs.length >= 3 ? Object.entries(hours).sort((x, y) => y[1] - x[1] || x[0] - y[0]).slice(0, 3).map(([h, n]) => hourLabel(Number(h)) + ' (' + n + ')').join(', ') : '';
  const lastRun = runs[0], lastFail = bad[0];
  const successRate = finished ? Math.round((tot.ok / finished) * 100) : null;
  const live = state === 'no-workflow' ? 'No workflow linked' : state === 'not-connected' ? 'Not connected' : drafts.length && !published.length && !(agent.gh || []).length ? 'Draft (switched off)'
    : !recent.length ? 'Quiet: no runs in the last ' + QUIET_DAYS + ' days' : schedules.length && scheduled ? 'Scheduled' : manual > recent.length / 2 ? 'Manual' : 'Event-triggered';
  // Windows: n8n keeps what it keeps (back to ctx.n8nFrom); GitHub is read for GITHUB_DAYS.
  const windows = [];
  if ((agent.n8n || []).length) windows.push('n8n ' + (ctx.n8nFrom ? 'since ' + fmtDay(Date.parse(ctx.n8nFrom), tz) + ' (what n8n still keeps)' : 'retention unknown'));
  const ghCutLeft = ghCutInfo.filter((c) => !ghExact.includes(c.file)).map((c) => c.file + ' (newest ' + c.got + ' of ' + c.total + ')');
  if ((agent.gh || []).length) windows.push('GitHub last ' + GITHUB_DAYS + ' days' + (ghCutLeft.length ? ', newest runs only: ' + ghCutLeft.join(', ') : ''));
  const nOf = (src) => runs.filter((r) => r.source === src).length;
  const runsSeen = state === 'no-workflow' ? NO_DATA : state === 'not-connected' ? 'Not connected: ' + unreadable.join('; ')
    : [(agent.n8n || []).length ? nOf('n8n') + ' n8n' : '', (agent.gh || []).length ? (nOf('GitHub') + tot.runs - runs.length) + ' GitHub' : ''].filter(Boolean).join(' + ') + ' = ' + plural(tot.runs, 'run') + (state === 'partial' ? ' (some workflows not read)' : '');
  const atl = [agent.id, ...(agent.owned || []).map((o) => o.id)].map((id) => ctx.atlas.by.get(id)).filter(Boolean);
  const sum = (k) => atl.reduce((s, x) => s + (Number(x[k]) || 0), 0);
  const atlasText = (v) => (ctx.atlas.connected ? v : 'Not connected');

  // Stale-data warnings: what the numbers can't tell.
  const stale = [];
  if (!linked) stale.push('No workflow linked in the catalog: nothing to measure');
  if (unreadable.length) stale.push('Not read: ' + unreadable.join('; '));
  if (notKept.length) stale.push('Successful runs not kept (' + notKept.join(', ') + '): only failures show, so no failures seen does not mean healthy');
  if (readable && lastRun && now - Date.parse(lastRun.startedAt) > QUIET_DAYS * 86400000) stale.push('Last run seen ' + fmtLocal(lastRun.startedAt, tz) + ', over ' + QUIET_DAYS + ' days ago');
  if (readable && !runs.length) stale.push('No runs in the window: health unknown, not proven');
  if (drafts.length) stale.push('Draft workflows: ' + drafts.join(', '));
  if (ghCutLeft.length) stale.push('GitHub runs cut at one page: ' + ghCutLeft.join(', ') + ', so counts cover less than 30 days');

  // Recommendations from RULES, each with its evidence.
  const recs = [];
  const rec = (id, priority, text, evidence) => recs.push({ rule: id, condition: ruleOf(id).condition, priority, text, evidence });
  if (tot.bad && lastFail) rec('failed-runs', (successRate != null && successRate < 80) || (lastRun && lastRun.status === 'failed') ? 'High' : 'Medium', 'Review the failed run' + (tot.bad > 1 ? 's' : '') + ': the latest was ' + lastFail.workflow + ' (' + lastFail.source + ') at ' + fmtLocal(lastFail.startedAt, tz) + '.', plural(tot.bad, 'failed run') + ' of ' + finished + ' finished (' + successRate + '% succeeded)' + (lastRun.status === 'failed' ? '; the latest run failed' : ''));
  if (unreadable.length) rec('source-unavailable', 'Medium', 'Check the connection Atlas uses to read ' + unreadable.map((u) => u.replace(/ \(.*$/, '')).join(', ') + ', so its runs can be counted.', unreadable.join('; '));
  if (notKept.length) rec('successes-not-kept', 'Medium', 'In n8n, set "Save successful production executions" to Save for ' + notKept.join(', ') + ', so Atlas sees successes, not only failures.', 'saveDataSuccessExecution is "none" on ' + notKept.join(', '));
  if (agent.status === 'active' && readable && !recent.length && !(drafts.length && !published.length && !(agent.gh || []).length)) rec('active-but-quiet', 'Medium', 'Check that its trigger still fires, or set its catalog status to idle.', lastRun ? 'Last run ' + fmtLocal(lastRun.startedAt, tz) : 'No runs in the window (' + windows.join('; ') + ')');
  if (agent.status === 'active' && drafts.length) rec('drafts-as-operational', 'Low', 'Have its owner publish or retire ' + drafts.join(', ') + ': drafts never run on their own.', plural(drafts.length, 'draft workflow') + ' while the catalog says active');
  if (!linked) rec('no-workflow', 'Low', 'Link the automation it runs in the catalog, or document that it works only on request.', 'No n8n or GitHub workflow linked');
  if (md != null && mx > 60 && mx > 3 * md) rec('slow-run', 'Low', 'Review slow steps or timeouts: one run took ' + fmtDur(mx) + ' against a usual ' + fmtDur(md) + '.', 'Longest ' + fmtDur(mx) + ', median ' + fmtDur(md) + ' over ' + plural(durs.length, 'run'));
  if (runs.length >= 5 && manual / runs.length > 0.5) rec('mostly-manual', 'Low', 'Consider a schedule or event trigger: most runs were started by hand.', manual + ' of ' + runs.length + ' runs manual');
  // Organization and work-flow rules (need the teams and catalog, which a full cycle reads).
  const org = ctx.org ? orgDetail(agent, ctx.org, ctx) : null;
  const failingDep = org && org.dependsOn.find((d) => d.failing);
  if (failingDep) rec('dependency-failing', 'Medium', 'Its work depends on ' + failingDep.name + ' (owned by ' + failingDep.owner + ', ' + failingDep.team + '), whose latest run failed. Ask ' + failingDep.owner + ' to fix it first, or have this agent check it before relying on its output.', failingDep.name + ': latest run failed ' + fmtLocal(failingDep.lastFail, tz) + (failingDep.crossTeam ? '; a cross-team dependency' : ''));
  if (org && org.dependents.length && readable && (notKept.length || !ok.length)) rec('relied-on-unproven', 'Medium', plural(org.dependents.length, 'catalog entry') + (org.dependents.length === 1 ? ' depends' : ' depend') + ' on its work (' + org.dependents.slice(0, 3).map((d) => d.name).join(', ') + (org.dependents.length > 3 ? ', ...' : '') + '), but no successful run of it can be seen. ' + (notKept.length ? 'Keep successful executions in n8n' : 'Confirm it still runs') + ' so they can trust its output.', org.dependents.length + ' dependents; ' + (notKept.length ? 'successes not kept on ' + notKept.join(', ') : 'no successful run in the window'));
  if (ctx.org && ctx.org.teamsRead && org && org.team === 'No team') rec('no-team', 'Medium', 'Add it to a team in src/catalog/essentialRoles.ts so a team lead reviews its work.', 'Not listed in any of the ' + ctx.org.teams.length + ' teams');
  const recorded = [agent.lastRun, ...(agent.owned || []).map((o) => o.lastRun)].filter((v) => v && Number.isFinite(Date.parse(v))).map((v) => Date.parse(v));
  if (lastRun && recorded.length && Date.parse(lastRun.startedAt) - Math.max(...recorded) > 2 * 86400000) rec('catalog-behind', 'Low', 'Update last_run (and history) in its catalog entries to ' + fmtDay(Date.parse(lastRun.startedAt), tz) + ', so the dashboard tabs show its real activity.', 'Newest run seen ' + fmtLocal(lastRun.startedAt, tz) + '; catalog records ' + fmtDay(Math.max(...recorded), tz));
  if (agent.model && AI_MODEL.test(agent.model) && !agent.budget) rec('model-without-cap', 'Low', 'Document its spend cap in the catalog (budget), so Atlas can show it and the agent stops when it is reached.', 'Model: ' + String(agent.model).slice(0, 80) + '; budget not documented');
  if (Array.isArray(agent.outputs) && !agent.outputs.length) rec('outputs-undocumented', 'Low', 'List what it delivers under registry.responsibilities.outputs, so its team lead can check each output.', 'No outputs in its registry entry');
  if (ctx.atlas.connected && readable && runs.length && sum('memoryItems') === 0) rec('memory-empty', 'Low', 'Record a lesson in Atlas memory after a failure or a fix, so the next run starts from it.', '0 memory items for its runs');
  recs.sort((x, y) => PRIORITY[x.priority] - PRIORITY[y.priority]);

  // Numbers stay blank (never 0) when nothing could be counted; text columns say why.
  const missing = state === 'no-workflow' ? 'No data' : 'Not connected';
  const row = {
    agent_id: agent.id, agent: agent.name, role: agent.role, works_in: agent.project || '', reports_at_et: agent.slot || 'Not set',
    catalog_status: agent.status || NOT_DOCUMENTED, live_state: live, data_state: state === 'ok' ? 'Read' : state === 'partial' ? 'Partly read' : state === 'not-connected' ? 'Not connected' : 'No data',
    window: windows.join('; ') || 'None', runs_seen: runsSeen,
    runs_total: readable ? tot.runs : '', succeeded: readable ? tot.ok : '', failed: readable ? tot.bad : '', other: readable ? tot.runs - finished : '',
    success_rate: successRate == null ? (readable ? (tot.runs ? 'No finished runs' : 'No runs in the window') : missing) : successRate + '%',
    median_duration: fmtDur(md), longest_duration: fmtDur(mx),
    last_run: lastRun ? fmtLocal(lastRun.startedAt, tz) + ' · ' + lastRun.status + ' · ' + lastRun.source + ' ' + lastRun.workflow : readable ? 'None in the window' : missing,
    last_failure: lastFail ? fmtLocal(lastFail.startedAt, tz) + ' · ' + lastFail.source + ' ' + lastFail.workflow : readable ? 'None in the window' : missing,
    scheduled_runs: readable ? scheduled : '', event_runs: readable ? event : '', manual_runs: readable ? manual : '',
    busiest_hours_et: busiest || (readable ? 'Not enough runs (fewer than 3)' : missing),
    github_workflows: ghFiles.join(', ') || 'None linked', n8n_published: published.join(', ') || 'None', n8n_drafts: drafts.join(', ') || 'None',
    schedules_et: scheduleText.join(' | ') || (linked ? 'No schedule: events or by hand' : 'None'),
    atlas_runs: atlasText(sum('runs')), atlas_memory_items: atlasText(sum('memoryItems')), atlas_cost_usd: atlasText(sum('costUsd').toFixed(2)),
    memory_service: ctx.atlas.connected ? 'Connected' : ctx.atlas.note,
    budget: agent.budget || NOT_DOCUMENTED, stale_flags: stale.join(' · ') || 'None', recommendations: recs.length,
  };
  row.team = org ? org.team : 'Team not read';
  const series = seriesOf(runs, now, tz);
  const detail = { title: agent.title || agent.role, purpose: agent.purpose || '', problem: agent.problem || '', tasks: agent.tasks || [], tools: agent.tools || [], inputs: agent.inputs || [], outputs: agent.outputs || [],
    model: agent.model || '', runtime: agent.runtime || '', trigger: agent.trigger || '', org, workflows: workflowsOf(agent, ctx), days: series.days, hours: series.hours, readable: !!readable, state,
    mix: { scheduled, event, manual, other: runs.length - scheduled - event - manual }, database: databaseOf(agent, ctx) };
  detail.autonomy = autonomyOf(agent, { readable: !!readable, linked, runs: tot.runs, successRate, lastStatus: lastRun ? lastRun.status : '', notKept, database: detail.database, team: row.team });
  // Workforce intelligence: source health, completeness, canonical figures, role KPIs and the briefing.
  detail.reportId = reportIdOf(agent.id, now);
  detail.health = sourceHealthOf(agent, ctx, { notKept, ghCut: ghCutInfo, ghExact, unreadable });
  detail.completeness = completenessOf(detail.health);
  const db = detail.database || {};
  const blockers = (lastRun && lastRun.status === 'failed' ? 1 : 0) + unreadable.length + (db.connected && db.workRecorded ? (db.tasksBlocked || 0) : 0);
  const runSources = [(agent.gh || []).length ? 'GitHub Actions' : '', (agent.n8n || []).length ? 'n8n' : ''].filter(Boolean).join(', ');
  const fig = { readable: !!readable, linked, partial: state === 'partial' || ghCutLeft.length > 0, runs: tot.runs, ok: tot.ok, finished, successRate, database: db, windows: windows.join('; ') || 'None', runSources, blockerCount: blockers };
  detail.metrics = metricsOf(agent, ctx, fig);
  detail.evaluation = kpisOf(agent, fig);
  detail.layers = layersOf(agent, ctx, fig, detail);
  detail.briefing = briefingOf(agent.name, detail.metrics, detail.health, detail.evaluation, recs);
  detail.intelligence = intelligenceOf(agent, row, recs, detail, ctx, fig);
  return { row, recs, runs, schedules, busy: busyOf(runs, schedules, tz), detail };
}

// ---------------------------------------------------------------- workforce intelligence (Khaneil, 2026-12-05)
// Source health, data completeness, canonical metrics, role KPIs and a briefing for one agent, built only
// from this cycle's reads. Every figure says what it is, how it was worked out, over which window, from
// which source, when it was read and whether it could be read at all. Nothing here is guessed or written
// by a model: a figure that can't be proven says why instead of reading as zero.

/** Availability of a figure or a source. "zero" is never a status: a counted zero is "available" with value 0. */
const STATUS = {
  available: 'Available', partial: 'Partly available', unauthorized: 'Unauthorized', unavailable: 'Unavailable',
  stale: 'Stale', 'not-applicable': 'Not applicable', 'not-documented': 'Not documented', 'not-recorded': 'Not recorded yet',
};
const N8N_BASE = 'https://khancam15.app.n8n.cloud';
/** Minimum runs before a run-based KPI is judged (fewer is "not enough evidence"). */
const KPI_MIN_SAMPLE = 5;

/** The read status of the Atlas database from its note: a refused key is unauthorized, anything else unavailable. */
function databaseStatus(atlas) {
  if (atlas && atlas.connected) return 'available';
  return /HTTP 40[13]\b/.test(String((atlas && atlas.note) || '')) ? 'unauthorized' : 'unavailable';
}

/**
 * Where this agent's figures come from and whether each source could be read this cycle, with the reason
 * and links to the evidence. f: { notKept, ghCut, ghExact, unreadable }.
 */
function sourceHealthOf(agent, ctx, f) {
  const at = new Date(ctx.nowMs).toISOString(), out = [];
  const gh = agent.gh || [];
  if (gh.length) {
    const bad = gh.filter((g) => ctx.ghErr && ctx.ghErr.has(g.repo + '/' + g.file));
    const cutNotExact = f.ghCut.filter((c) => !f.ghExact.includes(c.file));
    const status = bad.length === gh.length ? 'unavailable' : bad.length || cutNotExact.length ? 'partial' : 'available';
    out.push({ source: 'GitHub Actions', status, label: STATUS[status], collectedAt: at, lastSuccessAt: status === 'unavailable' ? null : at, window: 'Last ' + GITHUB_DAYS + ' days',
      diagnostic: bad.length ? 'Not read: ' + bad.map((g) => g.file + ' (' + ctx.ghErr.get(g.repo + '/' + g.file) + ')').join('; ')
        : cutNotExact.length ? 'Counts cut at the newest 100 runs: ' + cutNotExact.map((c) => c.file).join(', ')
        : f.ghExact.length ? 'Totals exact from GitHub\'s own counts; charts show the newest 100 runs of ' + f.ghExact.join(', ') : plural(gh.length, 'workflow file') + ' read in full',
      evidence: gh.map((g) => ({ label: g.file, url: 'https://github.com/' + g.repo + '/actions/workflows/' + g.file })) });
  }
  const n8n = agent.n8n || [];
  if (n8n.length) {
    const bad = n8n.filter((id) => ctx.n8nErr && ctx.n8nErr.has(id));
    const status = bad.length === n8n.length ? 'unavailable' : bad.length || f.notKept.length ? 'partial' : 'available';
    out.push({ source: 'n8n executions', status, label: STATUS[status], collectedAt: at, lastSuccessAt: status === 'unavailable' ? null : at,
      window: ctx.n8nFrom ? 'Since ' + fmtDay(Date.parse(ctx.n8nFrom), ctx.tz || DEFAULT_TZ) + ' (what n8n still keeps)' : 'Retention unknown',
      diagnostic: bad.length ? 'Not read: ' + bad.map((id) => id + ' (' + ctx.n8nErr.get(id) + ')').join('; ')
        : f.notKept.length ? 'Failures only (successful runs not kept): ' + f.notKept.join(', ') : plural(n8n.length, 'workflow') + ' read with a read-only key',
      evidence: n8n.map((id) => { const w = ctx.wf.get(id); return { label: w ? w.name : id, url: N8N_BASE + '/workflow/' + id + '/executions' }; }) });
  }
  const dbs = databaseStatus(ctx.atlas);
  out.push({ source: 'Atlas database', status: dbs, label: STATUS[dbs], collectedAt: at, lastSuccessAt: dbs === 'available' ? at : null,
    window: dbs === 'available' ? 'Last ' + (ctx.atlas.windowDays || 30) + ' days' : 'None', diagnostic: dbs === 'available' ? (ctx.atlas.workRecorded ? 'Runs, memory, tasks, deliverables and approvals read' : 'Runs and memory read; mission tables not in the database yet') : (ctx.atlas && ctx.atlas.note) || 'Not connected',
    evidence: [{ label: DATABASE_HOST, url: DATABASE_URL }] });
  out.push({ source: 'Atlas catalog', status: 'available', label: STATUS.available, collectedAt: at, lastSuccessAt: at, window: 'Current main branch', diagnostic: 'Role, team, links, autonomy, KPIs and budget',
    evidence: [{ label: 'catalog on main', url: 'https://github.com/khaneilcampbell/ai-ops-atlas/tree/main/catalog' }] });
  return out;
}

/**
 * Data completeness: of the run and work sources this agent uses (not the catalog, which is always read),
 * how much could be read. Available counts 1, partly available 0.5, anything else 0.
 */
const COMPLETENESS_METHOD = 'Sources this agent uses, excluding the catalog: available = 1, partly available = 0.5, unavailable or unauthorized = 0; the sum over the number of sources.';
function completenessOf(health) {
  const used = health.filter((h) => h.source !== 'Atlas catalog');
  if (!used.length) return { pct: null, label: 'No sources to read', method: COMPLETENESS_METHOD, read: 0, of: 0 };
  const score = used.reduce((s, h) => s + (h.status === 'available' ? 1 : h.status === 'partial' ? 0.5 : 0), 0);
  const pct = Math.round((score / used.length) * 100);
  return { pct, label: pct + '% of ' + plural(used.length, 'source'), method: COMPLETENESS_METHOD, read: used.filter((h) => h.status === 'available').length, of: used.length };
}

/** One canonical figure. value null means it could not be counted; status says why. */
function metric(id, label, value, unit, method, window, source, freshness, status, note) {
  return { id, label, value: value == null ? null : value, unit, method, window, source, freshness, status, statusLabel: STATUS[status], note: note || '' };
}

/**
 * The executive figures. f: { readable, linked, runs, ok, bad, successRate, database, tz, nowMs, runSources }.
 * Run figures come from GitHub and n8n; work figures from the Atlas database; nothing is estimated.
 */
const SALES_METHOD = 'Live Stripe paid orders not fully refunded, from the Stripe-verified ledger (atlas.commerce_payments). Organization-wide: a sale is not credited to one agent. Runs, deliverables and suggestions never count';
/** Verified sales for the organization, from the payment ledger the Atlas database reports. Never a number the ledger doesn't hold. */
function salesMetric(ctx, at) {
  const a = ctx.atlas || {}, c = a.commerce, dbs = databaseStatus(a);
  const none = (status, note) => metric('commercial-outcomes', 'Verified sales', null, 'orders', SALES_METHOD, 'None', 'Payment ledger (Stripe-verified)', null, status, note);
  if (dbs !== 'available') return none(dbs, a.note || 'Atlas database not connected');
  if (!c) return none('not-recorded', 'The payment ledger (migration 0018) is not in the database yet, so sales are unavailable, not zero');
  if (!c.rowsEver) return none('not-recorded', 'The payment ledger has no rows yet: either nothing sold or Stripe was not reconciled into it, so this is unavailable, not zero');
  const cur = (c.currencies || []).length === 1 ? c.currencies[0].toUpperCase() : null;
  const net = cur ? cur + ' ' + (c.netCents / 100).toFixed(2) + ' net' : (c.currencies || []).length ? 'several currencies' : 'no amount';
  return metric('commercial-outcomes', 'Verified sales', c.liveOrders, 'orders', SALES_METHOD, 'Last ' + (c.windowDays || a.windowDays || 30) + ' days', 'Payment ledger (Stripe-verified)', at, 'available',
    net + (c.lastPaidOn ? '; last paid ' + c.lastPaidOn : '') + '. Organization-wide, not credited to this agent');
}

function metricsOf(agent, ctx, f) {
  const at = new Date(ctx.nowMs).toISOString(), db = f.database || {};
  const dbs = databaseStatus(ctx.atlas), dbWin = 'Last ' + (db.windowDays || 30) + ' days';
  const runStatus = !f.linked ? 'not-applicable' : !f.readable ? 'unavailable' : f.partial ? 'partial' : 'available';
  const runWin = f.windows || 'None';
  const work = (id, label, value, unit, method) => {
    if (dbs !== 'available') return metric(id, label, null, unit, method, 'None', 'Atlas database', null, dbs, (ctx.atlas && ctx.atlas.note) || '');
    if (!db.workRecorded) return metric(id, label, null, unit, method, dbWin, 'Atlas database', at, 'not-recorded', 'Mission tables not in the database yet');
    return metric(id, label, value, unit, method, dbWin, 'Atlas database', at, 'available');
  };
  const out = [
    work('tasks-assigned', 'Tasks assigned', db.tasksAssigned, 'tasks', 'Mission tasks assigned to this agent, created in the window'),
    work('tasks-completed', 'Tasks completed', db.tasksCompleted, 'tasks', 'Of those, tasks whose state is completed'),
    work('completion-rate', 'Task completion rate', db.tasksAssigned ? Math.round((db.tasksCompleted / db.tasksAssigned) * 100) : null, '%', 'Tasks completed / tasks assigned, rounded'),
    metric('workflow-success-rate', 'Workflow success rate', runStatus === 'available' || runStatus === 'partial' ? f.successRate : null, '%', 'Succeeded / (succeeded + failed) runs of every workflow it runs; runs still going are left out', runWin, f.runSources || 'GitHub Actions, n8n', at, f.successRate == null && (runStatus === 'available' || runStatus === 'partial') ? 'not-recorded' : runStatus, f.successRate == null && f.readable ? 'No finished runs in the window' : ''),
    metric('runs', 'Workflow runs', runStatus === 'available' || runStatus === 'partial' ? f.runs : null, 'runs', 'Runs of every workflow it runs and owns, from each source\'s own records', runWin, f.runSources || 'GitHub Actions, n8n', at, runStatus),
    work('verified-deliverables', 'Verified deliverables', db.deliverablesVerified, 'deliverables', 'Mission deliverables from its tasks marked verified (dry runs left out)'),
    work('goal-contributions', 'Goal contributions', (db.goalTasks || 0) + (db.goalRuns || 0), 'items', 'Its tasks whose mission serves a goal, plus its runs linked to a goal'),
    dbs === 'available' ? metric('pending-approvals', 'Pending approvals', db.approvalsPending || 0, 'approvals', 'Approvals its runs asked for that are still pending, any age', 'Now', 'Atlas database', at, 'available')
      : metric('pending-approvals', 'Pending approvals', null, 'approvals', 'Approvals its runs asked for that are still pending, any age', 'None', 'Atlas database', null, dbs, (ctx.atlas && ctx.atlas.note) || ''),
    metric('open-blockers', 'Open blockers', f.blockerCount, 'items', 'Failed latest runs, unreadable sources and blocked tasks found this cycle', 'This cycle', 'This report', at, 'available'),
    dbs === 'available' ? metric('execution-cost', 'Execution cost', db.costUsd || 0, 'USD', 'Sum of cost recorded on its runs in the Atlas database (billed model spend reported by the run)', dbWin, 'Atlas database', at, 'available', 'Subscription-covered work (Claude Code, n8n plan) is not billed per run and is not included')
      : metric('execution-cost', 'Execution cost', null, 'USD', 'Sum of cost recorded on its runs in the Atlas database', 'None', 'Atlas database', null, dbs, (ctx.atlas && ctx.atlas.note) || ''),
    metric('hours-saved', 'Estimated hours saved', null, 'hours', 'None: Atlas has no documented estimation method yet', 'None', 'No documented method', null, 'not-documented', 'Shown only once a documented method exists'),
  ];
  return out;
}

/** A target as a minimum success rate, from target_value or "At least N% of runs succeed"; null when it is not one. */
function rateTarget(k) {
  if (k.targetValue !== '' && k.targetValue != null && Number.isFinite(Number(k.targetValue)) && /%|succeed|success/i.test(k.target + ' ' + (k.unit || '%'))) return Number(k.targetValue);
  const m = String(k.target || '').match(/(\d{1,3})\s*%\s+of\s+(?:its\s+)?runs\s+succeed/i);
  return m ? Number(m[1]) : null;
}
/**
 * The agent's own KPIs from its catalog entry (registry.goals.kpis), each judged only where Atlas reads the
 * evidence: a reliability KPI with a success-rate target is judged from its runs once there are enough of
 * them. Every other KPI shows the related evidence (if any) and stays unscored rather than guessed.
 */
const SCORE_METHOD = 'Each KPI from the catalog is Met or Not met against its own target, from evidence Atlas reads (a run success rate from at least ' + KPI_MIN_SAMPLE + ' runs, or a figure the Atlas database records when the KPI names a measure). All KPIs weigh the same. The overall score is the share of KPIs met, shown only when every KPI could be judged.';
/**
 * Figures the Atlas database records that a catalog KPI may name as its `measure` (Business Operations
 * activation, Khaneil 2026-12-11). A KPI with a measure and a numeric target_value is judged from that
 * figure in the report window; any other KPI stays unscored rather than guessed. Mission figures need the
 * mission tables (workRecorded); the rest need only the database.
 */
const MEASURES = {
  verified_deliverables: { label: 'Verified deliverables', of: (db) => db.deliverablesVerified, mission: true },
  goal_contributions: { label: 'Goal contributions', of: (db) => (db.goalTasks || 0) + (db.goalRuns || 0), mission: true },
  reviews_passed: { label: 'Reviews passed by another agent', of: (db) => db.feedbackPassed, mission: false },
  verified_memory: { label: 'Memory items Khaneil verified', of: (db) => db.memoryVerified, mission: false },
  runs_last_30d: { label: 'Runs recorded', of: (db) => db.runs, mission: false },
  // Run-telemetry measures from src/registry/types.ts KPI_MEASURES: judged by kind below, not from the database.
  run_success_rate: null, avg_duration_minutes: null, month_spend_usd: null,
};
function kpisOf(agent, f) {
  const list = (agent.kpis || []).filter((k) => k && k.name);
  const db = f.database || {};
  const kpis = list.map((k) => {
    const base = { name: k.name, kind: k.kind || 'other', target: k.target || NOT_DOCUMENTED, basis: k.basis || '' };
    const evidence = f.readable && f.finished ? f.ok + ' of ' + f.finished + ' finished runs succeeded (' + f.successRate + '%), ' + f.windows : f.readable ? 'No finished runs in ' + f.windows : f.linked ? 'Run sources not read this cycle' : 'No workflow linked';
    if (k.measure && !(k.measure in MEASURES)) return { ...base, state: 'Not scored', evidence: 'Unknown measure ' + k.measure, sample: 0, why: 'measure must be one of ' + Object.keys(MEASURES).join(', ') };
    const ms = k.measure ? MEASURES[k.measure] : null;
    if (ms) {
      const t = Number(k.targetValue);
      if (!(k.targetValue !== '' && k.targetValue != null && Number.isFinite(t))) return { ...base, state: 'Not scored', evidence: ms.label + ' is recorded but the KPI has no numeric target_value', sample: 0, why: 'Add target_value to judge it' };
      if (!db.connected) return { ...base, state: 'Not enough evidence', evidence: 'Atlas database ' + (db.note || 'not connected'), sample: 0, why: ms.label + ' could not be read' };
      if (ms.mission && !db.workRecorded) return { ...base, state: 'Not enough evidence', evidence: 'Mission tables not in the database yet', sample: 0, why: ms.label + ' is not recorded yet' };
      const v = Number(ms.of(db)) || 0;
      return { ...base, state: v >= t ? 'Met' : 'Not met', evidence: ms.label + ': ' + v + ' in ' + (db.windowDays || 30) + ' days (Atlas database)', sample: v, why: 'Target at least ' + t + (k.unit ? ' ' + k.unit : '') };
    }
    if (k.kind === 'reliability') {
      const t = rateTarget(k);
      if (t == null) return { ...base, state: 'Not scored', evidence: 'Related: ' + evidence, sample: f.finished || 0, why: 'Target is not a run success rate, so Atlas can\'t judge it automatically' };
      if (!f.readable || f.finished < KPI_MIN_SAMPLE) return { ...base, state: 'Not enough evidence', evidence, sample: f.finished || 0, why: 'Fewer than ' + KPI_MIN_SAMPLE + ' finished runs' };
      return { ...base, state: f.successRate >= t ? 'Met' : 'Not met', evidence, sample: f.finished, why: 'Target ' + t + '% of runs succeed' };
    }
    return { ...base, state: 'Not scored', evidence: 'Atlas does not read ' + base.kind + ' evidence for this KPI yet', sample: 0, why: 'No evidence source connected' };
  });
  const judged = kpis.filter((k) => k.state === 'Met' || k.state === 'Not met');
  const score = kpis.length && judged.length === kpis.length ? Math.round((judged.filter((k) => k.state === 'Met').length / kpis.length) * 100) : null;
  return { kpis, score, method: SCORE_METHOD, judged: judged.length,
    verdict: !kpis.length ? 'No KPIs in its catalog entry' : score != null ? 'Overall ' + score + '% of KPIs met' : judged.length + ' of ' + plural(kpis.length, 'KPI') + ' could be judged: no overall score until every KPI has evidence' };
}

/**
 * Seven separate layers of one agent's standing (Khaneil's Business Operations brief, 2026-12-11):
 * infrastructure, execution, data completeness, KPI evidence, deliverable quality, organizational impact
 * and commercial outcomes. Each is read from its own source and never implies the next: a connected source
 * is not complete data, a run is not a deliverable, a deliverable is not a sale. A layer Atlas cannot read
 * says so instead of showing 0.
 */
const LAYERS = ['infrastructure', 'execution', 'data_completeness', 'kpi_evidence', 'deliverable_quality', 'organizational_impact', 'commercial_outcomes'];
function layersOf(agent, ctx, f, d) {
  const layer = (id, label, status, value, method, source, evidence) => ({ id, label, status, statusLabel: STATUS[status], value, method, source, evidence: evidence || '' });
  const health = d.health || [], db = f.database || {}, dbs = databaseStatus(ctx.atlas);
  const runSrc = health.filter((h) => h.source !== 'Atlas database' && h.source !== 'Atlas catalog');
  const bad = health.filter((h) => h.status !== 'available');
  // 1 infrastructure: can each source this agent uses be reached this cycle?
  const infra = !runSrc.length && dbs !== 'available' ? 'unavailable' : bad.length === 0 ? 'available' : bad.length === health.length ? 'unavailable' : 'partial';
  const l1 = layer('infrastructure', 'Infrastructure availability', infra, (health.length - bad.length) + ' of ' + plural(health.length, 'source') + ' reachable', 'Sources read this cycle (GitHub Actions, n8n, Atlas database, catalog): reachable or not', 'Source health', bad.map((h) => h.source + ' ' + h.label.toLowerCase()).join('; '));
  // 2 execution: did its workflows run and succeed?
  const exec = !f.linked ? 'not-applicable' : !f.readable ? 'unavailable' : f.finished ? 'available' : 'not-recorded';
  const l2 = layer('execution', 'Workflow execution reliability', exec, !f.linked ? 'No workflow linked' : !f.readable ? 'Runs not read' : f.finished ? f.successRate + '% of ' + plural(f.finished, 'finished run') + ' succeeded' : 'No finished runs in the window', 'Succeeded / (succeeded + failed) over every workflow it runs; a routine run counts as a run, never as work done', f.runSources || 'GitHub Actions, n8n', f.windows || '');
  // 3 data completeness: how much of what it uses could be read?
  const cp = d.completeness || {};
  const l3 = layer('data_completeness', 'Data completeness', cp.pct == null ? 'not-applicable' : cp.pct === 100 ? 'available' : cp.pct > 0 ? 'partial' : 'unavailable', cp.pct == null ? 'No sources to read' : cp.label, cp.method || COMPLETENESS_METHOD, 'Source health', '');
  // 4 KPI evidence: how many of its KPIs have an evidence source at all?
  const kp = (d.evaluation && d.evaluation.kpis) || [];
  const withEvidence = kp.filter((k) => k.state !== 'Not scored').length;
  const l4 = layer('kpi_evidence', 'KPI evidence completeness', !kp.length ? 'not-documented' : withEvidence === kp.length ? 'available' : withEvidence ? 'partial' : 'unavailable', !kp.length ? 'No KPIs in the catalog' : withEvidence + ' of ' + plural(kp.length, 'KPI') + ' with an evidence source; ' + kp.filter((k) => k.state === 'Met' || k.state === 'Not met').length + ' judged', 'KPIs from registry.goals.kpis that Atlas reads evidence for (a run success rate or a recorded measure); "Not scored" means no source yet', 'Catalog and Atlas database', kp.filter((k) => k.state === 'Not scored').map((k) => k.name).join('; '));
  // 5 deliverable quality: of its mission deliverables, how many were verified?
  const dq = dbs !== 'available' ? dbs : !db.workRecorded ? 'not-recorded' : 'available';
  const l5 = layer('deliverable_quality', 'Deliverable quality', dq, dq !== 'available' ? STATUS[dq] : (db.deliverablesVerified || 0) + ' of ' + plural(db.deliverables || 0, 'deliverable') + ' verified; ' + (db.feedbackPassed || 0) + ' of ' + plural(db.feedback || 0, 'review') + ' passed', 'Mission deliverables marked verified (dry runs left out) and reviews passed by a different agent, in the window', 'Atlas database', dq !== 'available' ? (ctx.atlas && ctx.atlas.note) || '' : '');
  // 6 organizational impact: work that served a goal, a mission task or a decision.
  const oi = dbs !== 'available' ? dbs : !db.workRecorded ? 'not-recorded' : 'available';
  const l6 = layer('organizational_impact', 'Organizational impact', oi, oi !== 'available' ? STATUS[oi] : plural((db.goalTasks || 0) + (db.goalRuns || 0), 'goal contribution') + ', ' + plural(db.tasksCompleted || 0, 'mission task') + ' completed, ' + plural(db.memoryVerified || 0, 'verified memory item'), 'Tasks whose mission serves a goal, runs linked to a goal, completed mission tasks and memory Khaneil verified; proposals and decisions are not read yet', 'Atlas database', '');
  // 7 commercial outcomes: verified sales only, from the Stripe-verified ledger. An empty or missing ledger never reads as 0.
  const sm = salesMetric(ctx, new Date(ctx.nowMs).toISOString());
  const l7 = layer('commercial_outcomes', 'Actual commercial outcomes', sm.status, sm.status === 'available' ? plural(sm.value, 'verified paid order') + ' (' + sm.note + ')' : 'Not read: ' + sm.note,
    'Only verified paid orders (Stripe) count, organization-wide; counts, deliverables and recommendations never do', sm.status === 'available' ? sm.source + ' · ' + sm.window : 'None connected', sm.status === 'available' ? '' : 'atlas.commerce_payments (migration 0018), filled from Stripe by commerce-payments/reconcile');
  return [l1, l2, l3, l4, l5, l6, l7];
}

/** A short briefing made only of figures in this report, each with its source. No model writes it. */
function briefingOf(name, metrics, health, evalu, recs) {
  const m = Object.fromEntries(metrics.map((x) => [x.id, x]));
  const lines = [];
  const runs = m.runs, rate = m['workflow-success-rate'];
  if (runs && runs.value != null) lines.push(name + '\'s workflows ran ' + plural(runs.value, 'time') + (rate && rate.value != null ? ', ' + rate.value + '% of finished runs succeeded' : '') + ' (' + runs.source + ', ' + runs.window + ').');
  else if (runs && runs.status === 'not-applicable') lines.push(name + ' has no workflow linked in the catalog, so there are no runs to count.');
  else lines.push('Runs could not be counted this cycle: ' + ((health.find((h) => h.source !== 'Atlas database' && h.status === 'unavailable') || {}).diagnostic || 'sources not read') + '.');
  const t = m['tasks-completed'];
  if (t && t.value != null) lines.push(plural(t.value, 'task') + ' completed of ' + m['tasks-assigned'].value + ' assigned, ' + m['verified-deliverables'].value + ' verified deliverables (Atlas database, ' + t.window + ').');
  else if (t) lines.push('Tasks, deliverables, goal links and cost: ' + (t.status === 'unauthorized' ? 'not read, because the Atlas database refused this workflow\'s key.' : t.status === 'not-recorded' ? 'not recorded yet, because the mission tables are not in the database.' : 'not read, because the Atlas database could not be reached.'));
  const weak = health.filter((h) => h.status !== 'available' && h.source !== 'Atlas database');
  if (weak.length) lines.push('Data gaps: ' + weak.map((h) => h.source + ' ' + h.label.toLowerCase()).join('; ') + '.');
  if (evalu && evalu.kpis.length) lines.push('KPIs: ' + evalu.verdict + '.');
  const top = recs.find((r) => r.priority === 'High') || recs[0];
  if (top) lines.push('First suggestion (' + top.priority + '): ' + top.text);
  return lines;
}

/** A stable id for one report: agent and the minute it was built (UTC). */
const reportIdOf = (agentId, nowMs) => 'WR-' + agentId + '-' + new Date(nowMs).toISOString().slice(0, 16).replace(/[-:T]/g, '');

// ---------------------------------------------------------------- Agent Intelligence Report (Khaneil, 2026-12-15)
// One canonical model per agent that the PDF, the workbook, the data file and the Atlas app all read, so
// they never disagree. It rearranges what this cycle read into ten standard sections; it adds no number
// of its own. Every statement carries a basis: Verified (a record Atlas read proves it), Reported (recorded
// but not verified), Estimate, Recommendation, or Unavailable (Atlas cannot read it, so it is not zero).
// A workflow run is execution, never a mission outcome or a business result.

const INTEL_SCHEMA = 'atlas.intelligence-report/3';
const PRODUCER = 'Atlas Data Intelligence Center', REPOSITORY = 'Atlas Intelligence Library', REPORT_TYPE = 'Agent Intelligence Report';
const BASIS = { verified: 'Verified', reported: 'Reported, not verified', estimate: 'Estimate', recommendation: 'Recommendation', unavailable: 'Unavailable' };
/** The ten sections, in order (ids are stable: the app and the tests use them). */
const SECTIONS = [
  ['summary', 'Executive intelligence summary'], ['alignment', 'Strategic goal and mission alignment'], ['kpis', 'Role-specific performance indicators'],
  ['accomplishments', 'Verified accomplishments and deliverables'], ['impact', 'Business and operational impact'], ['knowledge', 'Agent knowledge, competencies and lessons learned'],
  ['collaboration', 'Collaboration and organizational contributions'], ['risks', 'Risks, blockers and opportunities'], ['actions', 'Prioritized recommendations and next actions'],
  ['evidence', 'Supporting evidence and data provenance'],
];
/** What each strategic objective is, in Khaneil's words for Atlas. */
const OBJECTIVES = {
  atlas: 'Atlas strategic objectives: a reliable operating system that proves its own work',
  career: "Khaneil's career initiatives: opportunities, professional brand and the personal website",
  benjaire: "Benjaire's commercial success: products that sell, served well",
  finance: 'Financial visibility: read-only, every trade or transfer needs Khaneil',
};
/**
 * Role-specific indicators per team (src/catalog/essentialRoles.ts), so no two kinds of work are measured
 * by the same yardstick. Ids are figures from metricsOf or the extras in intelligenceOf; the first ones lead.
 */
const ROLE_PACKS = {
  'agent-operations-lead': { objective: 'atlas', focus: 'Turning goals into delegated, finished work', kpis: ['goal-contributions', 'tasks-completed', 'completion-rate', 'pending-approvals', 'open-blockers', 'workflow-success-rate'] },
  'career-studio-lead': { objective: 'career', focus: 'Career deliverables that serve a goal', kpis: ['verified-deliverables', 'goal-contributions', 'tasks-completed', 'reviews-passed', 'workflow-success-rate', 'runs'] },
  'commerce-operations-manager': { objective: 'benjaire', focus: 'Commercial work that reaches a verified sale', kpis: ['commercial-outcomes', 'verified-deliverables', 'pending-approvals', 'reviews-passed', 'workflow-success-rate', 'latest-run'] },
  'benjaire-product-lab': { objective: 'benjaire', focus: 'Research that leads to a product decision', kpis: ['verified-deliverables', 'reviews-passed', 'goal-contributions', 'commercial-outcomes', 'execution-cost', 'runs'] },
  'atlas-release-manager': { objective: 'atlas', focus: 'Reliable builds, reviews and releases', kpis: ['workflow-success-rate', 'failed-runs', 'latest-run', 'runs', 'open-blockers', 'verified-memory'] },
  'atlas-health-monitor': { objective: 'atlas', focus: 'Detection, health checks and incidents caught early', kpis: ['latest-run', 'workflow-success-rate', 'failed-runs', 'open-blockers', 'data-completeness', 'runs'] },
  'trade-desk': { objective: 'finance', focus: 'Accurate, read-only financial visibility', kpis: ['pending-approvals', 'workflow-success-rate', 'latest-run', 'execution-cost', 'open-blockers', 'runs'] },
};
const DEFAULT_PACK = { objective: 'atlas', focus: 'Dependable work in its role', kpis: ['workflow-success-rate', 'runs', 'verified-deliverables', 'goal-contributions', 'open-blockers', 'latest-run'] };
/** Which kind each suggestion rule is: something stopping work now, a risk to watch, or a chance to improve. */
const RISK_KIND = { 'failed-runs': 'risk', 'source-unavailable': 'blocker', 'successes-not-kept': 'risk', 'active-but-quiet': 'risk', 'drafts-as-operational': 'risk', 'no-workflow': 'opportunity',
  'slow-run': 'opportunity', 'mostly-manual': 'opportunity', 'memory-empty': 'opportunity', 'dependency-failing': 'blocker', 'relied-on-unproven': 'risk', 'no-team': 'risk',
  'catalog-behind': 'risk', 'model-without-cap': 'risk', 'outputs-undocumented': 'opportunity' };
/** A metric's basis from its status: a counted figure is verified, anything that could not be read is unavailable. */
const basisOfStatus = (st) => (st === 'available' || st === 'partial' ? 'verified' : 'unavailable');
const statement = (text, basis, evidence) => ({ text, basis, basisLabel: BASIS[basis], evidence: evidence || '' });
/** A file-safe name: "Connor Walsh" -> "Connor-Walsh". */
const fileSlug = (name) => String(name || 'Agent').normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-') || 'Agent';
/** The three document names (Khaneil, 2026-12-15). Keys and ids stay the same, so versions continue. */
function intelligenceNames(name) {
  const slug = fileSlug(name);
  return { pdf: { title: name + ' — Intelligence Report (PDF)', fileName: slug + '-Intelligence-Report.pdf' },
    xlsx: { title: name + ' — Intelligence Workbook (XLSX)', fileName: slug + '-Intelligence-Workbook.xlsx' },
    json: { title: name + ' — Intelligence Data (JSON)', fileName: slug + '-Intelligence-Data.json' } };
}

/** The canonical intelligence report for one agent, from this cycle's reads only. */
function intelligenceOf(agent, row, recs, d, ctx, f) {
  const tz = ctx.tz || DEFAULT_TZ, at = new Date(ctx.nowMs).toISOString();
  const o = d.org || null, db = d.database || {}, dbOk = !!db.connected, work = dbOk && !!db.workRecorded;
  const teamId = o && ctx.org ? ((ctx.org.teams || []).find((t) => t.name === o.team) || {}).id : null;
  const pack = ROLE_PACKS[teamId] || DEFAULT_PACK;
  const au = d.autonomy || {};
  const manager = !o || /^(No team|Team not read)$/.test(o.team) ? NOT_DOCUMENTED : !o.isLead ? o.lead : o.team === o.commandTeam ? 'Khaneil (owner)' : (o.commandLead || 'Khaneil') + ' (' + (o.commandTeam || 'Atlas Command Center') + ')';
  const profile = { agentId: agent.id, name: agent.name, position: d.title || agent.role || NOT_DOCUMENTED, department: o ? o.team : 'Team not read', manager,
    authorization: au.level == null ? NOT_DOCUMENTED : 'Level ' + au.level + ' · ' + au.label, authorizationLevel: au.level == null ? null : au.level, status: row.catalog_status,
    reportsAt: row.reports_at_et, objective: pack.objective, objectiveLabel: OBJECTIVES[pack.objective], focus: pack.focus };

  // Role-specific indicators: the pack's figures, each with its basis. Extras are worked out here from the same reads.
  const m = Object.fromEntries((d.metrics || []).map((x) => [x.id, x]));
  const dbWin = 'Last ' + (db.windowDays || 30) + ' days', runWin = f.windows || 'None';
  const runStatus = !f.linked ? 'not-applicable' : !f.readable ? 'unavailable' : f.partial ? 'partial' : 'available';
  const dbStatus = databaseStatus(ctx.atlas);
  const extra = {
    'failed-runs': metric('failed-runs', 'Failed runs', runStatus === 'available' || runStatus === 'partial' ? f.finished - f.ok : null, 'runs', 'Runs that ended failed, every workflow it runs and owns', runWin, f.runSources || 'GitHub Actions, n8n', at, runStatus),
    'latest-run': metric('latest-run', 'Latest run', d.workflows && f.readable ? (row.last_run && !/^None|^Not|^No/.test(row.last_run) ? row.last_run.split(' · ')[1] || row.last_run : 'none') : null, 'state', 'Outcome of the newest run seen', runWin, f.runSources || 'GitHub Actions, n8n', at, f.readable ? 'available' : runStatus),
    'reviews-passed': dbOk ? metric('reviews-passed', 'Reviews passed', db.feedbackPassed || 0, 'reviews', 'Reviews of its runs by another agent or Khaneil that passed (of ' + (db.feedback || 0) + ')', dbWin, 'Atlas database', at, 'available')
      : metric('reviews-passed', 'Reviews passed', null, 'reviews', 'Reviews of its runs that passed', 'None', 'Atlas database', null, dbStatus, db.note || ''),
    'verified-memory': dbOk ? metric('verified-memory', 'Verified knowledge items', db.memoryVerified || 0, 'items', 'Memory items Khaneil verified for this agent', 'Now', 'Atlas database', at, 'available')
      : metric('verified-memory', 'Verified knowledge items', null, 'items', 'Memory items Khaneil verified', 'None', 'Atlas database', null, dbStatus, db.note || ''),
    'data-completeness': metric('data-completeness', 'Data completeness', d.completeness && d.completeness.pct != null ? d.completeness.pct : null, '%', COMPLETENESS_METHOD, 'This cycle', 'Source health', at, d.completeness && d.completeness.pct != null ? 'available' : 'not-applicable'),
    'commercial-outcomes': salesMetric(ctx, at),
  };
  const pick = (id) => m[id] || extra[id];
  const kpis = pack.kpis.map(pick).filter(Boolean).map((x) => ({ ...x, basis: basisOfStatus(x.status), basisLabel: BASIS[basisOfStatus(x.status)] }));
  const catalogKpis = ((d.evaluation && d.evaluation.kpis) || []).map((k) => ({ name: k.name, kind: k.kind, target: k.target, state: k.state, evidence: k.evidence, why: k.why,
    basis: k.state === 'Met' || k.state === 'Not met' ? 'verified' : 'unavailable', basisLabel: BASIS[k.state === 'Met' || k.state === 'Not met' ? 'verified' : 'unavailable'] }));

  // Contributions: each answers the six questions. Deliverables first (outcomes), then execution (never an outcome).
  const goalText = (x) => (x.goalArea ? 'A ' + (x.goalPriority || '') + '-priority ' + x.goalArea + ' goal' + (x.goalStatus && x.goalStatus !== 'active' ? ' (' + x.goalStatus + ')' : '') : 'Mission ' + x.mission + ', not linked to a goal');
  const lessons = dbOk ? (db.memoryLessons || 0) : null;
  const learnedText = lessons == null ? 'Unavailable: Atlas memory not read' : lessons ? plural(lessons, 'lesson') + ' recorded in Atlas memory this period (' + (db.memoryVerified || 0) + ' verified items in all)' : 'No lesson recorded in Atlas memory';
  const topRec = recs[0];
  const contributions = [];
  for (const x of (work ? db.recentDeliverables || [] : [])) contributions.push({
    kind: 'deliverable', what: 'Delivered ' + x.key + ' v' + x.version + ' (' + String(x.format).toUpperCase() + ') for mission ' + x.mission, objective: goalText(x),
    value: x.verified ? 'Verified deliverable' : 'Not verified yet, so not counted as an outcome', learned: learnedText,
    evidence: 'Atlas database · mission ' + x.mission + ' · deliverable ' + x.key + ' v' + x.version + (x.createdAt ? ' · ' + fmtLocal(x.createdAt, tz) : ''),
    next: x.verified ? 'Use it in the mission it serves' : 'Review and verify it in Mission Control so it counts', basis: x.verified ? 'verified' : 'reported', basisLabel: BASIS[x.verified ? 'verified' : 'reported'] });
  if (work && db.tasksCompleted) contributions.push({ kind: 'tasks', what: 'Completed ' + plural(db.tasksCompleted, 'mission task') + ' of ' + db.tasksAssigned + ' assigned', objective: (db.goalTasks || 0) + ' of its tasks belong to a mission that serves a goal',
    value: 'Task completion ' + Math.round((db.tasksCompleted / Math.max(1, db.tasksAssigned)) * 100) + '%; a completed task is not a verified deliverable', learned: learnedText, evidence: 'Atlas database · mission_tasks · ' + dbWin,
    next: db.tasksBlocked ? 'Unblock ' + plural(db.tasksBlocked, 'task') : 'None required', basis: 'verified', basisLabel: BASIS.verified });
  if (f.readable && f.runs) contributions.push({ kind: 'execution', what: 'Ran its workflows ' + plural(f.runs, 'time') + (f.successRate != null ? ', ' + f.successRate + '% of finished runs succeeded' : ''), objective: 'Keeps ' + (o && o.team && !/^No team|not read/i.test(o.team) ? o.team : 'its') + ' work running (' + OBJECTIVES[pack.objective].split(':')[0] + ')',
    value: 'Execution only: a successful run is not a mission outcome or a business result', learned: learnedText, evidence: f.runSources + ' · ' + runWin,
    next: topRec ? topRec.text : 'None required', basis: 'verified', basisLabel: BASIS.verified });

  // Alignment: which objective and which goals the evidence connects it to.
  const goalAreas = {};
  for (const x of (work ? db.recentDeliverables || [] : [])) if (x.goalArea) goalAreas[x.goalArea] = (goalAreas[x.goalArea] || 0) + 1;
  const alignment = { objective: pack.objective, objectiveLabel: OBJECTIVES[pack.objective], focus: pack.focus, missions: [...new Set((work ? db.recentDeliverables || [] : []).map((x) => x.mission))],
    goalAreas: Object.entries(goalAreas).map(([area, n]) => ({ area, deliverables: n })),
    statements: !dbOk ? [statement('Goal and mission links could not be read: ' + (db.note || 'Atlas database not connected') + '.', 'unavailable', 'Atlas database')]
      : !work ? [statement('Mission tables are not in the Atlas database yet, so goal and mission links are not recorded.', 'unavailable', 'Atlas database')]
      : [statement(plural((db.goalTasks || 0) + (db.goalRuns || 0), 'piece') + ' of work linked to a goal (' + (db.goalTasks || 0) + ' mission tasks, ' + (db.goalRuns || 0) + ' runs) in the last ' + db.windowDays + ' days.', 'verified', 'Atlas database · ' + dbWin),
        statement(plural(db.tasksAssigned || 0, 'mission task') + ' assigned, ' + (db.tasksCompleted || 0) + ' completed, ' + (db.tasksBlocked || 0) + ' blocked, ' + (db.tasksAwaitingApproval || 0) + ' waiting for approval.', 'verified', 'Atlas database · ' + dbWin)],
    // Progress is its own share of mission work: tasks completed over tasks assigned (mission_tasks), never a guess per goal.
    progress: !work ? statement('Mission progress: unavailable, because the Atlas database mission tables could not be read.', 'unavailable', dbOk ? 'Mission tables not in the database yet' : 'Atlas database not read')
      : db.tasksAssigned ? statement('Mission progress: ' + db.tasksCompleted + ' of ' + plural(db.tasksAssigned, 'assigned mission task') + ' completed (' + Math.round((db.tasksCompleted / db.tasksAssigned) * 100) + '%)' + (db.tasksBlocked ? ', ' + db.tasksBlocked + ' blocked' : '') + '. Progress per goal is not scored.', 'verified', 'Atlas database · mission_tasks · ' + dbWin)
      : statement('Mission progress: no mission tasks assigned in the last ' + db.windowDays + ' days, so there is nothing to measure yet.', 'verified', 'Atlas database · mission_tasks · ' + dbWin) };

  // Impact: operational figures that were read, and business results only where a verified source exists.
  const val = (x) => (x.value == null ? 'Unavailable' : x.unit === '%' ? x.value + '%' : x.unit === 'USD' ? '$' + Number(x.value).toFixed(2) : String(x.value) + (x.unit && x.unit !== 'state' ? ' ' + x.unit : ''));
  const impactRow = (x, note) => ({ label: x.label, value: val(x), basis: basisOfStatus(x.status), basisLabel: BASIS[basisOfStatus(x.status)], source: x.source, window: x.window, note: note || x.note || '' });
  const impact = {
    operational: [pick('workflow-success-rate'), pick('runs'), pick('tasks-completed'), pick('verified-deliverables'), pick('execution-cost')].filter(Boolean).map((x) => impactRow(x)),
    business: [impactRow(extra['commercial-outcomes']), impactRow(m['hours-saved'] || metric('hours-saved', 'Estimated hours saved', null, 'hours', '', 'None', 'No documented method', null, 'not-documented'), 'No estimate is shown until Atlas has a documented method')],
    note: 'A workflow run, a task or a deliverable is not revenue or savings. Business results appear only from a verified source.' };

  // Knowledge and competencies.
  const knowledge = { memory: dbOk ? { items: db.memoryItems || 0, verified: db.memoryVerified || 0, toCheck: db.memoryToCheck || 0, procedures: db.memoryProcedures || 0, lessons: db.memoryLessons || 0, updatedAt: db.memoryUpdatedAt || null } : null,
    statements: [dbOk ? statement(plural(db.memoryItems || 0, 'memory item') + ': ' + (db.memoryVerified || 0) + ' verified, ' + (db.memoryToCheck || 0) + ' waiting to be checked, ' + (db.memoryProcedures || 0) + ' trusted procedures, ' + (db.memoryLessons || 0) + ' lessons.', 'verified', 'Atlas database · memory_items')
      : statement('Agent memory could not be read: ' + (db.note || 'Atlas database not connected') + '.', 'unavailable', 'Atlas database'),
      dbOk ? statement((db.feedback ? (db.feedbackPassed || 0) + ' of ' + db.feedback + ' reviews of its runs passed' : 'No review of its runs recorded') + ' in the last ' + (db.windowDays || 30) + ' days.', db.feedback ? 'verified' : 'unavailable', 'Atlas database · run_feedback') : null,
      statement('Competency levels: not assessed yet. Atlas Academy assessments are not recorded, so no knowledge score is shown.', 'unavailable', 'Atlas Academy (not live)')].filter(Boolean),
    skills: o ? o.skills || [] : [], tools: d.tools || [] };

  // Collaboration.
  const collaboration = o ? { team: o.team, teamPurpose: o.teamPurpose, manager, isLead: o.isLead, members: o.members, dependsOn: o.dependsOn.length, crossTeamDependsOn: o.dependsOn.filter((x) => x.crossTeam).length,
    reliedOnBy: o.dependents.length, crossTeamReliedOnBy: o.dependents.filter((x) => x.crossTeam).length, failingDependencies: o.dependsOn.filter((x) => x.failing).map((x) => x.name),
    links: [...o.dependsOn.slice(0, 6).map((x) => ({ direction: 'Depends on', name: x.name, owner: x.owner, team: x.team, crossTeam: x.crossTeam, health: x.health })), ...o.dependents.slice(0, 6).map((x) => ({ direction: 'Relied on by', name: x.name, owner: x.owner, team: x.team, crossTeam: x.crossTeam, health: '' }))],
    reviews: dbOk ? statement((db.feedback || 0) + ' reviews of its runs recorded', db.feedback ? 'verified' : 'unavailable', 'Atlas database') : statement('Reviews not read', 'unavailable', 'Atlas database') }
    : { team: 'Team not read', teamPurpose: '', manager, isLead: false, members: [], dependsOn: 0, crossTeamDependsOn: 0, reliedOnBy: 0, crossTeamReliedOnBy: 0, failingDependencies: [], links: [], reviews: statement('Not read', 'unavailable', '') };

  // Risks, blockers and opportunities, each from a rule with its evidence; plus the autonomy checks not yet met.
  const failedLatest = !!(row.last_run && /· failed ·/.test(row.last_run));
  const risks = recs.map((r) => ({ kind: r.rule === 'failed-runs' && failedLatest ? 'blocker' : RISK_KIND[r.rule] || 'risk', priority: r.priority, text: r.text, evidence: r.evidence, rule: r.rule }));
  // Run sources are covered by their rules; the Atlas database has none, so an unread database is listed here.
  for (const h of d.health || []) if (h.source === 'Atlas database' && h.status !== 'available') risks.push({ kind: 'risk', priority: 'Medium', text: 'Atlas database ' + h.label.toLowerCase() + ': goals, missions, deliverables and memory are unknown this cycle.', evidence: h.diagnostic, rule: 'source-health' });
  const order = { blocker: 0, risk: 1, opportunity: 2 };
  risks.sort((a, b) => order[a.kind] - order[b.kind] || PRIORITY[a.priority] - PRIORITY[b.priority]);

  const actions = recs.map((r, i) => ({ rank: i + 1, priority: r.priority, action: r.text, evidence: r.evidence, rule: r.rule, basis: 'recommendation', basisLabel: BASIS.recommendation, status: 'Suggested, not applied' }));
  if (au.next != null && au.checks) actions.push({ rank: actions.length + 1, priority: 'Low', action: 'Autonomy: ' + au.verdict, evidence: au.met + ' of ' + au.checks.length + ' readiness checks met', rule: 'autonomy', basis: 'recommendation', basisLabel: BASIS.recommendation, status: 'Khaneil decides' });

  // Executive summary: a verdict and the few points that matter, each with its basis.
  const verified = (db.deliverablesVerified || 0);
  const blockers = risks.filter((r) => r.kind === 'blocker').length;
  const verdict = !f.linked && !dbOk ? 'No evidence this period' : failedLatest || blockers ? 'Needs attention' : work && verified ? 'Delivering verified work' : f.readable && f.runs ? 'Operating; outcomes not yet proven' : 'No evidence this period';
  const points = [];
  if (f.readable && f.runs) points.push(statement((d.briefing || [])[0] || ('Ran ' + plural(f.runs, 'time') + '.'), 'verified', f.runSources + ' · ' + runWin));
  else points.push(statement(!f.linked ? 'No workflow is linked, so there are no runs to count.' : 'Runs could not be read this cycle.', 'unavailable', 'Run sources'));
  points.push(work ? statement(plural(verified, 'verified deliverable') + ' and ' + plural(db.tasksCompleted || 0, 'completed mission task') + ' in the last ' + db.windowDays + ' days.', 'verified', 'Atlas database')
    : statement('Deliverables and mission work: ' + (dbOk ? 'not recorded yet (mission tables missing).' : 'not read (' + (db.note || 'Atlas database not connected') + ').'), 'unavailable', 'Atlas database'));
  const sales = extra['commercial-outcomes'];
  if (pack.objective !== 'benjaire') points.push(statement('Serves ' + OBJECTIVES[pack.objective].split(':')[0] + '.', 'verified', 'Catalog team'));
  else if (sales.status === 'available') points.push(statement('Benjaire verified sales, organization-wide: ' + plural(sales.value, 'paid order') + ' in the ' + sales.window.toLowerCase() + ' (' + sales.note + ').', 'verified', sales.source));
  else points.push(statement('Benjaire verified sales: unavailable. ' + sales.note + '.', 'unavailable', sales.source));
  if (blockers) points.push(statement(plural(blockers, 'blocker') + ': ' + risks.filter((r) => r.kind === 'blocker')[0].text, 'verified', 'This report'));
  if (actions[0]) points.push(statement('First action: ' + actions[0].action, 'recommendation', actions[0].evidence));
  const summary = { verdict, headline: agent.name + ', ' + profile.position + ': ' + verdict.toLowerCase() + '.', points };

  // Evidence and provenance.
  const evidence = { sources: (d.health || []).map((h) => ({ source: h.source, status: h.label, window: h.window, detail: h.diagnostic, links: (h.evidence || []).map((e) => ({ label: e.label, url: e.url })) })),
    completeness: d.completeness || null, rules: ['A workflow run is execution, never a mission outcome or a business result.', 'Revenue, savings and knowledge scores appear only from a verified source; otherwise they read Unavailable. Mission progress is tasks completed over tasks assigned.', 'Suggestions are recommendations; nothing was changed by this report.', 'No AI wrote this report: every line comes from the records listed here.'],
    reportId: d.reportId, generatedAt: at };

  // Appendix: the repetitive execution detail, condensed.
  const appendix = { workflows: (d.workflows || []).map((w) => ({ name: w.name, source: w.source, owner: w.owner, state: w.state, runs: w.read ? w.runs : null, failed: w.read ? w.bad : null, rate: w.rate || '', last: w.last || '' })),
    schedules: row.schedules_et, runsSeen: row.runs_seen, window: row.window, median: row.median_duration, longest: row.longest_duration, busiest: row.busiest_hours_et, mix: d.mix, days: d.days, stale: row.stale_flags,
    autonomy: au.checks ? au.checks.map((k) => ({ check: k.label, state: k.state, evidence: k.evidence })) : [] };

  return { schema: INTEL_SCHEMA, producer: PRODUCER, repository: REPOSITORY, type: REPORT_TYPE, reportId: d.reportId, generatedAt: at, names: intelligenceNames(agent.name),
    profile, summary, alignment, kpis, catalogKpis, contributions, impact, knowledge, collaboration, risks, actions, evidence, appendix };
}

// ---------------------------------------------------------------- the cycle

/** Where every number came from: name, collection time, coverage, retention, availability. */
function sourcesOf(ctx, agents, extra) {
  const tz = ctx.tz || DEFAULT_TZ, at = new Date(ctx.nowMs).toISOString(), to = fmtDay(ctx.nowMs, tz);
  const n8nIds = [...new Set(agents.flatMap((a) => a.n8n || []))], ghKeys = [...new Set(agents.flatMap((a) => (a.gh || []).map((g) => g.repo + '/' + g.file)))];
  const n8nBad = n8nIds.filter((id) => ctx.n8nErr && ctx.n8nErr.has(id)).length, ghBad = ghKeys.filter((k) => ctx.ghErr && ctx.ghErr.has(k)).length;
  const avail = (n, bad) => (!n ? 'Not used' : !bad ? 'Available' : bad === n ? 'Unavailable' : 'Partly available (' + bad + ' of ' + n + ' not read)');
  const rows = [
    { source: 'Atlas catalog', holds: 'Agents, status, owned automations, links, budgets', collected_at: at, coverage: 'Current main branch', retention: 'Git history (permanent)', availability: (extra && extra.catalog) || 'Available', note: plural(agents.length, 'agent') },
    { source: 'n8n executions', holds: 'Runs, durations, modes; workflow published or draft, schedules, saving settings', collected_at: at, coverage: ctx.n8nFrom ? fmtDay(Date.parse(ctx.n8nFrom), tz) + ' to ' + to : 'No executions seen', retention: ctx.n8nFrom ? 'About ' + Math.max(1, Math.round((ctx.nowMs - Date.parse(ctx.n8nFrom)) / 86400000)) + ' days (oldest execution n8n still keeps)' : 'Unknown', availability: avail(n8nIds.length, n8nBad), note: plural(n8nIds.length, 'workflow') + ' read with a read-only key; workflows that do not save successes show only failures' },
    { source: 'GitHub Actions', holds: 'Workflow runs and cron schedules', collected_at: at, coverage: fmtDay(ctx.nowMs - GITHUB_DAYS * 86400000, tz) + ' to ' + to, retention: 'Last ' + GITHUB_DAYS + ' days read (GitHub keeps longer)', availability: avail(ghKeys.length, ghBad), note: plural(ghKeys.length, 'workflow file') + ', read only, newest 100 runs per file' + (ctx.ghTotal ? ' (' + ghKeys.filter((k) => (ctx.ghTotal.get(k) || 0) > (ctx.ghRuns.get(k) || []).length).length + ' cut short)' : '') },
    { source: 'Atlas records (memory service)', holds: 'Runs, failures, tokens, cost, memory items and feedback per agent (counts only)', collected_at: at, coverage: ctx.atlas.connected ? 'Last ' + (ctx.atlas.windowDays || 30) + ' days' : 'None', retention: ctx.atlas.connected ? 'Database (permanent)' : 'Unknown until connected', availability: ctx.atlas.connected ? 'Available' : 'Not connected', note: ctx.atlas.note },
    { source: 'Teams and links', holds: 'Each agent\'s team and lead (src/catalog/essentialRoles.ts), and who depends on whom (catalog dependencies)', collected_at: at, coverage: 'Current main branch', retention: 'Git history', availability: (ctx.teams || []).length ? 'Available' : 'Not connected', note: (ctx.teams || []).length ? plural(ctx.teams.length, 'team') + ', ' + plural((ctx.catalog || []).length, 'catalog entry') : 'Teams not read: team, lead and cross-team links show as not read' },
    { source: 'Report times', holds: 'Each agent\'s daily report time', collected_at: at, coverage: 'Current', retention: 'Git history', availability: 'Available', note: (extra && extra.slotSource) || 'catalog/workspace/self-reports.yaml' },
  ];
  return rows;
}
function countsOf(rows, recs) {
  const n = (k) => rows.reduce((s, r) => s + (typeof r[k] === 'number' ? r[k] : 0), 0);
  const fin = n('succeeded') + n('failed');
  const by = (s) => rows.filter((r) => r.data_state === s).length;
  return { agents: rows.length, runs: n('runs_total'), succeeded: n('succeeded'), failed: n('failed'), successRate: fin ? Math.round((n('succeeded') / fin) * 100) : null,
    read: by('Read') + by('Partly read'), noData: by('No data'), notConnected: by('Not connected'), withRuns: rows.filter((r) => typeof r.runs_total === 'number' && r.runs_total > 0).length,
    recs: recs.length, high: recs.filter((r) => r.priority === 'High').length, medium: recs.filter((r) => r.priority === 'Medium').length, low: recs.filter((r) => r.priority === 'Low').length,
    stale: rows.filter((r) => r.stale_flags && r.stale_flags !== 'None').length };
}
/** Workbook "Workflow Recommendations" rows. */
function recRows(reports, nowIso) {
  return reports.flatMap((r) => r.recs.map((x) => ({ rec_key: r.row.agent_id + ':' + x.rule, agent_id: r.row.agent_id, agent: r.row.agent, priority: x.priority, rule: x.rule, condition: x.condition, evidence: x.evidence, suggested_change: x.text, review_status: REVIEW_STATUS, last_seen: nowIso })));
}

// ---------------------------------------------------------------- PDF (Helvetica, Letter, no outside service)

/** Width and height of a baseline or progressive JPEG, and its colour components; null if it is not one. */
function jpegInfo(buf) {
  if (!buf || buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const m = buf[i + 1], len = buf.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xc2) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7), comps: buf[i + 9] };
    i += 2 + len;
  }
  return null;
}
const PALETTE = { ink: '#1F2933', deep: '#0F3D2E', teal: '#0F766E', mint: '#ECFDF5', pale: '#E6F4EE', grey: '#6B7280', line: '#D1D5DB', soft: '#F3F4F6', ok: '#15803D', bad: '#B91C1C', warn: '#B45309', info: '#1D4ED8', other: '#9CA3AF' };

function buildPdf(c) {
  const tz = c.tz || DEFAULT_TZ, P = PALETTE;
  const W = 612, H = 792, X0 = 44, X1 = W - 44;
  const pages = []; let ops = [], y = 0;
  const lat = (s) => String(s == null ? '' : s).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/→/g, '->').replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
  const esc = (s) => lat(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const rgb = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');
  const n1 = (v) => v.toFixed(1);
  const widthOf = (s, size, bold) => lat(s).length * size * (bold ? 0.56 : 0.5);
  const fit = (s, size, maxW, bold) => { let t = lat(s); if (widthOf(t, size, bold) <= maxW) return t; while (t.length > 1 && widthOf(t + '...', size, bold) > maxW) t = t.slice(0, -1); return t + '...'; };
  const text = (x, yy, s, size, bold, color) => ops.push('BT /' + (bold ? 'F2' : 'F1') + ' ' + size + ' Tf ' + rgb(color || P.ink) + ' rg ' + n1(x) + ' ' + n1(yy) + ' Td (' + esc(s) + ') Tj ET');
  const textC = (cx, yy, s, size, bold, color) => text(cx - widthOf(s, size, bold) / 2, yy, s, size, bold, color);
  const rect = (x, yy, w, h, color) => ops.push(rgb(color) + ' rg ' + [x, yy, w, h].map(n1).join(' ') + ' re f');
  const box = (x, yy, w, h, stroke, fill, lw) => ops.push((fill ? rgb(fill) + ' rg ' : '') + rgb(stroke) + ' RG ' + (lw || 0.8) + ' w ' + [x, yy, w, h].map(n1).join(' ') + ' re ' + (fill ? 'B' : 'S'));
  const line = (x1, y1, x2, y2, color, lw, dash) => ops.push('q ' + rgb(color) + ' RG ' + (lw || 0.8) + ' w ' + (dash ? '[2 2] 0 d ' : '') + [x1, y1].map(n1).join(' ') + ' m ' + [x2, y2].map(n1).join(' ') + ' l S Q');
  const arrow = (x1, y1, x2, y2, color) => { line(x1, y1, x2, y2, color, 0.9); const a = Math.atan2(y2 - y1, x2 - x1), L = 5; ops.push(rgb(color) + ' rg ' + [x2, y2].map(n1).join(' ') + ' m ' + [x2 - L * Math.cos(a - 0.45), y2 - L * Math.sin(a - 0.45)].map(n1).join(' ') + ' l ' + [x2 - L * Math.cos(a + 0.45), y2 - L * Math.sin(a + 0.45)].map(n1).join(' ') + ' l f'); };
  const circlePath = (cx, cy, r) => { const k = 0.5523 * r; return [cx + r, cy].map(n1).join(' ') + ' m ' + [cx + r, cy + k, cx + k, cy + r, cx, cy + r].map(n1).join(' ') + ' c ' + [cx - k, cy + r, cx - r, cy + k, cx - r, cy].map(n1).join(' ') + ' c ' + [cx - r, cy - k, cx - k, cy - r, cx, cy - r].map(n1).join(' ') + ' c ' + [cx + k, cy - r, cx + r, cy - k, cx + r, cy].map(n1).join(' ') + ' c'; };
  const dot = (cx, cy, r, color) => ops.push(rgb(color) + ' rg ' + circlePath(cx, cy, r) + ' f');
  const wrap = (s, size, maxW, bold) => { const words = lat(s).split(/\s+/), lines = []; let cur = ''; for (const w of words) { const t = cur ? cur + ' ' + w : w; if (widthOf(t, size, bold) > maxW && cur) { lines.push(cur); cur = w; } else cur = t; } if (cur) lines.push(cur); return lines.length ? lines : ['']; };
  // Portraits: one image object each, drawn in a circle; initials when there is no picture.
  const images = [];
  const imageOf = {};
  for (const [id, b64] of Object.entries(c.portraits || {})) { try { const buf = Buffer.from(String(b64), 'base64'), info = jpegInfo(buf); if (info && (info.comps === 3 || info.comps === 1)) { imageOf[id] = 'Im' + (images.length + 1); images.push({ name: imageOf[id], buf, ...info }); } } catch (e) { /* no picture */ } }
  const initials = (name) => lat(name).split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const portrait = (id, name, cx, cy, r) => {
    dot(cx, cy, r + 2, '#FFFFFF');
    if (imageOf[id]) ops.push('q ' + circlePath(cx, cy, r) + ' W n ' + n1(2 * r) + ' 0 0 ' + n1(2 * r) + ' ' + n1(cx - r) + ' ' + n1(cy - r) + ' cm /' + imageOf[id] + ' Do Q');
    else { dot(cx, cy, r, P.teal); textC(cx, cy - r * 0.28, initials(name), r * 0.8, true, '#FFFFFF'); }
  };
  const footer = () => { text(X0, 24, 'Atlas · Data Intelligence Center · agent self-reports · ' + c.stamp + '. Deterministic counts, no AI. Recommendations are suggestions; nothing was changed.', 6.5, false, P.grey); text(X1 - 30, 24, 'Page ' + (pages.length + 1), 7, false, P.grey); };
  const links = []; // [page index, x, y, w, h, uri]: clickable areas, written as Link annotations
  const link = (x, yy, w, h, uri) => links.push([pages.length, x, yy, w, h, uri]);
  const newPage = () => { if (ops.length) { footer(); pages.push(ops.join('\n')); } ops = []; y = H - 50; };
  const need = (h) => { if (y - h < 48) newPage(); };
  const para = (s, size, bold, color, x, maxW) => { size = size || 9; x = x == null ? X0 : x; maxW = maxW || X1 - x; for (const l of wrap(s, size, maxW, bold)) { need(size * 1.35); text(x, y, l, size, bold, color); y -= size * 1.35; } };
  const heading = (s, keep) => { need(30 + (keep || 0)); y -= 10; para(s, 13, true, P.deep); y -= 4; };
  const sub = (s, keep) => { need(18 + (keep || 0)); y -= 4; para(s, 9.5, true, P.deep); y -= 2; };
  const bullets = (items, size) => { for (const it of items) { const ls = wrap(it, size || 8, X1 - X0 - 14); need(ls.length * 10.5); dot(X0 + 4, y + 2.5, 1.4, P.teal); ls.forEach((l, j) => text(X0 + 12, y - j * 10.5, l, size || 8)); y -= ls.length * 10.5; } };

  // ------------------------------------------------------------ charts (drawn, never filled in with guesses)
  /** Stacked bars of runs per day: green succeeded, red failed, grey other. Unread or no data draws an empty frame that says why. */
  const dayChart = (d, x, top, w, h, empty) => {
    text(x, top, 'Runs per day, last ' + d.days.length + ' days (New York)', 8, true, P.deep);
    const y0 = top - h - 14, ch = h - 14;
    const max = Math.max(0, ...d.days.map((v) => v.ok + v.bad + v.other));
    line(x, y0, x + w, y0, P.line, 0.6);
    if (empty || !max) { textC(x + w / 2, y0 + ch / 2, empty || 'No runs in the last ' + d.days.length + ' days', 8, false, P.grey); }
    const top1 = Math.max(1, max), bw = w / d.days.length;
    if (max) { for (const g of [0.5, 1]) { const gy = y0 + ch * g; line(x, gy, x + w, gy, P.soft, 0.4); text(x - 14, gy - 2, String(Math.round(top1 * g)), 6, false, P.grey); } }
    d.days.forEach((v, i) => {
      const bx = x + i * bw + bw * 0.18, bwi = bw * 0.64; let yy = y0;
      if (!empty) for (const [n, col] of [[v.ok, P.ok], [v.bad, P.bad], [v.other, P.other]]) { if (!n) continue; const hh = (n / top1) * ch; rect(bx, yy, bwi, hh, col); yy += hh; }
      if (i % 2 === 0 || d.days.length <= 7) textC(x + i * bw + bw / 2, y0 - 9, v.label.split(' ')[0], 6, false, P.grey);
    });
    let lx = x; for (const [lab, col] of [['Succeeded', P.ok], ['Failed', P.bad], ['Other', P.other]]) { rect(lx, y0 - 21, 6, 6, col); text(lx + 9, y0 - 20, lab, 6.5, false, P.grey); lx += 52; }
  };
  /** Runs by hour of day (24 bars). */
  const hourChart = (d, x, top, w, h, empty) => {
    text(x, top, 'When it runs: runs by hour of day (New York)', 8, true, P.deep);
    const y0 = top - h - 14, ch = h - 14, max = Math.max(0, ...d.hours), bw = w / 24;
    line(x, y0, x + w, y0, P.line, 0.6);
    if (empty || !max) textC(x + w / 2, y0 + ch / 2, empty || 'No runs to place', 8, false, P.grey);
    if (!empty && max) d.hours.forEach((n, i) => { if (n) rect(x + i * bw + bw * 0.15, y0, bw * 0.7, (n / max) * ch, P.teal); });
    for (const hh of [0, 6, 12, 18]) text(x + hh * bw, y0 - 9, hourLabel(hh), 6, false, P.grey);
    if (!empty && max) text(x + w - 40, top, 'peak ' + max, 6.5, false, P.grey);
  };
  /** One bar split by how runs started. */
  const mixBar = (d, x, top, w, empty) => {
    text(x, top, 'How runs start', 8, true, P.deep);
    const m = d.mix, total = m.scheduled + m.event + m.manual + m.other, by = top - 20;
    if (empty || !total) { box(x, by, w, 10, P.line); textC(x + w / 2, by + 2, empty || 'No runs', 7, false, P.grey); return; }
    let xx = x; const parts = [['Scheduled', m.scheduled, P.teal], ['Event', m.event, P.info], ['By hand', m.manual, P.warn], ['Other', m.other, P.other]];
    for (const [, n, col] of parts) { if (!n) continue; const ww = (n / total) * w; rect(xx, by, ww, 10, col); xx += ww; }
    let lx = x; for (const [lab, n, col] of parts) { if (!n) continue; rect(lx, by - 12, 6, 6, col); const t = lab + ' ' + n; text(lx + 9, by - 11, t, 6.5, false, P.grey); lx += widthOf(t, 6.5) + 20; }
  };

  // ------------------------------------------------------------ diagrams
  const stateColor = (st, last) => (/^Not/.test(st) ? P.other : last === 'failed' ? P.bad : st === 'Draft' ? P.warn : P.ok);
  /** Khaneil -> Command Center -> team (lead) -> members, with this agent highlighted. */
  const orgDiagram = (a, d) => {
    const o = d.org, h = 128; need(h + 20); const top = y;
    const bw = 150, bh = 26, cx = (X0 + X1) / 2;
    const node = (x, yy, w, title, sub2, hl) => { box(x, yy, w, bh, hl ? P.teal : P.line, hl ? P.mint : '#FFFFFF', hl ? 1.6 : 0.8); textC(x + w / 2, yy + 15, fit(title, 8, w - 8, true), 8, true, P.deep); if (sub2) textC(x + w / 2, yy + 5, fit(sub2, 6.5, w - 8), 6.5, false, P.grey); };
    if (!o || o.team === 'Team not read') { para('Team not read this cycle: the organization chart needs src/catalog/essentialRoles.ts on main.', 8, false, P.grey); return; }
    if (o.team === 'No team') { para('No team lists this agent yet, so no team lead reviews its work (see its suggestions).', 8, true, P.warn); return; }
    // Khaneil -> Command Center on the top row; the agent's team below it (or the Command Center itself).
    const inCommand = o.team === o.commandTeam;
    const y1 = top - bh, y2 = inCommand ? y1 : y1 - 40, y3 = y2 - 40;
    node(cx - bw / 2 - 90, y1, bw - 30, 'Khaneil', 'Owner: approves and merges', false);
    node(cx - bw / 2 + 80, y1, bw + 20, o.commandTeam || 'Atlas Command Center', o.commandLead ? 'Led by ' + o.commandLead + (inCommand ? ' · this team' : '') : '', inCommand && o.isLead);
    arrow(cx - bw / 2 + 30, y1 + bh / 2, cx - bw / 2 + 78, y1 + bh / 2, P.grey);
    const tcx = inCommand ? cx - bw / 2 + 80 + (bw + 20) / 2 : cx;
    if (!inCommand) { node(cx - bw / 2, y2, bw, o.team, o.lead ? 'Team lead: ' + o.lead : '', o.isLead); arrow(cx + 5, y1, cx, y2 + bh + 1, P.grey); }
    const people = o.isLead ? o.members : [o.lead, ...o.members.filter((m) => m !== o.lead), a.agent].filter((v, i, arr) => v && arr.indexOf(v) === i);
    const show = (o.isLead ? [a.agent, ...people] : people).slice(0, 6), mw = Math.min(110, (X1 - X0 - (show.length - 1) * 8) / Math.max(1, show.length));
    const startX = Math.max(X0, Math.min(X1 - (show.length * mw + (show.length - 1) * 8), tcx - (show.length * mw + (show.length - 1) * 8) / 2));
    show.forEach((nm, i) => { const x = startX + i * (mw + 8); node(x, y3, mw, nm, nm === a.agent ? 'This report' : nm === o.lead ? 'Lead' : 'Teammate', nm === a.agent); line(x + mw / 2, y3 + bh, tcx, y2, P.line, 0.6); });
    y = y3 - 12;
    para(o.team + ': ' + o.teamPurpose, 7.5, false, '#374151');
  };
  /** Inputs -> the agent (trigger) -> each workflow (coloured by state) -> outputs. */
  const flowDiagram = (a, d) => {
    const wfs = d.workflows.slice(0, 7), extra = d.workflows.length - wfs.length;
    const rows = Math.max(1, wfs.length), bh = 22, gap = 6, h = Math.max(70, rows * (bh + gap) + 10);
    need(h + 30); const top = y;
    const colW = (X1 - X0 - 3 * 22) / 4, xs = [0, 1, 2, 3].map((i) => X0 + i * (colW + 22));
    const midY = top - h / 2;
    const listBox = (x, title, items, empty) => { const its = items.length ? items.slice(0, 5) : [empty]; const bhh = 16 + its.length * 10; const yy = midY - bhh / 2; box(x, yy, colW, bhh, P.line, P.soft); text(x + 6, yy + bhh - 11, title, 7.5, true, P.deep); its.forEach((t, i) => text(x + 6, yy + bhh - 22 - i * 10, fit(t, 7, colW - 12), 7, false, items.length ? P.ink : P.grey)); return yy; };
    listBox(xs[0], 'Inputs', d.inputs, 'Not documented');
    const ah = 44; box(xs[1], midY - ah / 2, colW, ah, P.teal, P.mint, 1.4); textC(xs[1] + colW / 2, midY + 8, fit(a.agent, 8.5, colW - 8, true), 8.5, true, P.deep);
    textC(xs[1] + colW / 2, midY - 3, fit(d.title || a.role, 6.5, colW - 8), 6.5, false, P.grey); textC(xs[1] + colW / 2, midY - 13, fit('Trigger: ' + (d.trigger || 'Not documented'), 6.5, colW - 8), 6.5, false, P.grey);
    arrow(xs[0] + colW + 2, midY, xs[1] - 2, midY, P.grey);
    const startY = midY + (rows * (bh + gap) - gap) / 2 - bh;
    if (!wfs.length) { box(xs[2], midY - bh / 2, colW, bh, P.line, '#FFFFFF'); textC(xs[2] + colW / 2, midY - 2, 'No workflow linked', 7, false, P.grey); arrow(xs[1] + colW + 2, midY, xs[2] - 2, midY, P.grey); }
    wfs.forEach((w, i) => { const yy = startY - i * (bh + gap), col = stateColor(w.state, w.lastStatus);
      box(xs[2], yy, colW, bh, col, '#FFFFFF', 1); rect(xs[2], yy, 3, bh, col);
      text(xs[2] + 7, yy + 12, fit(w.name, 7, colW - 12, true), 7, true, P.ink);
      text(xs[2] + 7, yy + 4, fit(w.source + ' · ' + w.state + (w.read && w.runs != null ? ' · ' + plural(w.runs, 'run') + (w.bad ? ', ' + w.bad + ' failed' : '') : ''), 6, colW - 12), 6, false, P.grey);
      arrow(xs[1] + colW + 2, midY, xs[2] - 2, yy + bh / 2, P.grey); arrow(xs[2] + colW + 2, yy + bh / 2, xs[3] - 2, midY, P.line); });
    listBox(xs[3], 'Outputs', d.outputs, 'Not documented');
    y = top - h - 6;
    if (extra > 0) para('+ ' + extra + ' more workflows in the table below.', 7, false, P.grey);
    let lx = X0; for (const [lab, col] of [['Published or active', P.ok], ['Latest run failed', P.bad], ['Draft', P.warn], ['Not read', P.other]]) { rect(lx, y - 1, 6, 6, col); text(lx + 9, y, lab, 6.5, false, P.grey); lx += widthOf(lab, 6.5) + 22; }
    y -= 12;
  };
  const table = (cols, rows) => {
    // The header band reaches 10pt above y: step down first so it never covers the line written just above.
    need(24 + Math.min(rows.length, 3) * 12); y -= 6; rect(X0, y - 5, X1 - X0, 15, P.deep); cols.forEach((col) => text(col.x + 3, y - 1, col.t, 7, true, '#FFFFFF')); y -= 16;
    rows.forEach((r, i) => { need(12); if (i % 2) rect(X0, y - 4, X1 - X0, 12, P.soft); cols.forEach((col, j) => text(col.x + 3, y - 1, fit(r[j] == null ? '' : r[j], 7, col.w - 6, j === 0), 7, j === 0, r.colors && r.colors[j] ? r.colors[j] : P.ink)); y -= 12; });
    y -= 4;
  };

  // ------------------------------------------------------------ the pages
  newPage();
  const solo = c.single && c.agents.length === 1 ? c.agents[0] : null;
  const soloD = solo ? (c.details || {})[solo.agent_id] : null;
  rect(0, H - 130, W, 130, P.deep);
  const tx = solo ? X0 + 112 : X0;
  if (solo) portrait(solo.agent_id, solo.agent, X0 + 46, H - 66, 44);
  text(tx, H - 58, fit(c.title || 'Atlas Agent Self-Reports', 24, X1 - tx, true), 24, true, '#FFFFFF');
  for (const [i, l] of wrap(c.subtitle || 'Operational review of every agent, reported to the Data Intelligence Center', 10.5, X1 - tx).slice(0, 2).entries()) text(tx, H - 78 - i * 13, l, 10.5, false, '#D1FAE5');
  for (const [i, l] of wrap('Collected ' + c.stamp + ' (' + (tz === DEFAULT_TZ ? 'New York' : tz) + ') · ' + c.mode + ' · ' + c.scheduleState, 7.5, X1 - tx).slice(0, 2).entries()) text(tx, H - 106 - i * 10, l, 7.5, false, '#A7F3D0');
  y = H - 158;
  const k = c.counts;
  const tiles = solo ? [['Runs seen', solo.data_state === 'No data' || solo.data_state === 'Not connected' ? solo.data_state : k.runs], ['Failed', solo.failed === '' ? 'Unknown' : solo.failed], ['Success rate', /%$/.test(String(solo.success_rate)) ? solo.success_rate : '-'], ['Workflows', soloD ? soloD.workflows.length : '-'], ['Suggestions', k.recs]]
    : [['Agents', k.agents], ['With run data', k.read], ['Runs seen', k.runs], ['Failed', k.failed], ['Suggestions', k.recs]];
  const tw = (X1 - X0 - 4 * 8) / 5;
  tiles.forEach(([label, v], i) => { const x = X0 + i * (tw + 8); rect(x, y - 46, tw, 52, P.mint); const s = String(v); text(x + 10, y - 14, fit(s, s.length > 6 ? 11 : 18, tw - 16, true), s.length > 6 ? 11 : 18, true, P.deep); text(x + 10, y - 34, label, 8, false, '#4B5563'); });
  y -= 72;
  heading('Executive summary');
  if (c.note) para(c.note, 9.5, true, P.warn);
  if (solo) {
    const o = soloD && soloD.org;
    para(solo.agent + ' is the ' + ((soloD && soloD.title) || solo.role) + (o && o.team !== 'Team not read' ? (o.isLead ? ', leading the ' + o.team + ' team' : ' in the ' + o.team + ' team, led by ' + o.lead) : '') + '. Catalog status ' + solo.catalog_status + '; live state: ' + solo.live_state + '. ' + (solo.data_state === 'No data' || solo.data_state === 'Not connected' ? solo.runs_seen + '.' : solo.runs_seen + ' (' + solo.window + '), ' + solo.failed + ' failed' + (/%$/.test(String(solo.success_rate)) ? ', ' + solo.success_rate + ' of finished runs succeeded' : '') + '. Last run: ' + solo.last_run + '.'), 9);
    if (o) para('Works with: depends on ' + plural(o.dependsOn.length, 'catalog entry') + (o.dependsOn.filter((x) => x.crossTeam).length ? ' (' + o.dependsOn.filter((x) => x.crossTeam).length + ' in other teams)' : '') + '; ' + plural(o.dependents.length, 'entry') + (o.dependents.length === 1 ? ' depends' : ' depend') + ' on its work.', 9);
    para(plural(k.recs, 'suggestion') + ' (' + k.high + ' high, ' + k.medium + ' medium, ' + k.low + ' low). Atlas records: ' + c.memory + '.', 9);
    if (soloD && (soloD.metrics || []).length) {
      // Workforce intelligence: the briefing, the executive figures with their status, sources and KPIs.
      const sc = (st) => (st === 'available' ? P.ok : st === 'partial' || st === 'stale' ? P.warn : st === 'unauthorized' || st === 'unavailable' ? P.bad : P.grey);
      const val = (m) => (m.value == null ? '-' : m.unit === '%' ? m.value + '%' : m.unit === 'USD' ? '$' + Number(m.value).toFixed(2) : String(m.value));
      if ((soloD.briefing || []).length) { sub('Briefing (built only from the figures below, no AI)', 30); bullets(soloD.briefing, 8); }
      const cp = soloD.completeness || {};
      sub('Executive figures · data completeness ' + (cp.pct == null ? '-' : cp.pct + '%') + (cp.label ? ' (' + cp.label + ')' : ''), 60);
      table([{ x: X0, w: 140, t: 'Figure' }, { x: X0 + 140, w: 60, t: 'Value' }, { x: X0 + 200, w: 90, t: 'Status' }, { x: X0 + 290, w: X1 - X0 - 290, t: 'Window · source' }],
        soloD.metrics.map((m) => Object.assign([m.label, val(m), m.statusLabel, m.window + ' · ' + m.source], { colors: [null, null, sc(m.status), null] })));
      sub('Data sources this cycle', 40);
      table([{ x: X0, w: 110, t: 'Source' }, { x: X0 + 110, w: 90, t: 'Status' }, { x: X0 + 200, w: X1 - X0 - 200, t: 'Window' }],
        (soloD.health || []).map((h) => Object.assign([h.source, h.label, h.window], { colors: [null, sc(h.status), null] })));
      for (const h of soloD.health || []) if (h.status !== 'available') para(h.source + ': ' + h.diagnostic, 7.5, false, '#374151');
      const ev = soloD.evaluation;
      if (ev && ev.kpis.length) {
        sub('KPIs from the catalog, judged only on evidence', 30);
        table([{ x: X0, w: 150, t: 'KPI' }, { x: X0 + 150, w: 150, t: 'Target' }, { x: X0 + 300, w: 80, t: 'Status' }, { x: X0 + 380, w: X1 - X0 - 380, t: 'Sample' }],
          ev.kpis.map((kk) => Object.assign([kk.name, kk.target, kk.state, kk.sample ? plural(kk.sample, 'run') : '-'], { colors: [null, null, kk.state === 'Met' ? P.ok : kk.state === 'Not met' ? P.bad : P.grey, null] })));
        for (const kk of ev.kpis) para(kk.name + ': ' + kk.evidence + (kk.why ? '. ' + kk.why : ''), 7.5, false, '#374151');
      }
      if (ev) para((ev.score != null ? 'Score ' + ev.score + '%. ' : 'No overall score. ') + ev.verdict + '. ' + ev.method, 7.5, false, P.grey);
      if ((soloD.layers || []).length) {
        sub('Seven layers, each read on its own (a reachable source is not complete data; a run is not a sale)', 30);
        table([{ x: X0, w: 150, t: 'Layer' }, { x: X0 + 150, w: 90, t: 'Status' }, { x: X0 + 240, w: X1 - X0 - 240, t: 'What was read' }],
          soloD.layers.map((l) => Object.assign([l.label, l.statusLabel, l.value], { colors: [null, sc(l.status), null] })));
      }
      para('Report ' + soloD.reportId + ' · data format ' + REPORT_SCHEMA + ' · each figure\'s method is in the workbook\'s Figures sheet.', 7, false, P.grey);
    }
  } else {
    para(k.agents + ' agents in the catalog. Run data was read for ' + k.read + '; ' + k.noData + ' have no workflow linked (no data, not zero runs)' + (k.notConnected ? ' and ' + k.notConnected + ' could not be read (not connected)' : '') + '. ' + k.runs + ' runs seen, ' + k.failed + ' failed' + (k.successRate == null ? '' : ' (' + k.successRate + '% of finished runs succeeded)') + '. Windows differ by source: see Sources at the end.', 9);
    para(k.recs + ' suggestions (' + k.high + ' high, ' + k.medium + ' medium, ' + k.low + ' low) for ' + new Set(c.recs.map((r) => r.agent_id)).size + ' agents. ' + k.stale + ' agents carry stale-data warnings. Atlas memory service: ' + c.memory + '.', 9);
  }
  if (c.failures && c.failures.length) para('Not completed this cycle: ' + c.failures.join('; ') + '. Retry by running the workflow by hand.', 8.5, true, P.bad);
  if (c.sheetUrl) para('Live sheet: ' + c.sheetUrl, 8, false, P.teal);

  if (!solo && (c.teams || []).length) {
    heading('The Atlas organization', 150);
    para('Seven teams (Agent Organization 2.0). Runs and failures are summed over the agents read this cycle; unread agents count as unknown, not zero.', 8, false, '#374151');
    const byTeam = c.teams.map((t) => { const rows = c.agents.filter((r) => (t.agents || []).includes(r.agent_id)); const num = (kk) => rows.reduce((s2, r) => s2 + (typeof r[kk] === 'number' ? r[kk] : 0), 0);
      return { t, rows, runs: num('runs_total'), failed: num('failed'), recs: c.recs.filter((r) => rows.some((x) => x.agent_id === r.agent_id)).length, unread: rows.filter((r) => typeof r.runs_total !== 'number').length }; });
    const max = Math.max(1, ...byTeam.map((b) => b.runs)), labelW = 150, barW = X1 - X0 - labelW - 110;
    need(byTeam.length * 16 + 20);
    for (const b of byTeam) { text(X0, y, fit(b.t.name, 8, labelW - 6, true), 8, true, P.deep); text(X0, y - 8, fit('Lead ' + b.t.lead + ' · ' + plural(b.rows.length, 'agent'), 6.5, labelW - 6), 6.5, false, P.grey);
      const okW = ((b.runs - b.failed) / max) * barW, badW = (b.failed / max) * barW; rect(X0 + labelW, y - 6, okW, 9, P.ok); rect(X0 + labelW + okW, y - 6, badW, 9, P.bad);
      text(X0 + labelW + okW + badW + 5, y - 4, b.runs + ' runs, ' + b.failed + ' failed' + (b.unread ? ', ' + b.unread + ' unread' : '') + ' · ' + b.recs + ' suggestions', 7, false, '#374151'); y -= 19; }
    y -= 4;
  }

  heading('Report schedule (every day)');
  const cols = [[X0, 'Time'], [X0 + 50, 'Agent'], [X0 + 170, 'Why this time']];
  need(18); rect(X0, y - 5, X1 - X0, 16, P.deep); cols.forEach(([x, hh]) => text(x + 4, y, hh, 8, true, '#FFFFFF')); y -= 18;
  c.schedule.forEach((s, i) => { const lines = wrap(s.why || s.state || '', 8, X1 - X0 - 176); const hh = 12 * lines.length + 2; need(hh); if (i % 2) rect(X0, y - hh + 9, X1 - X0, hh, P.soft);
    text(X0 + 4, y, s.reports_at_et || '-', 8, true); text(X0 + 54, y, s.agent, 8); lines.forEach((l, j) => text(X0 + 174, y - j * 12, l, 8, false, '#374151')); y -= hh; });
  y -= 10;
  const recsBy = new Map(); for (const r of c.recs) { if (!recsBy.has(r.agent_id)) recsBy.set(r.agent_id, []); recsBy.get(r.agent_id).push(r); }
  const colW = (X1 - X0) / 2;
  for (const a of c.agents) {
    const d = (c.details || {})[a.agent_id];
    if (!solo) newPage(); else need(170);
    rect(X0, y - 12, X1 - X0, 32, P.pale); rect(X0, y - 12, 4, 32, P.teal);
    if (!solo) portrait(a.agent_id, a.agent, X0 + 22, y + 4, 13);
    const nx = solo ? X0 + 12 : X0 + 42;
    text(nx, y + 4, fit(a.agent + ' · ' + ((d && d.title) || a.role), 11, X1 - nx - 140, true), 11, true, P.deep);
    text(nx, y - 7, fit((d && d.org ? d.org.team + (d.org.lead && !d.org.isLead ? ' · lead ' + d.org.lead : d.org.isLead ? ' · team lead' : '') : a.works_in), 7.5, X1 - nx - 140), 7.5, false, P.grey);
    text(X1 - 130, y + 4, 'Reports at ' + (a.reports_at_et || '-'), 8, true, P.teal);
    y -= 30;
    if (d) {
      sub('Role and mission');
      if (d.purpose) para(d.purpose, 8.5);
      if (d.problem) para('Why it exists: ' + d.problem, 8, false, '#374151');
      if (d.tasks.length) bullets(d.tasks.slice(0, 6));
      para([d.tools.length ? 'Tools: ' + d.tools.join(', ') : '', d.model ? 'Model: ' + d.model : '', d.runtime ? 'Runs on: ' + d.runtime : ''].filter(Boolean).join(' · ') || 'Tools, model and runtime: not documented', 7.5, false, P.grey);
      sub('Where it sits in the Atlas organization', 130); orgDiagram(a, d);
      sub('How its work flows', 90); flowDiagram(a, d);
      if (d.org) {
        sub('Works with (from catalog dependencies)', 30);
        if (d.org.dependsOn.length) table([{ x: X0, w: 150, t: 'Depends on' }, { x: X0 + 150, w: 100, t: 'Owner' }, { x: X0 + 250, w: 100, t: 'Team' }, { x: X0 + 350, w: X1 - X0 - 350, t: 'Health this cycle' }],
          d.org.dependsOn.slice(0, 10).map((x) => Object.assign([x.name, x.owner, x.team + (x.crossTeam ? ' (other team)' : ''), x.health], { colors: [null, null, x.crossTeam ? P.info : null, x.failing ? P.bad : /^Not/.test(x.health) ? P.grey : null] })));
        else para('Depends on: no other catalog entry.', 7.5, false, P.grey);
        if (d.org.skills && d.org.skills.length) para('Its skills (run inside its own runs): ' + d.org.skills.join(', '), 7.5, false, '#374151');
        if (d.org.needs && d.org.needs.length) para('Also needs (outside the catalog): ' + d.org.needs.join(', '), 7.5, false, '#374151');
        if (d.org.dependents.length) table([{ x: X0, w: 150, t: 'Relied on by' }, { x: X0 + 150, w: 100, t: 'Owner' }, { x: X0 + 250, w: 100, t: 'Team' }, { x: X0 + 350, w: X1 - X0 - 350, t: 'Uses' }],
          d.org.dependents.slice(0, 10).map((x) => Object.assign([x.name, x.owner, x.team + (x.crossTeam ? ' (other team)' : ''), x.on.join(', ')], { colors: [null, null, x.crossTeam ? P.info : null, null] })));
        else para('Relied on by: no other catalog entry lists it as a dependency.', 7.5, false, P.grey);
      }
      if (d.workflows.length) { sub('Each workflow', 30); table([{ x: X0, w: 150, t: 'Workflow' }, { x: X0 + 150, w: 100, t: 'Run for' }, { x: X0 + 250, w: 70, t: 'State' }, { x: X0 + 320, w: 34, t: 'Runs' }, { x: X0 + 354, w: 38, t: 'Failed' }, { x: X0 + 392, w: 42, t: 'Success' }, { x: X0 + 434, w: X1 - X0 - 434, t: 'Last run' }],
        d.workflows.map((w) => Object.assign([w.name, w.owner, w.source + ' ' + w.state, w.read ? w.runs : '-', w.read ? w.bad : '-', w.rate || '-', w.last || (w.read ? 'None in window' : 'Unknown')], { colors: [null, null, stateColor(w.state, w.lastStatus), null, w.bad ? P.bad : null, null, w.lastStatus === 'failed' ? P.bad : null] }))); }
      sub('Activity charts', 130);
      const empty = d.state === 'no-workflow' ? 'No data: no workflow linked' : d.state === 'not-connected' ? 'Not connected: runs unknown' : '';
      need(120); const top = y; const half = (X1 - X0 - 24) / 2;
      dayChart(d, X0 + 14, top, half - 14, 86, empty); hourChart(d, X0 + half + 24, top, half, 86, empty);
      y = top - 136; mixBar(d, X0, y, X1 - X0, empty); y -= 42;
    }
    sub('Numbers and sources');
    const show = (v, unit) => (v === '' || v == null ? 'Unknown' : String(v) + (unit || ''));
    const facts = [['Catalog status', a.catalog_status], ['Live state', a.live_state], ['Data', a.data_state + ' · ' + a.window], ['Runs seen', a.runs_seen],
      ['Succeeded / failed', a.data_state === 'No data' ? 'No data' : show(a.succeeded) + ' / ' + show(a.failed) + (a.success_rate ? ' (' + a.success_rate + ')' : '')], ['Median / longest', (a.median_duration || '-') + ' / ' + (a.longest_duration || '-')],
      ['Last run', a.last_run || 'No data'], ['Last failure', a.last_failure || 'No data'],
      ['Scheduled / event / manual', a.data_state === 'No data' ? 'No data' : show(a.scheduled_runs) + ' / ' + show(a.event_runs) + ' / ' + show(a.manual_runs)], ['Busiest hours', a.busiest_hours_et || 'No data'],
      ['GitHub workflows', a.github_workflows], ['n8n published', a.n8n_published], ['n8n drafts', a.n8n_drafts], ['Atlas runs / memory', a.atlas_runs + ' / ' + a.atlas_memory_items]];
    for (let i = 0; i < facts.length; i += 2) {
      const cells = [facts[i], facts[i + 1]].filter(Boolean).map(([key, v], j) => ({ key, lines: wrap(String(v ?? ''), 8, colW - 112), x: X0 + j * colW }));
      const hh = Math.max(...cells.map((x) => x.lines.length)) * 10 + 3; need(hh);
      for (const cell of cells) { text(cell.x, y, cell.key, 7.5, false, P.grey); cell.lines.forEach((l, j) => text(cell.x + 104, y - j * 10, l, 8)); }
      y -= hh;
    }
    para('Schedules: ' + a.schedules_et, 7.5, false, '#374151');
    para('Memory service: ' + a.memory_service + ' · Budget: ' + a.budget, 7.5, false, P.grey);
    if (a.stale_flags && a.stale_flags !== 'None') para('Stale-data warnings: ' + a.stale_flags, 7.5, true, P.warn);
    if (d && d.database) {
      const db = d.database;
      sub('Atlas database and agent memory' + (db.connected ? ' (last ' + db.windowDays + ' days)' : ''), 40);
      if (!db.connected) para(db.note + '. Runs, cost and memory recorded in Atlas are unknown, not zero.', 8, false, P.grey);
      else if (!db.entries.length) para('Connected, but the database holds no runs, memory or reviews for it or the automations it owns.', 8, false, P.grey);
      else {
        table([{ x: X0, w: 150, t: 'Recorded for' }, { x: X0 + 150, w: 44, t: 'Runs' }, { x: X0 + 194, w: 44, t: 'Failed' }, { x: X0 + 238, w: 64, t: 'Tokens' }, { x: X0 + 302, w: 50, t: 'Cost' }, { x: X0 + 352, w: 54, t: 'Memories' }, { x: X0 + 406, w: X1 - X0 - 406, t: 'Verified / to check / procedures' }],
          db.entries.map((e) => Object.assign([e.name, e.runs, e.failed, e.inputTokens + e.outputTokens, '$' + e.costUsd.toFixed(2), e.memoryItems, e.memoryVerified + ' / ' + e.memoryToCheck + ' / ' + e.memoryProcedures], { colors: [null, null, e.failed ? P.bad : null, null, null, null, e.memoryToCheck ? P.warn : null] })));
        para('Reviews of its runs: ' + (db.feedback ? db.feedbackPassed + ' of ' + db.feedback + ' passed' : 'none recorded') + ' · Lessons learned: ' + db.memoryLessons + (db.memoryUpdatedAt ? ' · Memory last updated ' + fmtLocal(db.memoryUpdatedAt, tz) : '') + '. Only Khaneil verifies memory; what agents write stays unverified until then.', 7.5, false, '#374151');
      }
      need(10); { const t = 'Source: ' + DATABASE_HOST, w = widthOf(lat(t), 6.5); text(X1 - w - 2, y, t, 6.5, false, P.info); link(X1 - w - 2, y - 2, w, 9, DATABASE_URL); } y -= 10;
    }
    if (d && d.autonomy) {
      const au = d.autonomy;
      sub('Autonomy: level ' + (au.level == null ? '?' : au.level) + ', ' + au.label, 40);
      if (au.note) para(au.note, 8, false, '#374151');
      para([au.risk ? 'Risk: ' + au.risk : '', au.killSwitch ? 'Stop it: ' + au.killSwitch : '', au.caps ? 'Limits: ' + au.caps : ''].filter(Boolean).join(' · ') || 'Risk, stop switch and limits: not documented', 7.5, false, P.grey);
      if (au.next != null) {
        table([{ x: X0, w: 230, t: 'Before level ' + au.next + ' (' + au.nextLabel + ')' }, { x: X0 + 230, w: 54, t: 'Status' }, { x: X0 + 284, w: X1 - X0 - 284, t: 'Evidence' }],
          au.checks.map((k) => Object.assign([k.label, k.state, k.evidence], { colors: [null, k.state === 'Met' ? P.ok : k.state === 'Not met' ? P.bad : P.grey, null] })));
      }
      para(au.verdict, 8, true, P.deep);
    }
    const rs = recsBy.get(a.agent_id) || [];
    sub(rs.length ? 'To improve its workflow (suggestions, not applied)' : 'To improve its workflow: no rule matched', 24);
    for (const r of rs) {
      const col = r.priority === 'High' ? P.bad : r.priority === 'Medium' ? P.warn : P.info;
      need(24); text(X0 + 6, y, r.priority, 7.5, true, col);
      const ls = wrap(r.suggested_change, 8, X1 - X0 - 60); ls.forEach((l, j) => { if (j) { y -= 10; need(10); } text(X0 + 52, y, l, 8); }); y -= 10;
      para('Evidence: ' + r.evidence + ' · Rule: ' + r.condition, 7, false, P.grey, X0 + 52); y -= 2;
    }
    y -= 10;
  }
  heading('Sources and retention');
  for (const s of c.sources) { need(30); para(s.source + ' · ' + s.availability, 9, true, s.availability === 'Available' ? P.deep : P.warn); para('Covers ' + s.coverage + ' · Retention: ' + s.retention + ' · Collected ' + fmtLocal(s.collected_at, tz) + (s.note ? ' · ' + s.note : ''), 7.5, false, '#374151'); y -= 3; }
  para('Figures from different sources cover different windows and are labelled with them. A workflow with no failures in view is not proven healthy, above all when it does not keep its successful runs. Diagrams come from the catalog and the teams file on main; charts only draw runs that were read.', 7.5, false, P.grey);
  footer(); pages.push(ops.join('\n'));
  const objs = [];
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  const imgIds = images.map((im, i) => { const id = 5 + i; objs[id] = '<< /Type /XObject /Subtype /Image /Width ' + im.w + ' /Height ' + im.h + ' /ColorSpace /' + (im.comps === 1 ? 'DeviceGray' : 'DeviceRGB') + ' /BitsPerComponent 8 /Filter /DCTDecode /Length ' + im.buf.length + ' >>\nstream\n' + im.buf.toString('latin1') + '\nendstream'; return id; });
  const xobj = images.length ? ' /XObject << ' + images.map((im, i) => '/' + im.name + ' ' + imgIds[i] + ' 0 R').join(' ') + ' >>' : '';
  const first = 5 + images.length;
  const kids = [];
  pages.forEach((p, i) => { const pid = first + i * 2, cid = pid + 1; kids.push(pid + ' 0 R');
    objs[pid] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>' + xobj + ' >> /Contents ' + cid + ' 0 R ANNOTS' + i + ' >>';
    objs[cid] = '<< /Length ' + Buffer.byteLength(p, 'latin1') + ' >>\nstream\n' + p + '\nendstream'; });
  pages.forEach((p, i) => { const ids = links.filter((l) => l[0] === i).map(([, x, yy, w, h, uri]) => { const id = objs.length; objs[id] = '<< /Type /Annot /Subtype /Link /Rect [' + [x, yy, x + w, yy + h].map(n1).join(' ') + '] /Border [0 0 0] /A << /S /URI /URI (' + esc(uri) + ') >> >>'; return id + ' 0 R'; });
    const pid = first + i * 2; objs[pid] = objs[pid].replace(' ANNOTS' + i, ids.length ? ' /Annots [' + ids.join(' ') + ']' : ''); });
  objs[2] = '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + pages.length + ' >>';
  objs[objs.length] = '<< /Title (' + esc(c.title || 'Atlas Agent Self-Reports') + ') /Producer (Atlas Data Intelligence Center) >>';
  const infoId = objs.length - 1;
  let out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'; const offs = [];
  for (let i = 1; i < objs.length; i++) { offs[i] = Buffer.byteLength(out, 'latin1'); out += i + ' 0 obj\n' + objs[i] + '\nendobj\n'; }
  const xref = Buffer.byteLength(out, 'latin1');
  out += 'xref\n0 ' + objs.length + '\n0000000000 65535 f \n' + offs.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += 'trailer\n<< /Size ' + objs.length + ' /Root 1 0 R /Info ' + infoId + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return { bytes: Buffer.from(out, 'latin1'), pages: pages.length };
}

// ---------------------------------------------------------------- Intelligence Report PDF (one agent, Letter)
// The approved Atlas look: forest-green band, cream pages, gold rules and numbers (src/styles/tokens.css).
// Standard PDF fonts only (Helvetica, Times-Bold), measured with their real widths so lines wrap cleanly,
// with bookmarks for the ten sections so the Library's PDF viewer can jump between them.
const INK = { forest900: '#14251E', forest800: '#1C3027', forest700: '#294237', forest600: '#314636', ink: '#20372C', ink2: '#4D6054', ink3: '#6A7B6F', onDark: '#E9ECDF', onDark2: '#A9B3A5',
  gold: '#D0AD69', goldDeep: '#7D5F25', goldSoft: '#F1E7D2', ivory: '#F7F4EC', ivory2: '#EFEADD', line: '#DED8C8', good: '#4F7A52', warn: '#B0832D', bad: '#A4483A', unknown: '#8A948A', white: '#FFFFFF' };
const BASIS_COLOR = { verified: INK.good, reported: INK.warn, estimate: INK.goldDeep, recommendation: INK.forest600, unavailable: INK.unknown };
// Glyph widths (1/1000 em) for characters 32-126: Helvetica, Helvetica-Bold, Times-Bold.
const AFM = {
  F1: [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584],
  F2: [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584],
  F3: [250, 333, 555, 500, 500, 1000, 833, 278, 333, 333, 500, 570, 250, 333, 250, 278, 500, 500, 500, 500, 500, 500, 500, 500, 500, 500, 333, 333, 570, 570, 570, 500, 930, 722, 667, 722, 722, 667, 611, 778, 778, 389, 500, 778, 667, 944, 722, 778, 611, 778, 722, 556, 667, 722, 722, 1000, 722, 722, 667, 333, 278, 333, 581, 500, 333, 500, 556, 444, 556, 444, 333, 500, 556, 278, 333, 556, 278, 833, 556, 500, 556, 556, 444, 389, 333, 556, 500, 722, 500, 500, 444, 394, 220, 394, 520],
};
/** Text in the PDF's WinAnsi encoding: curly quotes, dashes and bullets kept; anything else outside Latin-1 becomes '?'. */
const WIN = { '‘': '\x91', '’': '\x92', '“': '\x93', '”': '\x94', '–': '\x96', '—': '\x97', '•': '\x95', '…': '\x85', '→': '->', '≥': '>=', '≤': '<=' };
const winAnsi = (s) => String(s == null ? '' : s).replace(/[‘’“”–—•…→≥≤]/g, (ch) => WIN[ch]).replace(/[^\x20-\x7E\x85\x91-\x97\xA0-\xFF]/g, '?');

/**
 * The scorecard on page one and at the top of the Intelligence Report tab (Khaneil picked layout B, 2026-12-15):
 * six blocks, what needs attention and the next actions. Built only from figures already in the report.
 */
function scorecardOf(d, I) {
  const m = (id) => (d.metrics || []).find((x) => x.id === id);
  const fig = (x) => (!x || x.value == null ? null : x.unit === '%' ? x.value + '%' : x.unit === 'USD' ? '$' + Number(x.value).toFixed(2) : String(x.value));
  const tile = (label, x) => { const v = fig(x); return { label, value: v == null ? '-' : v, missing: v == null, chip: !x ? 'Not in report' : x.status === 'available' ? 'Verified' : x.statusLabel || x.status, tone: !x ? 'unavailable' : x.status === 'available' ? 'verified' : 'unavailable' }; };
  const kp = ((d.evaluation || {}).kpis) || [];
  const notMet = kp.filter((k) => k.state === 'Not met'), met = kp.filter((k) => k.state === 'Met').length;
  const sales = (I.kpis || []).find((k) => k.id === 'commercial-outcomes');
  const cp = d.completeness;
  const tiles = [tile('Runs', m('runs')), tile('Success', m('workflow-success-rate')), tile('Verified deliverables', m('verified-deliverables')),
    { label: 'KPIs met', value: kp.length ? met + ' / ' + kp.length : '-', missing: !kp.length, chip: kp.length ? (notMet.length ? notMet.length + ' not met' : (kp.length - met) + ' not scored') : 'None in catalog', tone: notMet.length ? 'bad' : 'unavailable' },
    sales ? { label: 'Sales', value: sales.value == null ? '-' : String(sales.value), missing: sales.value == null, chip: sales.basisLabel || BASIS[sales.basis], tone: sales.basis } : tile('Open blockers', m('open-blockers')),
    { label: 'Data', value: cp && cp.pct != null ? cp.pct + '%' : '-', missing: !cp || cp.pct == null, chip: cp ? cp.read + ' of ' + cp.of + ' sources' : 'Not measured', tone: cp && cp.pct === 100 ? 'verified' : 'reported' }];
  const badSources = (d.health || []).filter((h) => h.status !== 'available');
  const attention = [...(I.risks || []).filter((x) => x.kind !== 'opportunity').map((x) => ({ tag: x.kind === 'blocker' ? 'Blocker' : 'Risk', tone: x.kind === 'blocker' ? 'bad' : 'warn', text: x.text })),
    ...(notMet.length ? [{ tag: 'KPIs', tone: 'bad', text: plural(notMet.length, 'KPI') + ' not met: ' + notMet.map((k) => k.name).join(', ') }] : []),
    ...badSources.map((h) => ({ tag: 'Data', tone: 'warn', text: h.source + ': ' + h.label + (h.diagnostic ? '. ' + h.diagnostic : '') }))];
  const actions = (I.actions || []).slice(0, 4).map((x, n) => ({ tag: (n + 1) + '. ' + x.priority, tone: x.priority === 'High' ? 'bad' : x.priority === 'Medium' ? 'warn' : 'ink2', text: x.action }));
  return { tiles, attention, actions };
}

function buildIntelligencePdf(c) {
  const row = c.agents[0], d = (c.details || {})[row.agent_id] || {}, I = d.intelligence;
  if (!I) throw new Error('No intelligence model for ' + row.agent);
  const tz = c.tz || DEFAULT_TZ, P = INK;
  const W = 612, H = 792, X0 = 48, X1 = W - 48, CW = X1 - X0, BOTTOM = 58;
  const pages = []; let ops = [], y = 0;
  const marks = []; // [title, page index, y] for bookmarks
  const esc = (s) => winAnsi(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const rgb = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');
  const n1 = (v) => v.toFixed(1);
  const widthOf = (s, size, font) => { const t = AFM[font || 'F1']; let w = 0; for (const ch of winAnsi(s)) { const cc = ch.charCodeAt(0); w += cc >= 32 && cc <= 126 ? t[cc - 32] : cc === 0x97 ? 1000 : 556; } return (w * size) / 1000; };
  const fit = (s, size, maxW, font) => { let t = winAnsi(s); if (widthOf(t, size, font) <= maxW) return t; while (t.length > 1 && widthOf(t + '...', size, font) > maxW) t = t.slice(0, -1); return t.trimEnd() + '...'; };
  const wrap = (s, size, maxW, font) => { const lines = []; for (const para of String(s == null ? '' : s).split('\n')) { let cur = ''; for (const w of para.split(/\s+/).filter(Boolean)) { const t = cur ? cur + ' ' + w : w; if (widthOf(t, size, font) > maxW && cur) { lines.push(cur); cur = w; } else cur = t; } lines.push(cur); } return lines.length ? lines : ['']; };
  const text = (x, yy, s, size, font, color, spacing) => ops.push('BT /' + (font || 'F1') + ' ' + size + ' Tf ' + (spacing ? spacing + ' Tc ' : '') + rgb(color || P.ink) + ' rg ' + n1(x) + ' ' + n1(yy) + ' Td (' + esc(s) + ') Tj ' + (spacing ? '0 Tc ' : '') + 'ET');
  const textR = (xr, yy, s, size, font, color) => text(xr - widthOf(s, size, font), yy, s, size, font, color);
  const textC = (cx, yy, s, size, font, color) => text(cx - widthOf(s, size, font) / 2, yy, s, size, font, color);
  const caps = (x, yy, s, size, color) => text(x, yy, String(s).toUpperCase(), size, 'F2', color, 0.9);
  const rect = (x, yy, w, h, color) => ops.push(rgb(color) + ' rg ' + [x, yy, w, h].map(n1).join(' ') + ' re f');
  const line = (x1, y1, x2, y2, color, lw) => ops.push('q ' + rgb(color) + ' RG ' + (lw || 0.6) + ' w ' + [x1, y1].map(n1).join(' ') + ' m ' + [x2, y2].map(n1).join(' ') + ' l S Q');
  const rrPath = (x, yy, w, h, r) => { r = Math.min(r, h / 2, w / 2); const k = 0.5523 * r; return [x + r, yy].map(n1).join(' ') + ' m ' + [x + w - r, yy].map(n1).join(' ') + ' l ' + [x + w - r + k, yy, x + w, yy + r - k, x + w, yy + r].map(n1).join(' ') + ' c ' + [x + w, yy + h - r].map(n1).join(' ') + ' l ' + [x + w, yy + h - r + k, x + w - r + k, yy + h, x + w - r, yy + h].map(n1).join(' ') + ' c ' + [x + r, yy + h].map(n1).join(' ') + ' l ' + [x + r - k, yy + h, x, yy + h - r + k, x, yy + h - r].map(n1).join(' ') + ' c ' + [x, yy + r].map(n1).join(' ') + ' l ' + [x, yy + r - k, x + r - k, yy, x + r, yy].map(n1).join(' ') + ' c'; };
  const rr = (x, yy, w, h, r, fill, stroke) => ops.push((fill ? rgb(fill) + ' rg ' : '') + (stroke ? rgb(stroke) + ' RG 0.7 w ' : '') + rrPath(x, yy, w, h, r) + ' ' + (fill && stroke ? 'B' : fill ? 'f' : 'S'));
  const circlePath = (cx, cy, r) => { const k = 0.5523 * r; return [cx + r, cy].map(n1).join(' ') + ' m ' + [cx + r, cy + k, cx + k, cy + r, cx, cy + r].map(n1).join(' ') + ' c ' + [cx - k, cy + r, cx - r, cy + k, cx - r, cy].map(n1).join(' ') + ' c ' + [cx - r, cy - k, cx - k, cy - r, cx, cy - r].map(n1).join(' ') + ' c ' + [cx + k, cy - r, cx + r, cy - k, cx + r, cy].map(n1).join(' ') + ' c'; };
  const dot = (cx, cy, r, color) => ops.push(rgb(color) + ' rg ' + circlePath(cx, cy, r) + ' f');
  /** A small rounded label, e.g. a basis or a status; returns its width. */
  const chip = (x, yy, label, color, solid) => { const w = widthOf(label, 6.5, 'F2') + 10; rr(x, yy - 2.5, w, 10.5, 5, solid ? color : P.white, color); text(x + 5, yy + 0.6, label, 6.5, 'F2', solid ? P.white : color); return w; };
  const basisChip = (x, yy, basis) => chip(x, yy, BASIS[basis] || basis, BASIS_COLOR[basis] || P.unknown, false);

  // Portrait: the agent's own Atlas profile picture in a gold ring; initials only when there is none.
  const images = []; const portraitB64 = (c.portraits || {})[row.agent_id];
  if (portraitB64) { try { const buf = Buffer.from(String(portraitB64), 'base64'), info = jpegInfo(buf); if (info && (info.comps === 3 || info.comps === 1)) images.push({ name: 'Im1', buf, ...info }); } catch (e) { /* initials */ } }
  const initials = winAnsi(row.agent).split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

  const header = () => { rect(0, 0, W, H, P.ivory); if (!pages.length) return; caps(X0, H - 32, PRODUCER, 6.5, P.goldDeep); textR(X1, H - 32, row.agent + ' — ' + REPORT_TYPE, 7, 'F1', P.ink3); line(X0, H - 40, X1, H - 40, P.gold, 0.6); };
  const newPage = () => { if (ops.length) pages.push(ops); ops = []; header(); y = H - 62; };
  const need = (h) => { if (y - h < BOTTOM) newPage(); };
  const para = (s, size, font, color, x, maxW, lead) => { size = size || 9; x = x == null ? X0 : x; maxW = maxW || X1 - x; lead = lead || size * 1.42; for (const l of wrap(s, size, maxW, font)) { need(lead); text(x, y, l, size, font, color || P.ink2); y -= lead; } };
  let secNo = 0;
  const section = (id, keep) => { const s = SECTIONS.find((x) => x[0] === id); secNo++; need(46 + (keep || 0)); y -= 14; const num = String(secNo).padStart(2, '0');
    text(X0, y, num, 15, 'F3', P.gold); text(X0 + 28, y, s[1], 15, 'F3', P.forest800); marks.push([s[1], pages.length, y + 18]); y -= 8; line(X0, y, X1, y, P.gold, 0.5); y -= 16; };
  const subhead = (s, keep) => { need(20 + (keep || 0)); caps(X0, y, s, 7, P.goldDeep); y -= 13; };
  /** A statement line: basis chip on the left, text wrapped beside it, evidence in small grey under it. */
  const stmt = (st) => { const lines = wrap(st.text, 8.8, CW - 104, 'F1'); const ev = st.evidence ? wrap('Evidence: ' + st.evidence, 6.8, CW - 104, 'F1') : [];
    need(lines.length * 12.5 + ev.length * 9 + 6); basisChip(X0, y, st.basis); lines.forEach((l, i) => text(X0 + 100, y - i * 12.5, l, 8.8, 'F1', P.ink)); y -= lines.length * 12.5; ev.forEach((l) => { text(X0 + 100, y + 1.5, l, 6.8, 'F1', P.ink3); y -= 9; }); y -= 5; };
  /** A table whose cells wrap; cols: [{t, w, font, color(row)}], rows: arrays. */
  const table = (cols, rows, opts) => { opts = opts || {}; const size = opts.size || 7.6, lead = size * 1.3;
    const headH = 17; need(headH + 16); rect(X0, y - headH + 11, CW, headH, P.ivory2); let x = X0; for (const col of cols) { caps(x + 5, y - 1.5, col.t, 6.2, P.forest700); x += col.w; } y -= headH - 4;
    rows.forEach((r) => { const cells = cols.map((col, j) => wrap(r[j] == null ? '' : String(r[j]), size, col.w - 10, col.font || (j === 0 ? 'F2' : 'F1')).slice(0, opts.maxLines || 4)); const hh = Math.max(...cells.map((l) => l.length)) * lead + 6;
      need(hh); let xx = X0; cells.forEach((ls, j) => { const col = cols[j], color = col.color ? col.color(r) : null; ls.forEach((l, k) => text(xx + 5, y - 2 - k * lead, l, size, col.font || (j === 0 ? 'F2' : 'F1'), color || (j === 0 ? P.ink : P.ink2))); xx += col.w; });
      y -= hh; line(X0, y + 4, X1, y + 4, P.line, 0.5); });
    y -= 6; };

  // ------------------------------------------------------------ page 1: the profile band
  newPage();
  const bandH = 232; rect(0, H - bandH, W, bandH, P.forest900); rect(0, H - bandH - 3, W, 3, P.gold);
  caps(X0, H - 40, PRODUCER, 7.5, P.gold); textR(X1, H - 40, REPORT_TYPE.toUpperCase(), 7, 'F2', P.onDark2);
  line(X0, H - 50, X1, H - 50, P.forest600, 0.6);
  const pcx = X0 + 52, pcy = H - 112, pr = 48;
  dot(pcx, pcy, pr + 3.5, P.gold);
  if (images.length) ops.push('q ' + circlePath(pcx, pcy, pr) + ' W n ' + n1(2 * pr) + ' 0 0 ' + n1(2 * pr) + ' ' + n1(pcx - pr) + ' ' + n1(pcy - pr) + ' cm /Im1 Do Q');
  else { dot(pcx, pcy, pr, P.forest700); textC(pcx, pcy - 9, initials, 26, 'F3', P.gold); }
  const nx = X0 + 124;
  text(nx, H - 94, fit(row.agent, 28, X1 - nx, 'F3'), 28, 'F3', P.white);
  text(nx, H - 114, fit(I.profile.position, 12, X1 - nx, 'F1'), 12, 'F1', P.onDark);
  text(nx, H - 131, fit(I.profile.department + (I.profile.focus ? ' · ' + I.profile.focus : ''), 8.5, X1 - nx, 'F1'), 8.5, 'F1', P.onDark2);
  const grid = [['Department', I.profile.department], ['Reporting manager', I.profile.manager], ['Authorization', I.profile.authorization], ['Report date', fmtDay(c.nowMs, tz)]];
  const gw = CW / 4; grid.forEach(([k, v], i) => { const gx = X0 + i * gw; if (i) line(gx - 6, H - 220, gx - 6, H - 178, P.forest600, 0.6); caps(gx, H - 186, k, 6.2, P.gold); wrap(v, 8.6, gw - 14, 'F2').slice(0, 2).forEach((l, j) => text(gx, H - 200 - j * 11, l, 8.6, 'F2', P.onDark)); });
  y = H - bandH - 30;
  // Verdict and headline.
  const vColor = /^Needs/.test(I.summary.verdict) ? P.bad : /^Delivering/.test(I.summary.verdict) ? P.good : /^Operating/.test(I.summary.verdict) ? P.warn : P.unknown;
  chip(X0, y, I.summary.verdict.toUpperCase(), vColor, true);
  textR(X1, y + 1, 'Report ' + I.reportId + ' · ' + fmtStamp(c.nowMs, tz), 6.8, 'F1', P.ink3);
  y -= 18;
  if (c.note) para(c.note, 8.5, 'F2', P.warn);
  // Scorecard (the same six blocks, attention and actions as the Intelligence Report tab, Khaneil's pick B).
  const kv = (k) => (k.value == null ? 'Unavailable' : k.unit === '%' ? k.value + '%' : k.unit === 'USD' ? '$' + Number(k.value).toFixed(2) : k.unit === 'state' ? String(k.value).replace(/^./, (ch) => ch.toUpperCase()) : String(k.value));
  const sc = scorecardOf(d, I);
  const tw = (CW - 5 * 8) / 6;
  need(70); sc.tiles.forEach((t, i) => { const tx = X0 + i * (tw + 8); rr(tx, y - 52, tw, 58, 6, P.white, P.line); rect(tx + 8, y - 1, 18, 2, P.gold);
    text(tx + 8, y - 12, fit(t.label, 6.8, tw - 14, 'F2'), 6.8, 'F2', P.ink2);
    const vs = t.value.length > 7 ? 12 : 18; text(tx + 8, y - 32, fit(t.value, vs, tw - 14, 'F3'), vs, 'F3', t.missing ? P.unknown : P.forest800);
    chip(tx + 8, y - 46, fit(t.chip, 6.5, tw - 26, 'F2'), BASIS_COLOR[t.tone] || P[t.tone] || P.unknown, false); });
  y -= 70;
  // Needs attention beside next actions.
  const half = (CW - 12) / 2, boxLines = (items, w) => items.map((x) => { const l = wrap(x.text, 7.8, w - 80, 'F1'); return l.length > 3 ? [...l.slice(0, 2), fit(l[2] + ' ' + l.slice(3).join(' '), 7.8, w - 80, 'F1')] : l; });
  const att = sc.attention.length ? sc.attention : [{ tag: 'None', tone: 'good', text: 'Nothing needs attention this cycle.' }];
  const act = sc.actions.length ? sc.actions : [{ tag: '-', tone: 'unknown', text: 'No suggestions in this report.' }];
  const la = boxLines(att, half), lb = boxLines(act, half);
  const bh = (ls) => 24 + ls.reduce((n, l) => n + l.length * 10 + 4, 0);
  const boxH = Math.max(bh(la), bh(lb)); need(boxH + 10);
  [[X0, 'Needs attention', att, la], [X0 + half + 12, 'Next actions · nothing applied', act, lb]].forEach(([bx, title, items, ls]) => {
    rr(bx, y - boxH + 8, half, boxH, 6, P.white, P.line); caps(bx + 10, y - 6, title, 6.5, P.goldDeep); let yy = y - 22;
    items.forEach((x, n) => { text(bx + 10, yy, fit(x.tag, 7, 54, 'F2'), 7, 'F2', P[x.tone] || P.ink2); ls[n].forEach((l, k) => text(bx + 66, yy - k * 10, l, 7.8, 'F1', P.ink)); yy -= ls[n].length * 10 + 4; }); });
  y -= boxH + 8;

  // ------------------------------------------------------------ the ten sections
  section('summary');
  para(I.summary.headline, 10.5, 'F3', P.forest800); y -= 4;
  I.summary.points.forEach(stmt);

  section('alignment', 40);
  stmt({ text: I.alignment.objectiveLabel + '. Focus: ' + I.alignment.focus + '.', basis: 'verified', evidence: 'Team in src/catalog/essentialRoles.ts and the catalog on main' });
  I.alignment.statements.forEach(stmt);
  if (I.alignment.missions.length) stmt({ text: 'Missions served: ' + I.alignment.missions.join(', ') + (I.alignment.goalAreas.length ? '. Goal areas: ' + I.alignment.goalAreas.map((g) => g.area + ' (' + g.deliverables + ')').join(', ') : '') + '.', basis: 'verified', evidence: 'Atlas database · mission deliverables' });
  stmt(I.alignment.progress);

  section('kpis', 60);
  para('Measured against ' + (I.profile.department || 'its role') + ' indicators, not a single yardstick for every agent.', 8, 'F1', P.ink3); y -= 2;
  table([{ t: 'Indicator', w: 140 }, { t: 'Value', w: 78, font: 'F2', color: (r) => (r[1] === 'Unavailable' ? P.unknown : P.forest800) }, { t: 'Basis', w: 92, color: (r) => BASIS_COLOR[r[5]] }, { t: 'Window · source', w: CW - 310 }],
    I.kpis.map((k) => [k.label, kv(k), k.basisLabel, k.window + ' · ' + k.source + (k.note ? '. ' + k.note : ''), '', k.basis]));
  if (I.catalogKpis.length) { subhead('Catalog KPIs, judged only on evidence', 30);
    table([{ t: 'KPI', w: 150 }, { t: 'Target', w: 130 }, { t: 'Status', w: 70, font: 'F2', color: (r) => (r[2] === 'Met' ? P.good : r[2] === 'Not met' ? P.bad : P.unknown) }, { t: 'Evidence', w: CW - 350 }],
      I.catalogKpis.map((k) => [k.name, k.target, k.state, k.evidence + (k.why ? '. ' + k.why : '')])); }
  // Trend chart: runs per day, only when there is something to draw.
  const days = d.days || [], max = Math.max(0, ...days.map((v) => v.ok + v.bad + v.other));
  if (d.readable && max) {
    subhead('Runs per day, last ' + days.length + ' days (New York) · execution, not outcomes', 110);
    const ch = 70, y0 = y - ch - 6, bw = CW / days.length;
    for (const t of [...new Set([Math.round(max / 2), max])].filter((v) => v > 0)) { const gy = y0 + (t / max) * ch; line(X0, gy, X1, gy, P.line, 0.4); textR(X0 - 4, gy - 2, String(t), 6, 'F1', P.ink3); }
    line(X0, y0, X1, y0, P.ink3, 0.6);
    days.forEach((v, i) => { let yy = y0; for (const [n, col] of [[v.ok, P.good], [v.bad, P.bad], [v.other, P.unknown]]) { if (!n) continue; const hh = (n / max) * ch; rect(X0 + i * bw + bw * 0.22, yy, bw * 0.56, hh, col); yy += hh; }
      if (i % 2 === 0) textC(X0 + i * bw + bw / 2, y0 - 9, v.label, 5.8, 'F1', P.ink3); });
    let lx = X0; for (const [lab, col] of [['Succeeded', P.good], ['Failed', P.bad], ['Other', P.unknown]]) { rect(lx, y0 - 21, 6, 6, col); text(lx + 9, y0 - 20, lab, 6.5, 'F1', P.ink3); lx += 56; }
    y = y0 - 32;
  } else para('No trend chart: ' + (d.state === 'no-workflow' ? 'no workflow is linked.' : !d.readable ? 'runs could not be read this cycle.' : 'no runs in the last ' + days.length + ' days.'), 7.6, 'F1', P.ink3);

  section('accomplishments', 50);
  if (!I.contributions.length) stmt({ text: 'No verified accomplishment or deliverable in this period.', basis: 'unavailable', evidence: (d.database && d.database.connected ? 'Atlas database read: nothing recorded' : 'Atlas database not read') });
  for (const k of I.contributions) {
    const rows = [['What was accomplished', k.what], ['Objective advanced', k.objective], ['Value created', k.value], ['What it learned', k.learned], ['Evidence', k.evidence], ['What should happen next', k.next]];
    const hs = rows.map(([, v]) => wrap(v, 8, CW - 150, 'F1').length * 11 + 3); const hh = hs.reduce((a, b) => a + b, 0) + 26;
    need(Math.min(hh, 300)); const top = y; rr(X0, y - hh + 12, CW, hh, 6, P.white, P.line); rect(X0, y - hh + 12, 3, hh, BASIS_COLOR[k.basis]);
    basisChip(X0 + 12, y, k.basis); caps(X0 + 18 + widthOf(BASIS[k.basis], 6.5, 'F2') + 10, y + 0.5, k.kind === 'execution' ? 'Execution' : k.kind === 'tasks' ? 'Mission tasks' : 'Deliverable', 6, P.ink3); y -= 16;
    rows.forEach(([lab, v], i) => { text(X0 + 12, y, lab, 7.2, 'F2', P.ink3); wrap(v, 8, CW - 150, 'F1').forEach((l, j) => text(X0 + 138, y - j * 11, l, 8, 'F1', P.ink)); y -= hs[i]; });
    y = top - hh - 2;
  }

  section('impact', 50);
  subhead('Operational');
  table([{ t: 'Measure', w: 150 }, { t: 'Value', w: 80, font: 'F2' }, { t: 'Basis', w: 92, color: (r) => BASIS_COLOR[r[4]] }, { t: 'Source', w: CW - 322 }], I.impact.operational.map((x) => [x.label, x.value, x.basisLabel, x.source + ' · ' + x.window, x.basis]));
  subhead('Business');
  table([{ t: 'Measure', w: 150 }, { t: 'Value', w: 80, font: 'F2', color: () => P.unknown }, { t: 'Basis', w: 92, color: (r) => BASIS_COLOR[r[4]] }, { t: 'Why', w: CW - 322 }], I.impact.business.map((x) => [x.label, x.value, x.basisLabel, x.note, x.basis]));
  para(I.impact.note, 7.6, 'F1', P.ink3);

  section('knowledge', 40);
  I.knowledge.statements.forEach(stmt);
  if (I.knowledge.skills.length || I.knowledge.tools.length) para([I.knowledge.skills.length ? 'Skills: ' + I.knowledge.skills.join(', ') : '', I.knowledge.tools.length ? 'Tools: ' + I.knowledge.tools.slice(0, 8).join(', ') : ''].filter(Boolean).join(' · '), 7.8, 'F1', P.ink2);

  section('collaboration', 40);
  const cb = I.collaboration;
  para(cb.team + (cb.teamPurpose ? ': ' + cb.teamPurpose : '') + ' ' + (cb.isLead ? 'Leads the team' : 'Reports to ' + cb.manager) + (cb.members.length ? '; works alongside ' + cb.members.join(', ') : '') + '.', 8.6, 'F1', P.ink);
  y -= 2;
  stmt({ text: 'Depends on ' + plural(cb.dependsOn, 'catalog entry') + ' (' + cb.crossTeamDependsOn + ' in other teams); relied on by ' + plural(cb.reliedOnBy, 'entry') + ' (' + cb.crossTeamReliedOnBy + ' in other teams).' + (cb.failingDependencies.length ? ' Failing now: ' + cb.failingDependencies.join(', ') + '.' : ''), basis: 'verified', evidence: 'Catalog dependencies on main' });
  if (cb.links.length) table([{ t: 'Link', w: 80 }, { t: 'Catalog entry', w: 150 }, { t: 'Owner · team', w: 150 }, { t: 'Health this cycle', w: CW - 380 }], cb.links.map((l) => [l.direction, l.name, l.owner + ' · ' + l.team + (l.crossTeam ? ' (other team)' : ''), l.health || '-']));

  section('risks', 40);
  if (!I.risks.length) para('No risk, blocker or opportunity found by the rules this cycle.', 8.4, 'F1', P.ink2);
  for (const r of I.risks) { const col = r.kind === 'blocker' ? P.bad : r.kind === 'risk' ? P.warn : P.good; const ls = wrap(r.text, 8.6, CW - 104, 'F1'), ev = wrap('Evidence: ' + r.evidence, 6.8, CW - 104, 'F1');
    need(ls.length * 12 + ev.length * 9 + 6); chip(X0, y, r.kind.toUpperCase(), col, true); text(X0 + 62, y + 0.6, r.priority, 6.5, 'F2', P.ink3); ls.forEach((l, i) => text(X0 + 100, y - i * 12, l, 8.6, 'F1', P.ink)); y -= ls.length * 12; ev.forEach((l) => { text(X0 + 100, y + 1.5, l, 6.8, 'F1', P.ink3); y -= 9; }); y -= 5; }

  section('actions', 40);
  if (!I.actions.length) para('No action suggested by the rules this cycle.', 8.4, 'F1', P.ink2);
  for (const a of I.actions) { const ls = wrap(a.action, 8.8, CW - 70, 'F1'), ev = wrap(a.status + ' · ' + a.evidence, 6.8, CW - 70, 'F1');
    need(ls.length * 12.5 + ev.length * 9 + 8); dot(X0 + 10, y + 3, 10, P.forest800); textC(X0 + 10, y, String(a.rank), 9, 'F3', P.gold);
    text(X0 + 28, y + 0.6, a.priority.toUpperCase(), 6.5, 'F2', a.priority === 'High' ? P.bad : a.priority === 'Medium' ? P.warn : P.ink3);
    ls.forEach((l, i) => text(X0 + 70, y - i * 12.5, l, 8.8, 'F1', P.ink)); y -= ls.length * 12.5; ev.forEach((l) => { text(X0 + 70, y + 1.5, l, 6.8, 'F1', P.ink3); y -= 9; }); y -= 8; }

  section('evidence', 60);
  const cp = I.evidence.completeness;
  para('Data completeness ' + (cp && cp.pct != null ? cp.pct + '% (' + cp.label + ')' : 'not applicable') + '. ' + ((cp && cp.method) || ''), 7.8, 'F1', P.ink2); y -= 2;
  table([{ t: 'Source', w: 110 }, { t: 'Status', w: 86, color: (r) => (r[1] === 'Available' ? P.good : /^Partly|^Stale/.test(r[1]) ? P.warn : P.bad) }, { t: 'Window', w: 120 }, { t: 'What was read', w: CW - 316 }], I.evidence.sources.map((s2) => [s2.source, s2.status, s2.window, s2.detail]));
  for (const r of I.evidence.rules) { const ls = wrap(r, 7.6, CW - 14, 'F1'); need(ls.length * 10 + 2); dot(X0 + 3, y + 2.5, 1.6, P.gold); ls.forEach((l, i) => text(X0 + 12, y - i * 10, l, 7.6, 'F1', P.ink2)); y -= ls.length * 10 + 2; }
  para('Report ' + I.reportId + ' · data format ' + INTEL_SCHEMA + ' · the same figures are in the Intelligence Workbook (XLSX) and Intelligence Data (JSON) of this run.', 6.8, 'F1', P.ink3);

  // ------------------------------------------------------------ operational appendix
  newPage();
  text(X0, y, 'Operational appendix', 15, 'F3', P.forest800); marks.push(['Operational appendix', pages.length, y + 18]); y -= 8; line(X0, y, X1, y, P.gold, 0.5); y -= 14;
  para('Condensed execution detail behind the indicators above. Runs show that work executed, not that it succeeded as a mission or a business result.', 7.8, 'F1', P.ink3); y -= 2;
  const A = I.appendix;
  if (A.workflows.length) table([{ t: 'Workflow', w: 150 }, { t: 'Source · state', w: 100 }, { t: 'Runs', w: 40 }, { t: 'Failed', w: 42 }, { t: 'Success', w: 50 }, { t: 'Latest', w: CW - 382 }],
    A.workflows.map((w) => [w.name, w.source + ' · ' + w.state, w.runs == null ? '-' : w.runs, w.failed == null ? '-' : w.failed, w.rate || '-', w.last || '-']), { size: 7, maxLines: 3 });
  else para('No workflow linked.', 7.8, 'F1', P.ink2);
  const facts = [['Runs seen', A.runsSeen], ['Window', A.window], ['Median / longest run', (A.median || '-') + ' / ' + (A.longest || '-')], ['Busiest hours', A.busiest], ['How runs start', 'Scheduled ' + A.mix.scheduled + ' · event ' + A.mix.event + ' · by hand ' + A.mix.manual + ' · other ' + A.mix.other], ['Schedules', A.schedules], ['Data warnings', A.stale]];
  subhead('Run figures', 40);
  for (const [k, v] of facts) { const ls = wrap(String(v == null ? '' : v), 7.6, CW - 130, 'F1'); need(ls.length * 10 + 3); text(X0, y, k, 7.2, 'F2', P.ink3); ls.forEach((l, i) => text(X0 + 128, y - i * 10, l, 7.6, 'F1', P.ink)); y -= ls.length * 10 + 3; }
  if (A.autonomy.length) { subhead('Autonomy readiness (Khaneil decides any change)', 40);
    table([{ t: 'Check', w: 220 }, { t: 'Status', w: 60, font: 'F2', color: (r) => (r[1] === 'Met' ? P.good : r[1] === 'Not met' ? P.bad : P.unknown) }, { t: 'Evidence', w: CW - 280 }], A.autonomy.map((k) => [k.check, k.state, k.evidence]), { size: 7 }); }
  pages.push(ops);

  // ------------------------------------------------------------ footers, objects, bookmarks
  pages.forEach((p, i) => { ops = p; line(X0, 40, X1, 40, P.line, 0.5); text(X0, 28, PRODUCER + ' · Filed in the ' + REPOSITORY + ' · No AI wrote this report', 6.5, 'F1', P.ink3); textR(X1, 28, 'Page ' + (i + 1) + ' of ' + pages.length, 6.8, 'F2', P.ink3); });
  const objs = [];
  objs[1] = '<< /Type /Catalog /Pages 2 0 R /Outlines OUTLINES /PageMode /UseOutlines >>';
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  objs[5] = '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold /Encoding /WinAnsiEncoding >>';
  let next = 6; const imgId = images.length ? next++ : 0;
  if (images.length) { const im = images[0]; objs[imgId] = '<< /Type /XObject /Subtype /Image /Width ' + im.w + ' /Height ' + im.h + ' /ColorSpace /' + (im.comps === 1 ? 'DeviceGray' : 'DeviceRGB') + ' /BitsPerComponent 8 /Filter /DCTDecode /Length ' + im.buf.length + ' >>\nstream\n' + im.buf.toString('latin1') + '\nendstream'; }
  const pageIds = [];
  pages.forEach((p) => { const pid = next++, cid = next++; pageIds.push(pid); const body = p.join('\n');
    objs[pid] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >>' + (imgId ? ' /XObject << /Im1 ' + imgId + ' 0 R >>' : '') + ' >> /Contents ' + cid + ' 0 R >>';
    objs[cid] = '<< /Length ' + Buffer.byteLength(body, 'latin1') + ' >>\nstream\n' + body + '\nendstream'; });
  objs[2] = '<< /Type /Pages /Kids [' + pageIds.map((id) => id + ' 0 R').join(' ') + '] /Count ' + pages.length + ' >>';
  const outlineId = next++, itemIds = marks.map(() => next++);
  marks.forEach(([title, pi, yy], i) => { objs[itemIds[i]] = '<< /Title (' + esc(title) + ') /Parent ' + outlineId + ' 0 R' + (i ? ' /Prev ' + itemIds[i - 1] + ' 0 R' : '') + (i < marks.length - 1 ? ' /Next ' + itemIds[i + 1] + ' 0 R' : '') + ' /Dest [' + pageIds[pi] + ' 0 R /XYZ 0 ' + n1(Math.min(H, yy + 10)) + ' 0] >>'; });
  objs[outlineId] = '<< /Type /Outlines' + (marks.length ? ' /First ' + itemIds[0] + ' 0 R /Last ' + itemIds[itemIds.length - 1] + ' 0 R' : '') + ' /Count ' + marks.length + ' >>';
  objs[1] = objs[1].replace('OUTLINES', outlineId + ' 0 R');
  const infoId = next++;
  // Document information is UTF-16 (the em dash in the title is not in the PDF's own text encoding).
  const u16 = (s2) => '<FEFF' + [...String(s2)].map((ch) => ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')).join('') + '>';
  objs[infoId] = '<< /Title ' + u16(I.names.pdf.title.replace(/ \(PDF\)$/, '')) + ' /Author ' + u16(PRODUCER) + ' /Subject ' + u16(REPORT_TYPE + ', filed in the ' + REPOSITORY) + ' /Keywords ' + u16(I.reportId + ' ' + INTEL_SCHEMA) + ' /Producer ' + u16(PRODUCER) + ' /Creator ' + u16('Atlas agent self-reports') + ' >>';
  let out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'; const offs = [];
  for (let i = 1; i < objs.length; i++) { offs[i] = Buffer.byteLength(out, 'latin1'); out += i + ' 0 obj\n' + objs[i] + '\nendobj\n'; }
  const xref = Buffer.byteLength(out, 'latin1');
  out += 'xref\n0 ' + objs.length + '\n0000000000 65535 f \n' + offs.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += 'trailer\n<< /Size ' + objs.length + ' /Root 1 0 R /Info ' + infoId + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return { bytes: Buffer.from(out, 'latin1'), pages: pages.length, sections: marks.map((m) => m[0]) };
}

// ---------------------------------------------------------------- Excel workbook (.xlsx, stored zip)

const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
/** A zip with no compression: enough for a valid .xlsx and no library needed. */
function zipStored(files) {
  const locals = [], centrals = []; let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8'), data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data, 'utf8'), crc = crc32(data);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(0, 8); lh.writeUInt16LE(0, 10); lh.writeUInt16LE(0x5b21, 12);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(0, 10); ch.writeUInt16LE(0, 12); ch.writeUInt16LE(0x5b21, 14);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, name, data); centrals.push(ch, name); offset += 30 + name.length + data.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
// Strips characters XML cannot hold: control characters and U+FFFE / U+FFFF (written as the characters
// themselves, because the n8n editor API turns \u escapes into characters and the copy must match).
const xmlText = (s) => String(s).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F￾￿]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = (i) => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
// Cell styles (xl/styles.xml cellXfs, by index). Bold green headers, bold first column, thin borders,
// and colour by meaning: green good, red bad, amber needs a look, blue low priority, grey no data.
const XF = { header: 1, text: 2, num: 3, good: 4, bad: 5, warn: 6, info: 7, key: 8, none: 9, keyNum: 10, title: 11, subtitle: 12, pct: 13, usd: 14, block: 15, header2: 16 };
const pct = (v) => { const m = /^(\d+(?:\.\d+)?)%$/.exec(String(v)); return m ? Number(m[1]) : null; };
/** The colour a value earns in its column, or null for plain. Only judges what the value says; never guesses. */
function toneOf(key, v) {
  if (v === '' || v == null) return null;
  const s = String(v);
  if (/^(No data|Not connected|Not documented|Unknown)\b/.test(s)) return 'none';
  switch (key) {
    case 'priority': return s === 'High' ? 'bad' : s === 'Medium' ? 'warn' : s === 'Low' ? 'info' : null;
    case 'failed': return typeof v === 'number' ? (v > 0 ? 'bad' : 'good') : null;
    case 'succeeded': return typeof v === 'number' && v > 0 ? 'good' : null;
    case 'success_rate': { const n = pct(s); return n == null ? 'warn' : n >= 95 ? 'good' : n >= 80 ? 'warn' : 'bad'; }
    case 'data_state': return s === 'Read' ? 'good' : s === 'Partly read' ? 'warn' : s === 'Not connected' ? 'bad' : 'none';
    case 'catalog_status': return s === 'active' ? 'good' : s === 'paused' ? 'warn' : s === 'retired' ? 'none' : null;
    case 'availability': return s === 'Available' ? 'good' : s === 'Unavailable' ? 'bad' : s === 'Not used' ? 'none' : 'warn';
    case 'stale_flags': return s === 'None' ? 'good' : 'warn';
    case 'status_label': return s === 'Available' ? 'good' : /^(Partly|Stale)/.test(s) ? 'warn' : /^(Unauthorized|Unavailable)/.test(s) ? 'bad' : 'none';
    case 'kpi_state': return s === 'Met' ? 'good' : s === 'Not met' ? 'bad' : 'none';
    case 'last_failure': return /^None/.test(s) ? 'good' : 'bad';
    case 'recommendations': return typeof v === 'number' && v > 0 ? 'warn' : null;
    default: return null;
  }
}
/**
 * One worksheet. Plain sheets are a header row and rows. Intelligence sheets may add: intro (a title and a
 * line under it, above the table), blocks (more tables below the main one), formulas ({ f, v } cells),
 * cell styles by name ({ v, s }), conditional formats per column (cf) and one chart (chart).
 */
function sheetXml(sheet, idx) {
  const { columns, rows } = sheet;
  const hr = sheet.intro ? 4 : 1; // header row of the main table
  const cell = (raw, r, ci, style) => {
    const ref = colName(ci) + r; let v = raw;
    if (v && typeof v === 'object' && !Array.isArray(v)) { if (v.s && XF[v.s] != null) style = XF[v.s]; if (v.f) { const num = typeof v.v === 'number' && Number.isFinite(v.v); return '<c r="' + ref + '"' + (num || v.v == null ? '' : ' t="str"') + ' s="' + style + '"><f>' + xmlText(v.f) + '</f>' + (v.v == null ? '' : '<v>' + xmlText(String(v.v)) + '</v>') + '</c>'; } v = v.v; }
    const st = ' s="' + style + '"'; if (v === '' || v == null) return '<c r="' + ref + '"' + st + '/>'; if (typeof v === 'number' && Number.isFinite(v)) return '<c r="' + ref + '"' + st + '><v>' + v + '</v></c>'; return '<c r="' + ref + '" t="inlineStr"' + st + '><is><t xml:space="preserve">' + xmlText(String(v).slice(0, 32000)) + '</t></is></c>'; };
  const styleOf = (key, v, ci) => { const raw = v && typeof v === 'object' ? v.v : v; const t = toneOf(key, raw); if (t) return XF[t]; const n = typeof raw === 'number' || (v && typeof v === 'object' && v.f); return ci === 0 ? (n ? XF.keyNum : XF.key) : n ? XF.num : XF.text; };
  const out = []; let r = 1;
  if (sheet.intro) { out.push('<row r="1" ht="26" customHeight="1">' + cell(sheet.intro[0], 1, 0, XF.title) + '</row>', '<row r="2">' + cell(sheet.intro[1] || '', 2, 0, XF.subtitle) + '</row>'); r = hr; }
  const head = (cols, rr) => '<row r="' + rr + '" ht="30" customHeight="1">' + cols.map((c, i) => cell(c.title, rr, i, sheet.intro ? XF.header2 : XF.header)).join('') + '</row>';
  out.push(head(columns, r));
  rows.forEach((x, ri) => out.push('<row r="' + (r + ri + 1) + '">' + columns.map((c, i) => cell(x[c.key], r + ri + 1, i, styleOf(c.key, x[c.key], i))).join('') + '</row>'));
  const lastMain = r + Math.max(rows.length, 1);
  // More tables under the main one, each with its own heading row and header row.
  const blockAt = []; let br = lastMain + 3;
  for (const b of sheet.blocks || []) {
    out.push('<row r="' + br + '" ht="20" customHeight="1">' + cell(b.title, br, 0, XF.block) + '</row>');
    out.push(head(b.columns, br + 1));
    b.rows.forEach((x, ri) => out.push('<row r="' + (br + 2 + ri) + '">' + b.columns.map((c, i) => cell(x[c.key], br + 2 + ri, i, styleOf(c.key, x[c.key], i))).join('') + '</row>'));
    blockAt.push({ head: br + 1, first: br + 2, last: br + 1 + Math.max(b.rows.length, 1) }); br += b.rows.length + 5;
  }
  const widths = columns.map((c, i) => Math.max(c.width || 18, ...(sheet.blocks || []).map((b) => (b.columns[i] && b.columns[i].width) || 0)));
  const maxCols = Math.max(columns.length, ...(sheet.blocks || []).map((b) => b.columns.length));
  for (let i = columns.length; i < maxCols; i++) widths.push(Math.max(...(sheet.blocks || []).map((b) => (b.columns[i] && b.columns[i].width) || 18)));
  // Conditional formats over the main table's data cells (Verified green, Unavailable grey and so on).
  let prio = 1; const cfs = [];
  for (const rule of sheet.cf || []) { const ci = columns.findIndex((c) => c.key === rule.key); if (ci < 0 || !rows.length) continue; const ref = colName(ci) + (r + 1) + ':' + colName(ci) + lastMain;
    if (rule.dataBar) cfs.push('<conditionalFormatting sqref="' + ref + '"><cfRule type="dataBar" priority="' + prio++ + '"><dataBar><cfvo type="min"/><cfvo type="max"/><color rgb="' + rule.dataBar + '"/></dataBar></cfRule></conditionalFormatting>');
    for (const t of rule.text || []) cfs.push('<conditionalFormatting sqref="' + ref + '"><cfRule type="containsText" dxfId="' + DXF[t.style] + '" priority="' + prio++ + '" operator="containsText" text="' + xmlText(t.text) + '"><formula>NOT(ISERROR(SEARCH("' + xmlText(t.text) + '",' + colName(ci) + (r + 1) + ')))</formula></cfRule></conditionalFormatting>'); }
  const filter = rows.length || !sheet.intro ? '<autoFilter ref="A' + r + ':' + colName(columns.length - 1) + (r + rows.length) + '"/>' : '';
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><tabColor rgb="' + (sheet.tab || 'FF0F766E') + '"/></sheetPr><sheetViews><sheetView workbookViewId="0" zoomScale="110"' + (sheet.intro ? ' showGridLines="0"' : '') + '><pane xSplit="1" ySplit="' + r + '" topLeftCell="B' + (r + 1) + '" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>'
    + '<cols>' + widths.map((w, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>').join('') + '</cols>'
    + '<sheetData>' + out.join('') + '</sheetData>' + filter + cfs.join('') + '<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup orientation="landscape" fitToHeight="0"/>' + (sheet.chart ? '<drawing r:id="rId1"/>' : '') + '</worksheet>';
  return { xml, headerRow: r, lastRow: lastMain, blocks: blockAt, maxCols };
}
/** A column chart (stacked or clustered) from a table on the same sheet. Only drawn when it says something. */
function chartXml(sheet, at) {
  const ch = sheet.chart, src = ch.block == null ? { head: at.headerRow, first: at.headerRow + 1, last: at.lastRow } : at.blocks[ch.block];
  const cols = ch.block == null ? sheet.columns : sheet.blocks[ch.block].columns, nm = "'" + sheet.name.slice(0, 31).replace(/'/g, "''") + "'";
  const col = (key) => colName(cols.findIndex((c) => c.key === key));
  const rowsOf = ch.block == null ? sheet.rows : sheet.blocks[ch.block].rows;
  const cat = '<c:cat><c:strRef><c:f>' + nm + '!$' + col(ch.cat) + '$' + src.first + ':$' + col(ch.cat) + '$' + src.last + '</c:f><c:strCache><c:ptCount val="' + rowsOf.length + '"/>' + rowsOf.map((x, i) => '<c:pt idx="' + i + '"><c:v>' + xmlText(String(x[ch.cat])) + '</c:v></c:pt>').join('') + '</c:strCache></c:strRef></c:cat>';
  const ser = ch.series.map((s, i) => '<c:ser><c:idx val="' + i + '"/><c:order val="' + i + '"/><c:tx><c:v>' + xmlText(s.name) + '</c:v></c:tx><c:spPr><a:solidFill><a:srgbClr val="' + s.color + '"/></a:solidFill></c:spPr><c:invertIfNegative val="0"/>' + cat
    + '<c:val><c:numRef><c:f>' + nm + '!$' + col(s.key) + '$' + src.first + ':$' + col(s.key) + '$' + src.last + '</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="' + rowsOf.length + '"/>' + rowsOf.map((x, j) => '<c:pt idx="' + j + '"><c:v>' + (Number(x[s.key]) || 0) + '</c:v></c:pt>').join('') + '</c:numCache></c:numRef></c:val></c:ser>').join('');
  const axTx = '<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="800"><a:solidFill><a:srgbClr val="4D6054"/></a:solidFill></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>';
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:roundedCorners val="0"/><c:chart>'
    + '<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1100" b="1"><a:solidFill><a:srgbClr val="1C3027"/></a:solidFill></a:defRPr></a:pPr><a:r><a:rPr lang="en-US" sz="1100" b="1"><a:solidFill><a:srgbClr val="1C3027"/></a:solidFill></a:rPr><a:t>' + xmlText(ch.title) + '</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/>'
    + '<c:plotArea><c:layout/><c:barChart><c:barDir val="col"/><c:grouping val="' + (ch.stacked ? 'stacked' : 'clustered') + '"/><c:varyColors val="0"/>' + ser + '<c:gapWidth val="60"/>' + (ch.stacked ? '<c:overlap val="100"/>' : '') + '<c:axId val="5001"/><c:axId val="5002"/></c:barChart>'
    + '<c:catAx><c:axId val="5001"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln><a:solidFill><a:srgbClr val="DED8C8"/></a:solidFill></a:ln></c:spPr>' + axTx + '<c:crossAx val="5002"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>'
    + '<c:valAx><c:axId val="5002"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines><c:spPr><a:ln><a:solidFill><a:srgbClr val="EFEADD"/></a:solidFill></a:ln></c:spPr></c:majorGridlines><c:title><c:tx><c:rich><a:bodyPr rot="-5400000"/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="800"/></a:pPr><a:r><a:rPr lang="en-US" sz="800"/><a:t>' + xmlText(ch.yTitle || '') + '</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:numFmt formatCode="0" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>' + axTx + '<c:crossAx val="5001"/><c:crosses val="autoZero"/><c:crossBetween val="between"/></c:valAx></c:plotArea>'
    + '<c:legend><c:legendPos val="b"/><c:overlay val="0"/>' + axTx + '</c:legend><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln><a:solidFill><a:srgbClr val="DED8C8"/></a:solidFill></a:ln></c:spPr></c:chartSpace>';
}
const drawingXml = (a) => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart">'
  + '<xdr:twoCellAnchor><xdr:from><xdr:col>' + a.from[0] + '</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>' + a.from[1] + '</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>' + a.to[0] + '</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>' + a.to[1] + '</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>'
  + '<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="2" name="Chart 1"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart r:id="rId1"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>';
// Differential styles for conditional formats (xl/styles.xml dxfs, by index).
const DXF = { good: 0, bad: 1, warn: 2, none: 3, info: 4 };
/** A workbook from [{ name, columns: [{key,title,width}], rows, ...optional intelligence features }]. */
function buildXlsx(sheets) {
  const built = sheets.map((s, i) => sheetXml(s, i));
  const charts = sheets.map((s, i) => (s.chart ? i : -1)).filter((i) => i >= 0);
  const ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
    + sheets.map((_, i) => '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')
    + charts.map((i, n) => '<Override PartName="/xl/drawings/drawing' + (n + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/><Override PartName="/xl/charts/chart' + (n + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>').join('') + '</Types>';
  const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
  const wb = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
    + sheets.map((s, i) => '<sheet name="' + xmlText(s.name.slice(0, 31)) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') + '</sheets>'
    + '<definedNames>' + sheets.map((s, i) => (s.rows.length || !s.intro ? '<definedName name="_xlnm._FilterDatabase" localSheetId="' + i + '" hidden="1">\'' + xmlText(s.name.slice(0, 31)) + '\'!$A$' + built[i].headerRow + ':$' + colName(s.columns.length - 1) + '$' + (built[i].headerRow + s.rows.length) + '</definedName>' : '')).join('') + '</definedNames><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>';
  const wbRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + sheets.map((_, i) => '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('')
    + '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
  const font = (o) => '<font>' + (o.b ? '<b/>' : '') + (o.i ? '<i/>' : '') + '<sz val="' + (o.sz || 11) + '"/><color rgb="' + (o.c || 'FF1F2933') + '"/><name val="' + (o.n || 'Calibri') + '"/></font>';
  const fill = (rgb) => '<fill><patternFill patternType="solid"><fgColor rgb="' + rgb + '"/><bgColor indexed="64"/></patternFill></fill>';
  const thin = '<left style="thin"><color rgb="FFD1D5DB"/></left><right style="thin"><color rgb="FFD1D5DB"/></right><top style="thin"><color rgb="FFD1D5DB"/></top><bottom style="thin"><color rgb="FFD1D5DB"/></bottom><diagonal/>';
  // fonts: 0 body, 1 header white bold, 2 key bold, 3 green bold, 4 red bold, 5 amber bold, 6 blue bold, 7 grey italic-ish,
  // 8 title (serif, forest), 9 subtitle (grey italic), 10 block heading (gold-deep bold), 11 header gold bold
  const fonts = [{}, { b: 1, c: 'FFFFFFFF' }, { b: 1, c: 'FF0F3D2E' }, { b: 1, c: 'FF166534' }, { b: 1, c: 'FF991B1B' }, { b: 1, c: 'FF92400E' }, { b: 1, c: 'FF1E40AF' }, { c: 'FF6B7280' },
    { b: 1, sz: 16, c: 'FF1C3027', n: 'Georgia' }, { i: 1, sz: 10, c: 'FF6A7B6F' }, { b: 1, sz: 11, c: 'FF7D5F25' }, { b: 1, c: 'FFE9ECDF' }];
  // fills: 0 none, 1 gray125 (required), 2 header green, 3 good, 4 bad, 5 warn, 6 info, 7 no data, 8 key column, 9 forest header
  const fills = ['FF0F3D2E', 'FFDCFCE7', 'FFFEE2E2', 'FFFEF3C7', 'FFDBEAFE', 'FFF3F4F6', 'FFECFDF5', 'FF1C3027'];
  const xf = (f, fi, h, wrap, numFmt, border) => '<xf numFmtId="' + (numFmt || 0) + '" fontId="' + f + '" fillId="' + fi + '" borderId="' + (border == null ? 1 : border) + '" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"' + (numFmt ? ' applyNumberFormat="1"' : '') + '><alignment ' + (h ? 'horizontal="' + h + '" ' : '') + 'vertical="center"' + (wrap ? ' wrapText="1"' : '') + '/></xf>';
  // 0-10 as before; 11 title, 12 subtitle, 13 percent, 14 dollars, 15 block heading, 16 forest header
  const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>', xf(1, 2, 'center', 1), xf(0, 0, '', 1), xf(0, 0, 'right'), xf(3, 3, 'center', 1), xf(4, 4, 'center', 1), xf(5, 5, 'center', 1), xf(6, 6, 'center', 1), xf(2, 8, '', 1), xf(7, 7, 'center', 1), xf(2, 8, 'right'),
    xf(8, 0, '', 0, 0, 0), xf(9, 0, '', 0, 0, 0), xf(0, 0, 'right', 0, 9), xf(0, 0, 'right', 0, 164), xf(10, 0, '', 0, 0, 0), xf(11, 9, 'center', 1)];
  const dxf = (c, f) => '<dxf><font><b/><color rgb="' + c + '"/></font><fill><patternFill patternType="solid"><bgColor rgb="' + f + '"/></patternFill></fill></dxf>';
  const styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/></numFmts><fonts count="' + fonts.length + '">' + fonts.map(font).join('') + '</fonts>'
    + '<fills count="' + (fills.length + 2) + '"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' + fills.map(fill).join('') + '</fills>'
    + '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>' + thin + '</border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + '<cellXfs count="' + xfs.length + '">' + xfs.join('') + '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
    + '<dxfs count="5">' + dxf('FF2F5A33', 'FFE3EDDF') + dxf('FF8A3328', 'FFF6E1DC') + dxf('FF7D5F25', 'FFF6ECD6') + dxf('FF6A7B6F', 'FFF0F0EC') + dxf('FF314636', 'FFE7ECE4') + '</dxfs></styleSheet>';
  const files = [{ name: '[Content_Types].xml', data: ct }, { name: '_rels/.rels', data: rels }, { name: 'xl/workbook.xml', data: wb }, { name: 'xl/_rels/workbook.xml.rels', data: wbRels }, { name: 'xl/styles.xml', data: styles },
    ...built.map((b, i) => ({ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', data: b.xml }))];
  charts.forEach((i, n) => {
    const s = sheets[i], at = built[i], src = s.chart.block == null ? { head: at.headerRow } : at.blocks[s.chart.block];
    const from = s.chart.anchor || [at.maxCols + 1, src.head - 1];
    files.push({ name: 'xl/worksheets/_rels/sheet' + (i + 1) + '.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing' + (n + 1) + '.xml"/></Relationships>' },
      { name: 'xl/drawings/drawing' + (n + 1) + '.xml', data: drawingXml({ from, to: [from[0] + 9, from[1] + 18] }) },
      { name: 'xl/drawings/_rels/drawing' + (n + 1) + '.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart' + (n + 1) + '.xml"/></Relationships>' },
      { name: 'xl/charts/chart' + (n + 1) + '.xml', data: chartXml(s, at) });
  });
  return zipStored(files);
}
const COL = (key, title, width) => ({ key, title, width });
/** One row per workflow an agent runs (its own and the automations it owns). Unread workflows keep blank numbers. */
function workflowRows(c) {
  return c.agents.flatMap((a) => (((c.details || {})[a.agent_id] || {}).workflows || []).map((w) => ({ agent: a.agent, workflow: w.name, run_for: w.owner, source: w.source, state: w.state,
    runs_total: w.read ? w.runs : '', succeeded: w.read ? w.ok : '', failed: w.read ? w.bad : '', success_rate: w.rate || (w.read ? (w.runs ? 'No finished runs' : 'No runs in the window') : 'Not connected'), last_run: w.last || (w.read ? 'None in the window' : 'Unknown') })));
}
/** Team, lead and links for each agent. */
function orgRows(c) {
  return c.agents.map((a) => { const o = ((c.details || {})[a.agent_id] || {}).org;
    if (!o) return { agent: a.agent, title: a.role, team: 'Team not read', team_lead: '', is_lead: '', teammates: '', depends_on: 'Not read', relied_on_by: 'Not read', cross_team: '' };
    return { agent: a.agent, title: ((c.details || {})[a.agent_id] || {}).title || a.role, team: o.team, team_lead: o.lead, is_lead: o.isLead ? 'Yes' : 'No', teammates: o.members.join(', ') || 'None',
      depends_on: o.dependsOn.map((x) => x.name + ' (' + x.owner + ', ' + x.team + ', ' + x.health + ')').join('; ') || 'Nothing listed',
      also_needs: (o.needs || []).join(', ') || 'Nothing listed', skills: (o.skills || []).join(', ') || 'None',
      relied_on_by: o.dependents.map((x) => x.name + ' (' + x.owner + ', ' + x.team + ')').join('; ') || 'Nothing listed',
      cross_team: o.dependsOn.filter((x) => x.crossTeam).length + o.dependents.filter((x) => x.crossTeam).length }; });
}
/** Runs per day for the chart window; blank (unknown) when the agent's runs could not be read. */
function dailyRows(c) {
  return c.agents.map((a) => { const d = (c.details || {})[a.agent_id]; const row = { agent: a.agent, data_state: a.data_state };
    if (!d) return row; d.days.forEach((v, i) => { row['d' + i] = d.readable ? v.ok + v.bad + v.other : ''; }); row.failed_14 = d.readable ? d.days.reduce((s2, v) => s2 + v.bad, 0) : ''; return row; });
}
/** The four workbook sheets Khaneil asked for (2026-11-23). */
/** One row per database entry an agent's numbers come from; a not-connected agent gets one row saying why. */
function databaseRows(c) {
  return c.agents.flatMap((a) => {
    const db = ((c.details || {})[a.agent_id] || {}).database;
    if (!db || !db.connected) return [{ agent: a.agent, recorded_for: a.agent, state: db ? db.note : 'Not read' }];
    if (!db.entries.length) return [{ agent: a.agent, recorded_for: a.agent, state: 'Connected: nothing recorded' }];
    return db.entries.map((e) => ({ agent: a.agent, recorded_for: e.name, state: 'Connected · ' + db.windowDays + ' days', runs: e.runs, succeeded: e.succeeded, failed: e.failed, tokens: e.inputTokens + e.outputTokens, cost_usd: e.costUsd,
      memories: e.memoryItems, verified: e.memoryVerified, to_check: e.memoryToCheck, procedures: e.memoryProcedures, lessons: e.memoryLessons, reviews: e.feedback ? e.feedbackPassed + ' of ' + e.feedback : 'None', last_run: e.lastRunAt || 'None' }));
  });
}
/** One row per readiness check, so each agent's evidence for the next autonomy level can be filtered. */
function autonomyRows(c) {
  return c.agents.flatMap((a) => {
    const au = ((c.details || {})[a.agent_id] || {}).autonomy;
    if (!au) return [];
    const base = { agent: a.agent, level: au.level == null ? '' : au.level, label: au.label, next: au.next == null ? 'None' : au.next + ' · ' + au.nextLabel, verdict: au.verdict };
    return au.next == null ? [base] : au.checks.map((k) => ({ ...base, check: k.label, state: k.state, evidence: k.evidence }));
  });
}
/** Workbook rows for the workforce figures, source health and KPIs of every agent in the cycle. */
function figureRows(c) {
  return c.agents.flatMap((a) => (((c.details || {})[a.agent_id] || {}).metrics || []).map((m) => ({ agent: a.agent, figure: m.label, value: m.value == null ? '' : m.value, unit: m.unit, status_label: m.statusLabel, window: m.window, source: m.source, method: m.method, note: m.note, freshness: m.freshness || '' })));
}
function healthRows(c) {
  return c.agents.flatMap((a) => { const d = (c.details || {})[a.agent_id] || {};
    return (d.health || []).map((h) => ({ agent: a.agent, source: h.source, status_label: h.label, window: h.window, diagnostic: h.diagnostic, evidence: h.evidence.map((e) => e.label + ' ' + e.url).join(' | '), collected_at: h.collectedAt, completeness: d.completeness && d.completeness.pct != null ? d.completeness.pct + '%' : '' })); });
}
function layerRows(c) {
  return c.agents.flatMap((a) => (((c.details || {})[a.agent_id] || {}).layers || []).map((l) => ({ agent: a.agent, layer: l.label, status_label: l.statusLabel, value: l.value, source: l.source, method: l.method, evidence: l.evidence })));
}
function kpiRows(c) {
  return c.agents.flatMap((a) => { const ev = ((c.details || {})[a.agent_id] || {}).evaluation;
    if (!ev) return [];
    if (!ev.kpis.length) return [{ agent: a.agent, kpi: 'None in its catalog entry', verdict: ev.verdict }];
    return ev.kpis.map((k) => ({ agent: a.agent, kpi: k.name, kind: k.kind, target: k.target, kpi_state: k.state, sample: k.sample, evidence: k.evidence, why: k.why, verdict: (ev.score != null ? 'Score ' + ev.score + '% · ' : '') + ev.verdict })); });
}
function workbookSheets(c) {
  const k = c.counts;
  const overview = [
    ['Report date', fmtStamp(c.nowMs, c.tz || DEFAULT_TZ)], ['Collected at (UTC)', new Date(c.nowMs).toISOString()], ['Run', c.mode], ['Schedule state', c.scheduleState],
    ['Agents in the catalog', k.agents], ['Agents with run data read', k.read], ['Agents with runs seen', k.withRuns], ['Agents with no workflow linked (no data)', k.noData], ['Agents not connected (source unreadable)', k.notConnected],
    ['Runs seen (all sources, windows below)', k.runs], ['Succeeded', k.succeeded], ['Failed', k.failed], ['Success rate of finished runs', k.successRate == null ? 'No finished runs' : k.successRate + '%'],
    ['Suggestions', k.recs], ['High / medium / low', k.high + ' / ' + k.medium + ' / ' + k.low], ['Agents with stale-data warnings', k.stale],
    ['Sources available', c.sources.filter((s) => s.availability === 'Available').length + ' of ' + c.sources.length],
    ...c.sources.map((s) => ['Window: ' + s.source, s.coverage + ' (' + s.availability + ')']),
    ...(c.note ? [['Note', c.note]] : []),
    ...(c.failures && c.failures.length ? [['Not completed this cycle', c.failures.join('; ') + ' (retry: run the workflow by hand)']] : []),
  ].map(([item, value]) => ({ item, value }));
  return [
    { name: 'Overview', tab: 'FF0F3D2E', columns: [COL('item', 'Item', 44), COL('value', 'Value', 70)], rows: overview },
    { name: 'Agent Reports', tab: 'FF0F766E', columns: [COL('agent', 'Agent', 20), COL('role', 'Role', 28), COL('team', 'Team', 22), COL('agent_id', 'Agent id', 26), COL('reports_at_et', 'Reports at', 11), COL('catalog_status', 'Catalog status', 13), COL('live_state', 'Live state', 22), COL('data_state', 'Data', 13), COL('window', 'Window', 40),
      COL('runs_seen', 'Runs seen', 30), COL('runs_total', 'Runs', 8), COL('succeeded', 'Succeeded', 10), COL('failed', 'Failed', 8), COL('success_rate', 'Success rate', 13), COL('median_duration', 'Median', 10), COL('longest_duration', 'Longest', 10),
      COL('last_run', 'Last run', 40), COL('last_failure', 'Last failure', 40), COL('scheduled_runs', 'Scheduled', 10), COL('event_runs', 'Event', 8), COL('manual_runs', 'Manual', 8), COL('busiest_hours_et', 'Busiest hours', 26),
      COL('schedules_et', 'Schedules', 40), COL('github_workflows', 'GitHub workflows', 26), COL('n8n_published', 'n8n published', 34), COL('n8n_drafts', 'n8n drafts', 30), COL('memory_service', 'Memory service', 30), COL('atlas_runs', 'Atlas runs', 12), COL('atlas_memory_items', 'Memory items', 12),
      COL('budget', 'Budget / limits', 40), COL('stale_flags', 'Stale-data warnings', 50), COL('recommendations', 'Suggestions', 11)], rows: c.agents },
    { name: 'Workflow Recommendations', tab: 'FFB45309', columns: [COL('agent', 'Agent', 20), COL('agent_id', 'Agent id', 26), COL('priority', 'Priority', 10), COL('rule', 'Rule', 22), COL('condition', 'Condition', 44), COL('evidence', 'Evidence', 50), COL('suggested_change', 'Suggested change', 60), COL('review_status', 'Review status', 36), COL('last_seen', 'Last seen (UTC)', 24)], rows: c.recs },
    { name: 'Workflows', tab: 'FF15803D', columns: [COL('agent', 'Agent', 20), COL('workflow', 'Workflow', 36), COL('run_for', 'Run for', 28), COL('source', 'Source', 10), COL('state', 'State', 22), COL('runs_total', 'Runs', 8), COL('succeeded', 'Succeeded', 10), COL('failed', 'Failed', 8), COL('success_rate', 'Success rate', 13), COL('last_run', 'Last run', 34)], rows: workflowRows(c) },
    { name: 'Organization', tab: 'FF7C3AED', columns: [COL('agent', 'Agent', 20), COL('title', 'Title', 30), COL('team', 'Team', 22), COL('team_lead', 'Team lead', 20), COL('is_lead', 'Leads the team', 13), COL('teammates', 'Teammates', 40), COL('depends_on', 'Depends on (owner, team, health)', 70), COL('relied_on_by', 'Relied on by (owner, team)', 60), COL('also_needs', 'Also needs (outside the catalog)', 50), COL('skills', 'Its skills', 40), COL('cross_team', 'Cross-team links', 14)], rows: orgRows(c) },
    { name: 'Daily Runs', tab: 'FF0F3D2E', columns: [COL('agent', 'Agent', 20), COL('data_state', 'Data', 13), ...((Object.values(c.details || {})[0] || { days: [] }).days.map((d, i) => COL('d' + i, d.label, 8))), COL('failed_14', 'Failed (14 days)', 14)], rows: dailyRows(c) },
    { name: 'Atlas Database', tab: 'FF0F766E', columns: [COL('agent', 'Agent', 20), COL('recorded_for', 'Recorded for', 30), COL('state', 'Database', 30), COL('runs', 'Runs', 8), COL('succeeded', 'Succeeded', 10), COL('failed', 'Failed', 8), COL('tokens', 'Tokens', 10), COL('cost_usd', 'Cost (USD)', 11), COL('memories', 'Memories', 10), COL('verified', 'Verified', 9), COL('to_check', 'To check', 9), COL('procedures', 'Trusted procedures', 12), COL('lessons', 'Lessons', 9), COL('reviews', 'Reviews passed', 14), COL('last_run', 'Last run (UTC)', 24)], rows: databaseRows(c) },
    { name: 'Autonomy', tab: 'FF7C3AED', columns: [COL('agent', 'Agent', 20), COL('level', 'Level', 7), COL('label', 'Now', 26), COL('next', 'Next level', 26), COL('check', 'Check', 44), COL('state', 'Status', 10), COL('evidence', 'Evidence', 50), COL('verdict', 'Where it stands', 60)], rows: autonomyRows(c) },
    { name: 'Figures', tab: 'FF0F3D2E', columns: [COL('agent', 'Agent', 20), COL('figure', 'Figure', 26), COL('value', 'Value', 10), COL('unit', 'Unit', 10), COL('status_label', 'Status', 18), COL('window', 'Window', 30), COL('source', 'Source', 22), COL('method', 'How it is worked out', 70), COL('note', 'Note', 50), COL('freshness', 'Read at (UTC)', 24)], rows: figureRows(c) },
    { name: 'Source Health', tab: 'FF15803D', columns: [COL('agent', 'Agent', 20), COL('source', 'Source', 20), COL('status_label', 'Status', 18), COL('window', 'Window', 30), COL('diagnostic', 'What was read', 60), COL('evidence', 'Evidence links', 70), COL('collected_at', 'Collected at (UTC)', 24), COL('completeness', 'Agent completeness', 12)], rows: healthRows(c) },
    { name: 'KPIs', tab: 'FFB45309', columns: [COL('agent', 'Agent', 20), COL('kpi', 'KPI', 36), COL('kind', 'Kind', 12), COL('target', 'Target', 44), COL('kpi_state', 'Status', 18), COL('sample', 'Sample (runs)', 12), COL('evidence', 'Evidence', 60), COL('why', 'Why', 44), COL('verdict', 'Overall', 50)], rows: kpiRows(c) },
    { name: 'Layers', tab: 'FF7C3AED', columns: [COL('agent', 'Agent', 20), COL('layer', 'Layer', 30), COL('status_label', 'Status', 18), COL('value', 'What was read', 50), COL('source', 'Source', 22), COL('method', 'How it is worked out', 70), COL('evidence', 'Detail', 50)], rows: layerRows(c) },
    { name: 'Sources', tab: 'FF1E40AF', columns: [COL('source', 'Source', 28), COL('holds', 'What it holds', 44), COL('collected_at', 'Collected at (UTC)', 24), COL('coverage', 'Coverage window', 30), COL('retention', 'Retention', 40), COL('availability', 'Availability', 24), COL('note', 'Note', 50)], rows: c.sources },
  ];
}


/**
 * The Intelligence Workbook: one reusable template for every agent (Khaneil, 2026-12-15), nine sheets in a
 * fixed order, built from the same intelligence model as the PDF and the data file. Overview figures are
 * formulas over the other sheets, so they stay right when rows are filtered or edited. Charts appear only
 * when they say something for the agent's kind of work: an execution trend for operations and engineering
 * roles with at least three days of runs, deliverables by mission for commercial and career roles with at
 * least two missions. Otherwise the sheet says why there is no chart.
 */
const BASIS_CF = [{ text: 'Verified', style: 'good' }, { text: 'Reported', style: 'warn' }, { text: 'Estimate', style: 'warn' }, { text: 'Recommendation', style: 'info' }, { text: 'Unavailable', style: 'none' }];
function intelligenceSheets(c) {
  const row = c.agents[0], d = (c.details || {})[row.agent_id] || {}, I = d.intelligence;
  if (!I) throw new Error('No intelligence model for ' + row.agent);
  const tz = c.tz || DEFAULT_TZ, stamp = fmtStamp(c.nowMs, tz), pf = I.profile;
  const intro = (title) => [row.agent + ' — ' + title, PRODUCER + ' · ' + REPORT_TYPE + ' ' + I.reportId + ' · ' + stamp + ' · filed in the ' + REPOSITORY];
  const TAB = { forest: 'FF1C3027', forest2: 'FF314636', gold: 'FFD0AD69', goldDeep: 'FF7D5F25', sage: 'FFA9B4A0' };
  const valOf = (k) => (k.value == null ? 'Unavailable' : k.unit === '%' ? { v: k.value / 100, s: 'pct' } : k.unit === 'USD' ? { v: Number(k.value), s: 'usd' } : k.value);
  const q = (name) => "'" + name + "'";

  // Mission performance: deliverables grouped by mission, then the execution trend.
  const dels = I.contributions.filter((x) => x.kind === 'deliverable');
  const byMission = new Map(); for (const x of ((d.database || {}).recentDeliverables || [])) { const m = byMission.get(x.mission) || { mission: x.mission, state: x.missionState, goal: x.goalArea ? x.goalArea + ' · ' + (x.goalPriority || '') : 'No goal', delivered: 0, verified: 0 }; m.delivered++; if (x.verified) m.verified++; byMission.set(x.mission, m); }
  const missions = [...byMission.values()].map((m, i) => ({ ...m, reported: m.delivered - m.verified, rate: { f: 'IF(D' + (5 + i) + '=0,"",E' + (5 + i) + '/D' + (5 + i) + ')', s: 'pct' } }));
  const days = (d.days || []).map((v, i) => ({ day: v.label, ok: v.ok, bad: v.bad, other: v.other, total: { f: 'SUM(B{r}:D{r})'.replace(/\{r\}/g, 'ROW_' + i), v: v.ok + v.bad + v.other }, rate: { f: 'IF(B{r}+C{r}=0,"",B{r}/(B{r}+C{r}))', s: 'pct' } }));
  const outcomeRole = pf.objective === 'benjaire' || pf.objective === 'career';
  const runDays = (d.days || []).filter((v) => v.ok + v.bad + v.other > 0).length;
  const trendChart = !outcomeRole && d.readable && runDays >= 3;
  const missionChart = outcomeRole && missions.length >= 2;
  const missionRows = missions.length ? missions : [{ mission: 'No mission work recorded', state: (d.database || {}).connected ? ((d.database || {}).workRecorded ? 'Atlas database read: nothing in the last ' + (d.database.windowDays || 30) + ' days' : 'Mission tables not in the database yet') : 'Unavailable: Atlas database not read' }];
  const missionSheet = { name: 'Mission Performance', tab: TAB.forest2, intro: [intro('Mission Performance')[0], (missionChart ? 'Chart: deliverables per mission.' : trendChart ? 'Chart: runs per day (execution, not mission outcomes).' : 'No chart: ' + (outcomeRole ? 'fewer than two missions with deliverables.' : !d.readable ? 'runs could not be read.' : 'fewer than three days with runs.')) + ' A run is execution; a verified deliverable is an outcome.'],
    columns: [COL('mission', 'Mission', 22), COL('state', 'Mission state', 26), COL('goal', 'Goal served (area · priority)', 26), COL('delivered', 'Deliverables', 13), COL('verified', 'Verified', 11), COL('reported', 'Not verified', 12), COL('rate', 'Verified share', 13)],
    rows: missionRows, cf: [{ key: 'verified', dataBar: 'FF4F7A52' }],
    blocks: [{ title: 'Execution trend, last ' + (d.days || []).length + ' days (New York)' + (d.readable ? '' : ': runs not read this cycle'), columns: [COL('day', 'Day', 22), COL('ok', 'Succeeded', 26), COL('bad', 'Failed', 26), COL('other', 'Other', 13), COL('total', 'Total', 11), COL('rate', 'Success rate', 12)], rows: d.readable ? days : [] }] };
  // Fix the row numbers in the trend formulas now that the block's first row is known (main rows + 3 gap + heading + header).
  const trendFirst = 4 + Math.max(missionRows.length, 1) + 3 + 2;
  missionSheet.blocks[0].rows = missionSheet.blocks[0].rows.map((x, i) => ({ ...x, total: { ...x.total, f: x.total.f.replace(/ROW_\d+/g, String(trendFirst + i)) }, rate: { ...x.rate, f: x.rate.f.replace(/\{r\}/g, String(trendFirst + i)) } }));
  if (trendChart) missionSheet.chart = { title: 'Runs per day: succeeded and failed', yTitle: 'Runs', block: 0, cat: 'day', stacked: true, series: [{ key: 'ok', name: 'Succeeded', color: '4F7A52' }, { key: 'bad', name: 'Failed', color: 'A4483A' }] };
  if (missionChart) missionSheet.chart = { title: 'Deliverables per mission: verified and not yet verified', yTitle: 'Deliverables', cat: 'mission', stacked: true, series: [{ key: 'verified', name: 'Verified', color: '4F7A52' }, { key: 'reported', name: 'Not verified', color: 'B0832D' }] };

  const kpiRowsI = I.kpis.map((k) => ({ indicator: k.label, value: valOf(k), unit: k.unit === '%' ? 'percent' : k.unit, basis: k.basisLabel, status: k.statusLabel, window: k.window, source: k.source, method: k.method, note: k.note || '' }));
  const delRows = (d.database && d.database.workRecorded ? d.database.recentDeliverables || [] : []).map((x) => ({ mission: x.mission, deliverable: x.key, version: x.version, format: String(x.format).toUpperCase(), basis: x.verified ? BASIS.verified : BASIS.reported, goal: x.goalArea || 'No goal', priority: x.goalPriority || '', created: x.createdAt ? fmtLocal(x.createdAt, tz) : '', next: x.verified ? 'Use it in its mission' : 'Verify it in Mission Control' }));
  const impactRows = [...I.impact.operational.map((x) => ({ area: 'Operational', ...x })), ...I.impact.business.map((x) => ({ area: 'Business', ...x }))].map((x) => ({ area: x.area, measure: x.label, value: x.value, basis: x.basisLabel, source: x.source, window: x.window, note: x.note }));
  const mem = I.knowledge.memory;
  const knowRows = [
    ...(mem ? [['Memory items', mem.items], ['Verified by Khaneil', mem.verified], ['Waiting to be checked', mem.toCheck], ['Trusted procedures', mem.procedures], ['Lessons learned', mem.lessons]].map(([measure, value]) => ({ measure, value, basis: BASIS.verified, source: 'Atlas database · memory_items' }))
      : [{ measure: 'Agent memory', value: 'Unavailable', basis: BASIS.unavailable, source: (d.database || {}).note || 'Atlas database not read' }]),
    { measure: 'Competency level', value: 'Unavailable', basis: BASIS.unavailable, source: 'Atlas Academy assessments are not recorded yet: no knowledge score is shown' },
    ...I.knowledge.statements.filter((s2) => /review/i.test(s2.text)).map((s2) => ({ measure: 'Reviews of its runs', value: s2.text, basis: s2.basisLabel, source: s2.evidence })),
    ...(I.knowledge.skills.length ? [{ measure: 'Skills', value: I.knowledge.skills.join(', '), basis: BASIS.verified, source: 'src/catalog/essentialRoles.ts' }] : []),
  ];
  const cb = I.collaboration;
  const collabRows = [{ link: 'Team', name: cb.team, owner: cb.isLead ? 'Leads the team' : 'Reports to ' + cb.manager, team: cb.members.join(', ') || 'No teammates listed', health: '' }, ...cb.links.map((l) => ({ link: l.direction, name: l.name, owner: l.owner, team: l.team + (l.crossTeam ? ' (other team)' : ''), health: l.health || '' }))];
  const riskRows = [...I.risks.map((r) => ({ type: r.kind === 'blocker' ? 'Blocker' : r.kind === 'risk' ? 'Risk' : 'Opportunity', priority: r.priority, text: r.text, evidence: r.evidence, rule: r.rule, status: 'Open' })),
    ...I.actions.map((a) => ({ type: 'Action ' + a.rank, priority: a.priority, text: a.action, evidence: a.evidence, rule: a.rule, status: a.status }))];
  const srcRows = I.evidence.sources.map((s2) => ({ source: s2.source, status_label: s2.status, window: s2.window, detail: s2.detail, links: s2.links.map((l) => l.label + ' ' + l.url).join(' | ') }));
  const alignRows = [{ topic: 'Strategic objective', statement: I.alignment.objectiveLabel, basis: BASIS.verified, evidence: 'Team in src/catalog/essentialRoles.ts' }, { topic: 'Role focus', statement: I.alignment.focus, basis: BASIS.verified, evidence: 'Role pack for ' + pf.department },
    ...I.alignment.statements.map((s2) => ({ topic: 'Goals and missions', statement: s2.text, basis: s2.basisLabel, evidence: s2.evidence })),
    ...I.alignment.goalAreas.map((g) => ({ topic: 'Goal area', statement: g.area + ': ' + plural(g.deliverables, 'deliverable'), basis: BASIS.verified, evidence: 'Atlas database · missions' })),
    { topic: 'Mission progress', statement: I.alignment.progress.text, basis: I.alignment.progress.basisLabel, evidence: I.alignment.progress.evidence }];

  // Overview: profile, then figures worked out by formulas over the other sheets.
  const F = (label, f, v, s) => ({ item: label, value: { f, v, s } });
  const ov = [
    { item: 'Agent', value: pf.name }, { item: 'Position', value: pf.position }, { item: 'Department', value: pf.department }, { item: 'Reporting manager', value: pf.manager }, { item: 'Authorization', value: pf.authorization },
    { item: 'Strategic objective', value: pf.objectiveLabel }, { item: 'Verdict', value: I.summary.verdict }, { item: 'Report', value: I.reportId + ' · ' + stamp }, { item: 'Producer', value: PRODUCER + ' (filed in the ' + REPOSITORY + ')' },
    F('Indicators with verified evidence', 'COUNTIF(' + q('KPIs') + '!D5:D200,"Verified")', I.kpis.filter((k) => k.basis === 'verified').length),
    F('Indicators unavailable', 'COUNTIF(' + q('KPIs') + '!D5:D200,"Unavailable")', I.kpis.filter((k) => k.basis === 'unavailable').length),
    F('Deliverables listed', 'COUNTA(' + q('Deliverables') + '!A5:A200)', delRows.length),
    F('Verified deliverables', 'COUNTIF(' + q('Deliverables') + '!E5:E200,"Verified")', delRows.filter((x) => x.basis === BASIS.verified).length),
    F('Verified share of deliverables', 'IF(B16=0,"",B17/B16)', delRows.length ? delRows.filter((x) => x.basis === BASIS.verified).length / delRows.length : '', 'pct'),
    F('Open blockers', 'COUNTIF(' + q('Risks and Actions') + '!A5:A200,"Blocker")', I.risks.filter((r) => r.kind === 'blocker').length),
    F('Open risks', 'COUNTIF(' + q('Risks and Actions') + '!A5:A200,"Risk")', I.risks.filter((r) => r.kind === 'risk').length),
    F('High-priority actions', 'COUNTIFS(' + q('Risks and Actions') + '!A5:A200,"Action*",' + q('Risks and Actions') + '!B5:B200,"High")', I.actions.filter((a) => a.priority === 'High').length),
    F('Sources fully read', 'COUNTIF(' + q('Evidence and Sources') + '!B5:B50,"Available")', I.evidence.sources.filter((s2) => s2.status === 'Available').length),
    // Same method as the report (COMPLETENESS_METHOD): sources it uses, not the catalog; partly available counts half.
    F('Data completeness', (() => { const E = q('Evidence and Sources'), A = E + '!A5:A50', B = E + '!B5:B50'; return 'IF(COUNTA(' + A + ')-COUNTIF(' + A + ',"Atlas catalog")=0,"",(COUNTIFS(' + A + ',"<>Atlas catalog",' + B + ',"Available")+0.5*COUNTIFS(' + A + ',"<>Atlas catalog",' + B + ',"Partly*"))/(COUNTA(' + A + ')-COUNTIF(' + A + ',"Atlas catalog")))'; })(),
      I.evidence.completeness && I.evidence.completeness.pct != null ? I.evidence.completeness.pct / 100 : '', 'pct'),
    // Last, so the formula rows above keep their numbers.
    { item: 'Runs in window', value: agentNoData(row) ? c.note || 'No data in window' : row.runs_total + ' runs, ' + row.failed + ' failed, success ' + row.success_rate },
  ];
  return [
    { name: 'Overview', tab: TAB.forest, intro: intro('Intelligence Workbook'), columns: [COL('item', 'Item', 40), COL('value', 'Value', 80)], rows: ov,
      blocks: [{ title: 'Executive intelligence summary', columns: [COL('basis', 'Basis', 40), COL('text', 'Statement', 80), COL('evidence', 'Evidence', 50)], rows: I.summary.points.map((p2) => ({ basis: p2.basisLabel, text: p2.text, evidence: p2.evidence })) }] },
    { name: 'Strategic Alignment', tab: TAB.forest2, intro: intro('Strategic Alignment'), columns: [COL('topic', 'Topic', 24), COL('statement', 'Statement', 80), COL('basis', 'Basis', 22), COL('evidence', 'Evidence', 44)], rows: alignRows, cf: [{ key: 'basis', text: BASIS_CF }] },
    missionSheet,
    { name: 'KPIs', tab: TAB.gold, intro: intro('Role-specific KPIs'), columns: [COL('indicator', 'Indicator', 28), COL('value', 'Value', 14), COL('unit', 'Unit', 12), COL('basis', 'Basis', 20), COL('status', 'Status', 18), COL('window', 'Window', 34), COL('source', 'Source', 22), COL('method', 'How it is worked out', 60), COL('note', 'Note', 44)], rows: kpiRowsI, cf: [{ key: 'basis', text: BASIS_CF }],
      blocks: [{ title: 'Catalog KPIs, judged only on evidence', columns: [COL('name', 'KPI', 28), COL('target', 'Target', 14), COL('kpi_state', 'Status', 12), COL('basis', 'Basis', 20), COL('evidence', 'Evidence', 18), COL('why', 'Why', 34)], rows: I.catalogKpis.length ? I.catalogKpis.map((k) => ({ name: k.name, target: k.target, kpi_state: k.state, basis: k.basisLabel, evidence: k.evidence, why: k.why })) : [{ name: 'None in its catalog entry' }] }] },
    { name: 'Deliverables', tab: TAB.goldDeep, intro: [intro('Deliverables')[0], 'Identifiers only (mission code, deliverable key, goal area): titles and goal wording stay in Atlas. ' + (delRows.length ? '' : (d.database && d.database.connected ? (d.database.workRecorded ? 'None recorded in the last ' + d.database.windowDays + ' days.' : 'Mission tables not in the database yet.') : 'Unavailable: the Atlas database was not read.'))],
      columns: [COL('mission', 'Mission', 14), COL('deliverable', 'Deliverable', 28), COL('version', 'Version', 9), COL('format', 'Format', 9), COL('basis', 'Basis', 22), COL('goal', 'Goal area', 14), COL('priority', 'Goal priority', 13), COL('created', 'Created', 20), COL('next', 'Next', 30)], rows: delRows, cf: [{ key: 'basis', text: BASIS_CF }] },
    { name: 'Business Impact', tab: TAB.gold, intro: [intro('Business Impact')[0], I.impact.note], columns: [COL('area', 'Area', 13), COL('measure', 'Measure', 28), COL('value', 'Value', 16), COL('basis', 'Basis', 20), COL('source', 'Source', 28), COL('window', 'Window', 30), COL('note', 'Note', 60)], rows: impactRows, cf: [{ key: 'basis', text: BASIS_CF }] },
    { name: 'Agent Intelligence', tab: TAB.sage, intro: intro('Agent Intelligence: knowledge, competencies and collaboration'), columns: [COL('measure', 'Measure', 26), COL('value', 'Value', 50), COL('basis', 'Basis', 22), COL('source', 'Source', 44)], rows: knowRows, cf: [{ key: 'basis', text: BASIS_CF }],
      blocks: [{ title: 'Collaboration and organizational links', columns: [COL('link', 'Link', 26), COL('name', 'Name', 50), COL('owner', 'Owner', 22), COL('team', 'Team', 44), COL('health', 'Health this cycle', 40)], rows: collabRows }] },
    { name: 'Risks and Actions', tab: 'FFA4483A', intro: [intro('Risks and Actions')[0], 'Blockers stop work now; risks need watching; opportunities improve the work. Actions are recommendations: nothing was changed.'], columns: [COL('type', 'Type', 13), COL('priority', 'Priority', 10), COL('text', 'Description', 70), COL('evidence', 'Evidence', 50), COL('rule', 'Rule', 22), COL('status', 'Status', 22)], rows: riskRows,
      cf: [{ key: 'type', text: [{ text: 'Blocker', style: 'bad' }, { text: 'Risk', style: 'warn' }, { text: 'Opportunity', style: 'good' }, { text: 'Action', style: 'info' }] }, { key: 'priority', text: [{ text: 'High', style: 'bad' }, { text: 'Medium', style: 'warn' }] }] },
    { name: 'Evidence and Sources', tab: TAB.forest, intro: intro('Evidence and Sources'), columns: [COL('source', 'Source', 22), COL('status_label', 'Status', 18), COL('window', 'Window', 32), COL('detail', 'What was read', 60), COL('links', 'Evidence links', 70)], rows: srcRows,
      blocks: [{ title: 'Provenance rules', columns: [COL('rule', 'Rule', 22)], rows: I.evidence.rules.map((r) => ({ rule: r })) }, { title: 'Operational appendix: workflows', columns: [COL('name', 'Workflow', 22), COL('state', 'Source · state', 18), COL('runs', 'Runs', 32), COL('failed', 'Failed', 60), COL('rate', 'Success rate', 70), COL('last', 'Latest run', 30)],
        rows: I.appendix.workflows.length ? I.appendix.workflows.map((w) => ({ name: w.name, state: w.source + ' · ' + w.state, runs: w.runs == null ? 'Not read' : w.runs, failed: w.failed == null ? 'Not read' : w.failed, rate: w.rate || '', last: w.last || '' })) : [{ name: 'No workflow linked' }] }] },
  ];
}

// ---------------------------------------------------------------- one whole cycle

/**
 * Everything one cycle produces, from the reads: per-agent rows, recommendations, report times, sources,
 * counts. opts: { mode, scheduleState, memory, failures, sheetUrl, slotSource, pick (true: pick report times) }.
 */
function buildCycle(agents, ctx, opts) {
  opts = opts || {};
  const tz = ctx.tz || DEFAULT_TZ, nowIso = new Date(ctx.nowMs).toISOString();
  ctx = { ...ctx, org: orgOf(agents, ctx) };
  const first = agents.map((a) => ({ a, r: agentReport(a, ctx) }));
  const picked = opts.pick ? pickSlots(first.map(({ a, r }) => ({ id: a.id, busy: r.busy }))) : {};
  const reports = first.map(({ a, r }) => {
    const slot = a.slot || (picked[a.id] && picked[a.id].slot) || '';
    if (slot !== r.row.reports_at_et) r.row.reports_at_et = slot || 'Not set';
    return { ...r, why: (picked[a.id] && picked[a.id].reason) || (a.slot ? 'Set in catalog/workspace/self-reports.yaml' : 'No report time set') };
  });
  const rows = reports.map((r) => r.row);
  const recs = recRows(reports, nowIso);
  const sources = sourcesOf(ctx, agents, { slotSource: opts.slotSource });
  const counts = countsOf(rows, recs);
  const schedule = reports.map((r) => ({ agent_id: r.row.agent_id, agent: r.row.agent, reports_at_et: r.row.reports_at_et === 'Not set' ? '' : r.row.reports_at_et, why: r.why }))
    .sort((x, y) => (x.reports_at_et || '99').localeCompare(y.reports_at_et || '99') || x.agent.localeCompare(y.agent));
  const conflicts = slotConflicts(Object.fromEntries(schedule.map((s) => [s.agent_id, s.reports_at_et])));
  return { nowMs: ctx.nowMs, tz, stamp: fmtStamp(ctx.nowMs, tz), mode: opts.mode || 'Run by hand', scheduleState: opts.scheduleState || 'Schedule state not given',
    memory: opts.memory || (ctx.atlas.connected ? 'Connected' : ctx.atlas.note), failures: opts.failures || [], sheetUrl: opts.sheetUrl || '', agents: rows, recs, sources, counts, schedule, conflicts,
    details: Object.fromEntries(reports.map((r) => [r.row.agent_id, r.detail])), portraits: Object.fromEntries(agents.filter((a) => a.portrait).map((a) => [a.id, a.portrait])),
    teams: ctx.org.teams.map((t) => ({ id: t.id, name: t.name, purpose: t.purpose, lead: ctx.org.nameOf(t.agents[0]), agents: t.agents })), teamsSource: opts.teamsSource || (ctx.org.teamsRead ? 'src/catalog/essentialRoles.ts' : 'Not read') };
}
/** Predictable Output Library files for one cycle. */
const FILES = {
  pdf: { outputKey: 'atlas-health-monitor:agent-self-reports-pdf', fileName: 'atlas-agent-self-reports.pdf', mime: 'application/pdf', title: 'Agent self-reports (PDF)' },
  workbook: { outputKey: 'atlas-health-monitor:agent-self-reports-workbook', fileName: 'atlas-agent-self-reports.xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', title: 'Agent self-reports (Excel workbook)' },
  csv: { outputKey: 'atlas-health-monitor:agent-self-reports-sheet', fileName: 'atlas-agent-self-reports.csv', mime: 'text/csv', title: 'Agent self-reports (table)' },
};

// ---------------------------------------------------------------- one file per agent (Knowledge & Research Center)

/** The Output Library's building on the map (src/library/model.ts LIBRARY_BUILDING). */
const LIBRARY_BUILDING = 'service:financial:financial-planning';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** True when the agent has no runs to count in the window; its files then open with "No data in window". */
const agentNoData = (row) => !(Number(row.runs_total) > 0);
/** The cycle cut down to one agent, so buildPdf and workbookSheets draw just that agent. */
function agentCycle(c, row) {
  const recs = c.recs.filter((r) => r.agent_id === row.agent_id);
  const d = (c.details || {})[row.agent_id];
  return { ...c, agents: [row], recs, schedule: c.schedule.filter((s) => s.agent_id === row.agent_id), conflicts: [], counts: countsOf([row], recs), single: true,
    details: d ? { [row.agent_id]: d } : {}, portraits: (c.portraits || {})[row.agent_id] ? { [row.agent_id]: c.portraits[row.agent_id] } : {},
    title: row.agent + ' — ' + REPORT_TYPE, subtitle: ((d && d.title) || row.role) + (d && d.org ? ' · ' + d.org.team : '') + ' · filed in the ' + REPOSITORY,
    note: agentNoData(row) ? 'No data in window: ' + (row.data_state === 'No data' ? 'no workflow is linked to this agent' : row.data_state === 'Not connected' ? 'its run source could not be read' : 'no runs in ' + row.window) + '.' : '' };
}
/** Version of the report data file; src/selfReports/workReport.ts reads this version (and the older work-report ones). */
const REPORT_SCHEMA = INTEL_SCHEMA;
/**
 * The same agent report as data, for the Work report tab in Atlas (Khaneil, 2026-12-04). It carries the row,
 * suggestions and detail the PDF draws, so the tab and the files always agree. No picture: the app has its own.
 */
function agentData(sub) {
  const row = sub.agents[0], d = (sub.details || {})[row.agent_id] || null;
  // The ten intelligence sections sit at the top level (the Library's agent-intelligence template checks them);
  // row, recs and detail stay as they were, so anything reading version 2 keeps working.
  const intel = (d && d.intelligence) || {};
  return { schema: REPORT_SCHEMA, producer: PRODUCER, repository: REPOSITORY, type: REPORT_TYPE, agentId: row.agent_id, agent: row.agent, generatedAt: new Date(sub.nowMs).toISOString(), stamp: sub.stamp, tz: sub.tz,
    profile: intel.profile || null, summary: intel.summary || null, alignment: intel.alignment || null, kpis: intel.kpis || [], catalogKpis: intel.catalogKpis || [], accomplishments: intel.contributions || [],
    impact: intel.impact || null, knowledge: intel.knowledge || null, collaboration: intel.collaboration || null, risks: intel.risks || [], actions: intel.actions || [], evidence: intel.evidence || null, appendix: intel.appendix || null,
    mode: sub.mode, scheduleState: sub.scheduleState, memory: sub.memory, note: sub.note || '', row,
    recs: sub.recs.map((r) => ({ rule: r.rule, priority: r.priority, text: r.suggested_change, evidence: r.evidence, condition: r.condition, status: r.review_status })),
    detail: d ? { ...d, intelligence: undefined } : d, sources: (sub.sources || []).map((x) => ({ source: x.source, availability: x.availability, coverage: x.coverage, note: x.note })) };
}
/**
 * Three Output Library files per agent: a PDF to read and an Excel workbook to sort and filter (Khaneil,
 * 2026-11-24), and the same report as data for the Work report tab in Atlas (2026-12-04), from the same row, so they always agree. Each is built on its own so one failing never stops the rest.
 */
function agentFiles(c) {
  return c.agents.flatMap((row) => {
    const sub = agentCycle(c, row), noData = agentNoData(row), d = (sub.details || {})[row.agent_id] || {}, intel = d.intelligence || null;
    const names = intelligenceNames(row.agent);
    const summary = (noData ? sub.note + ' ' : row.runs_total + ' runs, ' + row.failed + ' failed, success ' + row.success_rate + ', last run ' + row.last_run + '. ') + plural(row.recommendations, 'suggestion') + ', none applied.' + (intel ? ' ' + intel.summary.verdict + '.' : '');
    // Library metadata (docs/artifact-publishing-contract.md): the producer, a fixed category and template, and words to find it by.
    const library = { category: 'reports', department: PRODUCER, template: 'agent-intelligence', confidentiality: 'internal',
      tags: ['agent-intelligence', 'intelligence-report', row.agent_id, intel ? intel.profile.department : '', 'work-report'].filter(Boolean).map((t) => String(t).slice(0, 40)),
      description: REPORT_TYPE + ' for ' + row.agent + ((d.title || row.role) ? ', ' + (d.title || row.role) : '') + '. Produced by the ' + PRODUCER + ', filed in the ' + REPOSITORY + '.',
      executiveSummary: intel ? intel.summary.points.map((x) => '[' + x.basisLabel + '] ' + x.text).join(' ').slice(0, 4000) : '' };
    return [['pdf', 'application/pdf', names.pdf, () => buildIntelligencePdf(sub).bytes], ['spreadsheet', XLSX_MIME, names.xlsx, () => buildXlsx(intelligenceSheets(sub))],
      ['data', 'application/json', names.json, () => Buffer.from(JSON.stringify(agentData(sub)), 'utf8')]].map(([format, mime, nm, make]) => {
      const ext = format === 'pdf' ? 'pdf' : format === 'data' ? 'json' : 'xlsx';
      // The output key never changes, so each run adds a version to the same Library item (no duplicates).
      const meta = { agentId: row.agent_id, agent: row.agent, format, noData, outputKey: row.agent_id + ':work-report-' + ext, fileName: nm.fileName, mime, title: nm.title, summary, ...library };
      try { return { ...meta, ok: true, base64: make().toString('base64') }; }
      catch (e) { return { ...meta, ok: false, error: nm.title + ' not built: ' + String((e && e.message) || e).slice(0, 200) }; }
    });
  });
}

// ---------------------------------------------------------------- runs for the Atlas database

/** Most runs one POST runs/mirror call takes (server/data/runRecorder.ts MAX_RUNS_PER_CALL). */
const MIRROR_BATCH = 150;
const MIRROR_STATUSES = ['running', 'succeeded', 'failed', 'cancelled'];
/**
 * Every run this cycle read, as the Atlas database records it (Khaneil, 2026-12-04: every agent's runs in the
 * database). Each run goes under the catalog entry that links its workflow (an owned automation's runs under
 * that automation, not its lead), keyed by source and run id, so posting it again only updates it. Status,
 * times and workflow id only: no inputs, outputs or payloads. Runs with no id or an unknown status are left out.
 * Returns batches of at most MIRROR_BATCH runs, newest first.
 */
function mirrorRunsOf(agents, ctx) {
  const out = new Map();
  const add = (catalogId, r) => { if (MIRROR_STATUSES.includes(r.status)) out.set(r.source + ':' + r.externalId + ':' + catalogId, { catalogId, ...r }); };
  for (const a of agents || []) {
    const entries = [{ id: a.id, n8n: ownN8n(a), gh: (a.gh || []).filter((g) => (g.entry || a.id) === a.id) },
      ...(a.owned || []).map((o) => ({ id: o.id, n8n: o.n8n || [], gh: (a.gh || []).filter((g) => g.entry === o.id) }))];
    for (const en of entries) {
      for (const w of en.n8n) for (const e of ctx.execs.get(w) || []) {
        if (e.id == null || !e.startedAt) continue;
        const st = e.status === 'canceled' ? 'cancelled' : n8nRun(e, w).status;
        add(en.id, { source: 'n8n', externalId: String(e.id), workflowId: w, status: st, startedAt: e.startedAt, finishedAt: st === 'running' ? null : e.stoppedAt || null });
      }
      for (const g of en.gh) {
        const k = g.repo + '/' + g.file;
        for (const r of ctx.ghRuns.get(k) || []) {
          const started = r.run_started_at || r.created_at;
          if (r.id == null || !started) continue;
          const st = githubRun(r, g.file).status;
          add(en.id, { source: 'github', externalId: String(r.id), workflowId: k.slice(0, 120), status: st, startedAt: started, finishedAt: st === 'running' ? null : r.updated_at || null });
        }
      }
    }
  }
  const runs = [...out.values()].sort((x, y) => Date.parse(y.startedAt) - Date.parse(x.startedAt));
  const batches = [];
  for (let i = 0; i < runs.length; i += MIRROR_BATCH) batches.push(runs.slice(i, i + MIRROR_BATCH));
  return batches;
}

// @export-start (left out when pasted into n8n)
module.exports = { scorecardOf, INTEL_SCHEMA, PRODUCER, REPOSITORY, REPORT_TYPE, BASIS, SECTIONS, OBJECTIVES, ROLE_PACKS, intelligenceOf, intelligenceNames, buildIntelligencePdf, intelligenceSheets, winAnsi, DATABASE_HOST, DATABASE_URL, databaseRows, autonomyRows, figureRows, healthRows, kpiRows, layerRows, layersOf, LAYERS, MEASURES, databaseOf, autonomyOf, AUTONOMY_LEVELS, AUTONOMY_MIN_RUNS, AUTONOMY_MIN_RATE, CHART_DAYS, orgOf, orgDetail, entryRuns, workflowsOf, seriesOf, jpegInfo, workflowRows, orgRows, dailyRows, DEFAULT_TZ, NO_DATA, NOT_DOCUMENTED, REVIEW_STATUS, RULES, zonedParts, fmtLocal, fmtDay, fmtStamp, fmtDur, median, hhmm, busyOf, scoreSlot, pickSlots, slotConflicts, cronTimes, n8nSchedules, n8nRun, githubRun, agentReport, sourcesOf, countsOf, recRows, buildPdf, crc32, zipStored, buildXlsx, toneOf, workbookSheets, buildCycle, FILES, LIBRARY_BUILDING, agentNoData, agentCycle, agentFiles, agentData, REPORT_SCHEMA, STATUS, KPI_MIN_SAMPLE, COMPLETENESS_METHOD, SCORE_METHOD, databaseStatus, sourceHealthOf, completenessOf, metricsOf, kpisOf, rateTarget, briefingOf, reportIdOf, mirrorRunsOf, MIRROR_BATCH };
// @export-end
