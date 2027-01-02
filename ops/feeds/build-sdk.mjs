// Prints the n8n Workflow SDK code for a feed workflow in this folder, with helpers expanded (the SDK
// parser accepts only plain node()/trigger()/ifElse() calls). Usage: node ops/feeds/build-sdk.mjs grace-job-feed
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const name = process.argv[2];
const caps = JSON.parse(readFileSync(new URL("./budget-caps.json", import.meta.url), "utf8"));
const src = readFileSync(new URL(`./${name}.workflow.js`, import.meta.url), "utf8")
  .replace("__CAPS__", JSON.stringify({ caps: caps.caps, owners: caps.owners, names: caps.names }))
  .replace("__TOTAL__", String(caps.total))
  .replace("__PRODUCT_TEST__", () => JSON.stringify(readFileSync(new URL("./product-test.bundle.js", import.meta.url), "utf8")));
const dir = mkdtempSync(join(tmpdir(), "feed-"));
writeFileSync(join(dir, "sdk.mjs"), `
const EXPR = Symbol("expr");
const mk = (kind, o) => ({ kind, o });
export const workflow = () => ({ add() { return this; }, to() { return this; } });
export const node = (o) => mk("node", o); export const trigger = (o) => mk("trigger", o); export const ifElse = (o) => mk("ifElse", o);
export const expr = (s) => ({ [EXPR]: s });
export { EXPR };`);
const vars = [...src.matchAll(/^const (\w+) = (?:getJson|libGet|table|cond|atlasPost|ghGet|ask|code|node|trigger|ifElse)\(/gm)].map((m) => m[1]);
const chain = src.slice(src.indexOf("export default workflow("));
const mod = src.replace("'@n8n/workflow-sdk'", `'${join(dir, "sdk.mjs")}'`).replace(chain, `export { ${vars.join(", ")} };\n`);
writeFileSync(join(dir, "wf.mjs"), mod);
const m = await import(join(dir, "wf.mjs"));
const { EXPR } = await import(join(dir, "sdk.mjs"));
const lit = (v) => {
  if (v && typeof v === "object" && EXPR in v) return `expr(${JSON.stringify(v[EXPR])})`;
  if (Array.isArray(v)) return `[${v.map(lit).join(", ")}]`;
  if (v && typeof v === "object") return `{ ${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${lit(x)}`).join(", ")} }`;
  return JSON.stringify(v);
};
const out = ["import { workflow, node, trigger, ifElse, expr } from '@n8n/workflow-sdk';", ""];
for (const v of vars) out.push(`const ${v} = ${m[v].kind}(${lit(m[v].o)});`);
out.push("", chain.trim());
process.stdout.write(out.join("\n") + "\n");
