// Docs drift check (Documentation Lead, Eleanor Park). Plain rules, no model: finds file paths that the
// docs name in backticks and that no longer exist on main. Read-only; the n8n Code nodes carry a copy of
// this file (ops/n8n/atlas-docs-drift-check.sdk.js), and engine.test.mjs checks the copy is current.
// @engine-start
const ROOTS = ['src', 'server', 'functions', 'ops', 'catalog', 'db', 'docs', 'scripts', 'src-tauri', 'visual', 'assets', 'public', '.github', '.claude'];
const DOCS_ROOT_FILES = ['CLAUDE.md', 'README.md'];
/** Build output that is never committed (visual/out holds screenshots). */
const GENERATED = ['visual/out'];
/** The docs a run reads: every top-level docs/*.md plus the repo's own guides, sorted. */
function docsToRead(paths) {
  return paths.filter((p) => /^docs\/[^/]+\.md$/.test(p) || DOCS_ROOT_FILES.includes(p)).sort();
}
/** Backticked paths under a known root, without a :line suffix; skips globs, placeholders and URLs. */
function pathsIn(text) {
  const out = new Map();
  const lines = String(text).split('\n');
  lines.forEach((line, i) => {
    for (const m of line.matchAll(/`([^`\s]+)`/g)) {
      let p = m[1].replace(/:\d+(?:-\d+)?$/, '').replace(/[),.;]+$/, '').replace(/^\.\//, '');
      if (!ROOTS.some((r) => p === r || p.startsWith(r + '/'))) continue;
      if (/[*{}<>$|]|\.\.\.|\bYYYY\b|<|\[/.test(p)) continue;
      if (!out.has(p)) out.set(p, i + 1);
    }
  });
  return [...out].map(([path, line]) => ({ path, line }));
}
/** Every doc's stale paths: named in the doc, absent from the tree (files and folders both count). */
function findDrift(treePaths, docs) {
  const have = new Set();
  for (const p of treePaths) { have.add(p); const parts = p.split('/'); for (let i = 1; i < parts.length; i++) have.add(parts.slice(0, i).join('/')); }
  const findings = [];
  let checked = 0;
  for (const d of docs) {
    for (const ref of pathsIn(d.text)) {
      const p = ref.path.replace(/\/$/, '');
      // Docs also write module names without an extension, and src/ paths without src/.
      const forms = [p, ...['.ts', '.tsx', '.js', '.mjs', '.cjs'].map((x) => p + x)].flatMap((f) => [f, 'src/' + f]);
      if (GENERATED.some((g) => p === g || p.startsWith(g + '/'))) continue;
      checked++;
      // A numbered prefix such as db/migrations/0001 names the files that start with it.
      if (!forms.some((f) => have.has(f)) && !treePaths.some((t) => t.startsWith(p))) findings.push({ doc: d.path, line: ref.line, path: ref.path });
    }
  }
  findings.sort((a, b) => a.doc.localeCompare(b.doc) || a.line - b.line);
  return { docs: docs.length, checked, findings };
}
function reportOf(result, meta) {
  const by = new Map();
  for (const f of result.findings) by.set(f.doc, [...(by.get(f.doc) || []), f]);
  const head = '# Docs drift check\n\n' + meta.when + ' · run ' + meta.execution + '\n\n' +
    result.docs + ' docs read, ' + result.checked + ' file paths checked against main, ' +
    (result.findings.length ? result.findings.length + ' no longer exist.' : 'all of them exist.') + '\n\n' +
    'Read-only: nothing was changed. Each line is a doc that names a file or folder that is gone; fix the doc or the path.\n';
  const body = [...by].map(([doc, fs]) => '\n## ' + doc + '\n\n' + fs.map((f) => '- line ' + f.line + ': `' + f.path + '`').join('\n')).join('\n');
  return head + body + '\n';
}
// @engine-end
module.exports = { ROOTS, docsToRead, pathsIn, findDrift, reportOf };
