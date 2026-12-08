// Builds the n8n Code node source for the four Claude steps from engine.cjs, so the workflows run the same code
// the tests run. `node ops/claude-steps/build-n8n.mjs <node name>` prints one node; n8nCode() returns them all.
// Each node gets the shared helpers plus only its agent's section of the engine.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ENGINE = readFileSync(fileURLToPath(new URL("./engine.cjs", import.meta.url)), "utf8");
const HEADER = "// Generated from ops/claude-steps/ in the Atlas repo (node ops/claude-steps/build-n8n.mjs). Edit there, not here: the tests run that code.\n";

const body = ENGINE.replace(/^module\.exports[\s\S]*$/m, "");
const [shared, ...sections] = body.split(/^\/\/ ==== /m);
const sectionOf = (who) => {
  const s = sections.find((x) => x.toLowerCase().startsWith(who));
  if (!s) throw new Error("No engine section for " + who);
  return "// ==== " + s;
};
const noComments = (s) => s.split("\n").filter((l) => !/^\s*\/\/(?! ====)/.test(l)).join("\n");
const lib = (who) => HEADER + noComments(shared).trim() + "\n" + noComments(sectionOf(who)).trim() + "\n";

const ran = "const ran = (n) => { try { return $(n).all().length > 0; } catch (e) { return false; } };\n";
const readAnswer = (ask) => ran + "const asked = ran('" + ask + "');\nconst res = asked ? $('" + ask + "').first().json : null;\nconst result = asked ? readClaude(STEP, { statusCode: res.statusCode, body: res.body }) : null;\nconst usage = result && result.ok ? usageRecord(STEP, result.usage, new Date().toISOString()) : null;\n";

export const ASK = { connor: "Ask Claude (Haiku)", nadia: "Ask Claude (Haiku)", andre: "Ask Claude (Sonnet)", elijah: "Ask Claude (Sonnet)" };

export function n8nCode() {
  return {
    // Connor Walsh · Security Sheet (ArdLbnah1KgzAh7B), after Write CI.
    "Triage request": lib("connor") + "const STEP = STEPS.connor;\nconst r = connorRequest($('Merge Alerts and Summary').first().json);\nreturn [{ json: { needsClaude: !!r.body, claudeBody: r.body || null, skip: r.skip || null, estimateUsd: r.estimateUsd || null } }];\n",
    "Read triage": lib("connor") + "const STEP = STEPS.connor;\n" + readAnswer(ASK.connor)
      + "const artifact = connorArtifact($('Merge Alerts and Summary').first().json, result, $('Triage request').first().json.skip);\nreturn [{ json: { artifact, usage, claudeUsed: !!usage, error: result && !result.ok ? result.error : null } }];\n",
    // Nadia · Tech accessories price watch (cXim3QOlgozbm4VW), between Compare and write brief and Save to Output Library.
    "Price facts request": lib("nadia") + "const STEP = STEPS.nadia;\nconst c = $('Compare and write brief').first().json;\nconst products = ($('Read store prices').first().json.products || []).length;\nconst r = nadiaRequest(c.body.artifacts[0].text, products);\nreturn [{ json: { needsClaude: !!r.body, claudeBody: r.body || null, skip: r.skip || null, estimateUsd: r.estimateUsd || null } }];\n",
    "Add facts for Leila": lib("nadia") + "const STEP = STEPS.nadia;\n" + readAnswer(ASK.nadia)
      + "const c = $('Compare and write brief').first().json;\nconst day = new Date().toLocaleDateString('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });\nconst artifact = nadiaArtifact(result, $('Price facts request').first().json.skip, day);\n"
      + "return [{ json: { body: { ...c.body, artifacts: [...c.body.artifacts, artifact] }, summary: c.summary, flag: c.flag, task: c.task, usage, claudeUsed: !!usage, error: result && !result.ok ? result.error : null } }];\n",
    // Andre · Monthly Benjaire memo (new workflow).
    "Build memo facts": lib("andre") + "const STEP = STEPS.andre;\nconst rows = (n) => { try { return $(n).all().map((i) => i.json).filter((r) => r && Object.keys(r).length); } catch (e) { return []; } };\n"
      + "const facts = andreFacts({ nowMs: Date.now(), products: rows('Load products'), orders: rows('Load orders'), inquiries: rows('Load inquiries') });\nconst r = andreRequest(facts);\nreturn [{ json: { facts, needsClaude: !!r.body, claudeBody: r.body || null, skip: r.skip || null, estimateUsd: r.estimateUsd || null } }];\n",
    "Write memo": lib("andre") + "const STEP = STEPS.andre;\n" + readAnswer(ASK.andre)
      + "const f = $('Build memo facts').first().json;\nconst artifact = andreArtifact(f.facts, result, f.skip);\n" + libraryBody("benjaire-monthly-memo", "benjaire-site") + "return [{ json: { body, summary: artifact.summary, usage, claudeUsed: !!usage, error: result && !result.ok ? result.error : null } }];\n",
    // Elijah · Monthly learning plan (new workflow).
    "Build plan facts": lib("elijah") + "const STEP = STEPS.elijah;\nconst apps = $input.all().map((i) => i.json).filter((r) => r && r.app_ref);\nconst facts = elijahFacts(apps, Date.now());\nconst r = elijahRequest(facts);\nreturn [{ json: { facts, needsClaude: !!r.body, claudeBody: r.body || null, skip: r.skip || null, estimateUsd: r.estimateUsd || null } }];\n",
    "Write plan": lib("elijah") + "const STEP = STEPS.elijah;\n" + readAnswer(ASK.elijah)
      + "const f = $('Build plan facts').first().json;\nconst artifact = elijahArtifact(f.facts, result, f.skip);\n" + libraryBody("learning-plan", "github-profile") + "return [{ json: { body, summary: artifact.summary, usage, claudeUsed: !!usage, error: result && !result.ok ? result.error : null } }];\n",
  };
}

/** project is the catalog project id (the Library hook takes ids only, not owner/name). */
function libraryBody(task, project) {
  return "const body = { source: { agent: STEP.agent, execution: '" + task + "-' + $execution.id, workflow: $workflow.id, task: '" + task + "', runUrl: 'https://khancam15.app.n8n.cloud/workflow/' + $workflow.id + '/executions/' + $execution.id, project: '" + project + "', producedAt: new Date().toISOString(), via: 'n8n' }, artifacts: [artifact] };\n";
}

/** Library Entry in Connor's workflow, with the triage file added when Read triage ran. */
export function connorLibraryEntry(current) {
  const anchor = "return [{ json: { body, counts: c } }];";
  if (!current.includes(anchor)) throw new Error("Library Entry changed; update connorLibraryEntry");
  if (current.includes("Read triage")) return current;
  return current.replace(anchor, "// Claude triage (ops/claude-steps): one more file in the Library when Read triage ran.\nconst tri = (() => { try { return $('Read triage').first().json; } catch (e) { return null; } })();\nif (tri && tri.artifact) { const { suggestIncident, ...a } = tri.artifact; body.artifacts.push(a); }\n" + anchor);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const code = n8nCode();
  const name = process.argv.slice(2).join(" ");
  process.stdout.write(name ? code[name] : JSON.stringify(Object.fromEntries(Object.entries(code).map(([k, v]) => [k, v.length])), null, 1) + "\n");
}
