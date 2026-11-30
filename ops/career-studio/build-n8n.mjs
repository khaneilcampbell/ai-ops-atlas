// Prints the jsCode of the "Career · Opportunity Research & Resume Studio" workflow's Code nodes as JSON
// ({ nodeName: code }). Normalize Profile gets the engine without its @files parts, Build Files without its
// @profile parts (ops/career-studio/engine.cjs), each followed by its adapter in ops/career-studio/n8n/ (*.n8n: Code-node bodies with a top-level return).
//   node ops/career-studio/build-n8n.mjs > code.json
import { readFileSync } from 'node:fs';
const here = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
export const N8N_BASE = 'https://khancam15.app.n8n.cloud';
const engine = () => here('./engine.cjs').replace(/\/\/ @export-start[\s\S]*?\/\/ @export-end\n?/, '');
/** Without full-line comments and indentation (the engine has no multi-line strings), to keep each node small. */
const compact = (src) => src.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('//') && !l.startsWith('/**') && !l.startsWith('* ') && l !== '*/').join('\n');
const HEADER = '// Generated from ops/career-studio/ in the Atlas repo (node ops/career-studio/build-n8n.mjs). Edit there, not here: the tests run that code.\n';
export function n8nCode() {
  const without = (part) => engine().replace(new RegExp('// @' + part + '-start[\\s\\S]*?// @' + part + '-end\\n?', 'g'), '');
  const withEngine = (src, adapter) => HEADER + 'const N8N_BASE = ' + JSON.stringify(N8N_BASE) + ';\n' + compact(src) + '\n' + here(adapter);
  return {
    'Read Inputs': HEADER + here('./n8n/read-inputs.n8n'),
    'Normalize Profile': withEngine(without('files'), './n8n/normalize.n8n'),
    'Build Files': withEngine(without('profile'), './n8n/build-files.n8n'),
    'Run Summary': here('./n8n/run-summary.n8n'),
  };
}
if (import.meta.url === `file://${process.argv[1]}`) process.stdout.write(JSON.stringify(n8nCode()));
