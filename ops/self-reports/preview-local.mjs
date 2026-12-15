// Builds every agent's work report from this checkout, for looking before a merge (no n8n needed):
//   node ops/self-reports/preview-local.mjs <out folder> [n8n snapshot file] [Atlas records file] [agent ids, comma-separated]
// It runs the real Load Agents code on the local catalog, reads GitHub runs with the gh CLI where it can
// (anything it can't read says "not reachable from this preview"), and takes n8n runs only from a snapshot
// file, one workflow per line: `<workflow id>[*] <DDHHMM>:<seconds>:<s|e>:<t|m|w|x> ...` (* = published;
// DD 20-31 is November, 1-19 December 2026; s success, e error; trigger, manual, webhook, error handler),
// and `#name <workflow id>=<name>` lines for workflow names.
// Without a snapshot, n8n reads as not connected. An Atlas records file is a saved answer of GET reports/agents
// ({ windowDays, workRecorded, agents }); without one the Atlas database reads as not connected. Agent ids limit the files written. Then: LIBRARY_PREVIEW_WORK_REPORTS=<out folder> npm run preview:library
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const E = createRequire(import.meta.url)("./engine.cjs");
const [out, snapshot, recordsFile, only] = process.argv.slice(2);
if (!out) throw new Error("Usage: node ops/self-reports/preview-local.mjs <out folder> [n8n snapshot file]");
const local = (p) => readFileSync(root + p, "utf8");
const catalogFiles = readdirSync(root + "catalog/").filter((f) => /\.ya?ml$/.test(f)).map((f) => "catalog/" + f);
const httpRequest = async ({ url, encoding }) => {
  if (encoding === "arraybuffer") return readFileSync(root + url.split("/main/")[1]);
  if (url.startsWith("https://api.github.com/")) return catalogFiles.map((path) => ({ type: "file", path }));
  if (url.includes("/atlas-inventory/")) return "{}";
  return local(url.split(/\/(main|atlas-inventory)\//)[2]);
};
const zoned = { hour: 12, minute: 0, toFormat: () => "12:00", toUTC: () => ({ toISO: () => new Date().toISOString() }) };
const AF = Object.getPrototypeOf(async () => {}).constructor;
const [L] = (await new AF("$", "$execution", "DateTime", local("ops/self-reports/n8n/load-agents.n8n")).call({ helpers: { httpRequest } }, () => ({ isExecuted: true }), { mode: "manual" }, { now: () => ({ setZone: () => zoned }) })).map((x) => x.json);

const gh = (args) => JSON.parse(execFileSync("gh", ["api", ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] }));
const ghRuns = new Map(), ghCron = new Map(), ghTotal = new Map(), ghErr = new Map();
const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
for (const g of new Map(L.agents.flatMap((a) => a.gh).map((g) => [g.repo + "/" + g.file, g])).values()) {
  const k = g.repo + "/" + g.file;
  try {
    const b = gh([`repos/${g.repo}/actions/workflows/${g.file}/runs?per_page=100&created=%3E%3D${since}`]);
    ghRuns.set(k, b.workflow_runs);
    ghTotal.set(k, b.total_count);
    const f = gh([`repos/${g.repo}/contents/.github/workflows/${g.file}`]);
    ghCron.set(k, [...Buffer.from(f.content, "base64").toString().matchAll(/cron:\s*['"]([^'"]+)['"]/g)].map((m) => m[1]));
  } catch (e) {
    if (process.env.PREVIEW_DEBUG) console.error(k, String(e.message).slice(0, 200));
    ghErr.set(k, "not reachable from this preview");
  }
}

const wf = new Map(), execs = new Map(), MODE = { t: "trigger", m: "manual", w: "webhook", x: "error" };
let oldest = null;
if (snapshot) {
  for (const line of readFileSync(snapshot, "utf8").trim().split("\n").filter((l) => l.trim() && !l.startsWith("#"))) {
    const [head, ...xs] = line.trim().split(/\s+/);
    const id = head.replace(/\*$/, "");
    wf.set(id, { id, name: id, active: head.endsWith("*"), settings: {}, nodes: [] });
    execs.set(id, xs.map((x) => {
      const [t, dur, st, md] = x.split(":"), dd = +t.slice(0, 2);
      const start = Date.UTC(2026, dd >= 20 ? 10 : 11, dd, +t.slice(2, 4), +t.slice(4, 6), 30);
      if (oldest == null || start < oldest) oldest = start;
      return { startedAt: new Date(start).toISOString(), stoppedAt: new Date(start + +dur * 1000).toISOString(), status: st === "s" ? "success" : "error", mode: MODE[md] };
    }));
  }
}
const names = snapshot ? Object.fromEntries(readFileSync(snapshot, "utf8").split("\n").filter((l) => l.startsWith("#name ")).map((l) => l.slice(6).split("=")).map(([id, n]) => [id.trim(), n.trim()])) : {};
for (const [id, n] of Object.entries(names)) if (wf.has(id)) wf.get(id).name = n;
const n8nErr = new Map(L.agents.flatMap((a) => a.n8n).filter((id) => !wf.has(id)).map((id) => [id, snapshot ? "not in the snapshot" : "not read in this preview"]));
function atlasOf(body) {
  return { connected: true, note: "Connected", windowDays: body.windowDays || 30, workRecorded: !!body.workRecorded, commerce: body.commerce || null, by: new Map((body.agents || []).map((a) => [a.catalogId, a])) };
}
const ctx = { nowMs: Date.now(), tz: E.DEFAULT_TZ, wf, execs, n8nErr, ghRuns, ghTotal, ghCron, ghErr, atlas: recordsFile ? atlasOf(JSON.parse(readFileSync(recordsFile, "utf8"))) : { connected: false, note: "Not connected: a local preview does not ask the site", by: new Map() }, n8nFrom: oldest ? new Date(oldest).toISOString() : null, teams: L.teams, catalog: L.catalog };
const cycle = E.buildCycle(L.agents, ctx, { mode: "Local preview" + (snapshot ? ": n8n runs from a snapshot" : ": n8n not read"), scheduleState: "Local preview", slotSource: L.slotSource });
mkdirSync(out, { recursive: true });
const keep = only ? new Set(only.split(",")) : null;
for (const f of E.agentFiles(cycle).filter((x) => !keep || keep.has(x.agentId))) if (!f.ok) console.error(f.error); else writeFileSync(`${out}/${f.fileName}`, Buffer.from(f.base64, "base64"));
console.log(`${L.agents.length} agents written to ${out}`);
