// Prints the jsCode of the Atlas · System Health Check workflow's Code nodes as JSON ({ nodeName: code }).
// Analyze gets the rules part of ops/health-check/engine.cjs, Build Files all of it, each followed by its
// adapter in ops/health-check/n8n/ (*.n8n: Code-node bodies with a top-level return). REPOS and
// CATALOG_N8N come from catalog/*.yaml, so the tests can check they are current.
//   node ops/health-check/build-n8n.mjs > code.json
import { readFileSync, readdirSync } from 'node:fs';
import { load as yamlLoad } from 'js-yaml';
const here = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
export const N8N_BASE = 'https://khancam15.app.n8n.cloud';
const engine = () => here('./engine.cjs').replace(/\/\/ @export-start[\s\S]*?\/\/ @export-end\n?/, '');
const parts = () => engine().split(/^\/\/ @rules-(?:start|end).*$/m);
const rulesPart = () => parts()[0] + parts()[1];
const filesPart = () => parts()[0] + parts()[2];
/** Without full-line comments and indentation (the engine has no multi-line strings), to keep each node small. */
const compact = (src) => src.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('//') && !l.startsWith('/**') && !l.startsWith('* ') && l !== '*/').join('\n');

/** Every catalog repository, and every n8n workflow a catalog agent links to. */
export function catalogFacts() {
  const dir = new URL('../../catalog/', import.meta.url);
  const repos = new Set(), n8n = new Set();
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.yaml')).sort()) {
    const doc = yamlLoad(readFileSync(new URL(f, dir), 'utf8'));
    if (doc?.project?.repository) repos.add(doc.project.repository);
    for (const a of doc?.agents ?? []) for (const l of a.links ?? []) {
      const m = /^https:\/\/[^/]+\/workflow\/([A-Za-z0-9]+)(?:[/?#]|$)/.exec(l.url);
      if (m && /n8n/i.test(new URL(l.url).hostname + l.label)) n8n.add(m[1]);
    }
  }
  return { repos: [...repos].sort(), n8n: [...n8n].sort() };
}
/** The engine's WATCHED_FEEDS, read without running it (it is a CommonJS file). */
export function watchedFeeds() {
  const m = /const WATCHED_FEEDS = (\[[\s\S]*?\n\]);/.exec(engine());
  return Function('"use strict"; return ' + m[1])();
}
const HEADER = '// Generated from ops/health-check/ in the Atlas repo (node ops/health-check/build-n8n.mjs). Edit there, not here: the tests run that code.\n';
export function n8nCode() {
  const { repos, n8n } = catalogFacts();
  const consts = 'const N8N_BASE = ' + JSON.stringify(N8N_BASE) + ';\nconst REPOS = ' + JSON.stringify(repos) + ';\nconst CATALOG_N8N = ' + JSON.stringify(n8n) + ';\n';
  return {
    'Plan GitHub reads': HEADER + 'const REPOS = ' + JSON.stringify(repos) + ';\n' + here('./n8n/plan-github.n8n'),
    'Plan feed reads': HEADER + 'const N8N_BASE = ' + JSON.stringify(N8N_BASE) + ';\nconst WATCHED_FEEDS = ' + JSON.stringify(watchedFeeds()) + ';\n' + here('./n8n/plan-feeds.n8n'),
    Analyze: HEADER + consts + compact(rulesPart()) + '\n' + here('./n8n/analyze.n8n'),
    'Build Files': HEADER + 'const N8N_BASE = ' + JSON.stringify(N8N_BASE) + ';\n' + compact(filesPart()) + '\n' + here('./n8n/build-files.n8n'),
    'Run Summary': here('./n8n/run-summary.n8n'),
  };
}
if (import.meta.url === `file://${process.argv[1]}`) process.stdout.write(JSON.stringify(n8nCode()));
