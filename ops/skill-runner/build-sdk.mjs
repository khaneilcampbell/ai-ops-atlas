// n8n Workflow SDK source for "Atlas · Skill Runner". `node ops/skill-runner/build-sdk.mjs` rewrites
// ops/n8n/atlas-skill-runner.sdk.js. The Code nodes inline ops/intelligence-gateway/gateway.cjs,
// ops/skill-runner/runner.cjs and the skill's SKILL.md, so n8n runs the same code the tests run.
// It starts only by hand (no schedule, no webhook) and stays an unpublished draft until Khaneil says so.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const J = JSON.stringify;
const SITE = "https://ai-ops-atlas.pages.dev";
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
// n8n credentials: the Claude key is the existing "Anthropic (Benjaire)"; the two Atlas keys are made in n8n
// during setup (docs/skills/README.md), so their ids are filled in there.
const ANTHROPIC = { anthropicApi: { id: "i2Qnw0322lJu6UAf", name: "Anthropic (Benjaire)" } };
// Reuses the existing n8n-to-Atlas key (Khaneil, Dec 9); the site accepts it when INTELLIGENCE_GATEWAY_TOKEN is unset.
const GATEWAY = `{ httpBearerAuth: { id: "itbZy0VhTp6mx3Kc", name: "Atlas bridge (callback)" } }`;
// Same existing key: the site files a Skill Runner result as Nadia while she has no data key of her own.
const NADIA_KEY = GATEWAY;
const DEFAULT_QUESTION = "What do AgencyAnalytics and DashThis charge for their entry-level plan this month, billed monthly, in US dollars?";

// Only what the Code nodes call: comments, blank lines and the gateway's validation and memory helpers are
// left out, so the n8n copy stays small. The tests run the full files; runner.test.ts checks this copy runs.
const slim = (src) => src.split("\n").filter((l) => l.trim() && !/^\s*(\/\/|\/\*\*|\*)/.test(l)).join("\n");
// Top-level declarations of a source file by name, so each Code node carries only what it calls.
function decls(src) {
  const out = {};
  let name = null;
  for (const line of src.split("\n")) {
    const m = line.match(/^(?:const|function)\s+([A-Za-z_]\w*)/);
    if (m) name = m[1];
    else if (/^\S/.test(line) && !/^[}\]]/.test(line)) name = null;
    if (name) out[name] = (out[name] ? out[name] + "\n" : "") + line;
  }
  return out;
}
const NEEDS = {
  plan: { G: ["str", "tokensOf", "REDACTIONS", "redact", "asData", "reserveBody"], R: ["SKILLS", "DEEP_RESEARCH_SCHEMA", "SCHEMAS", "methodOf", "planRun"] },
  request: { G: ["ANTHROPIC_WEB_SEARCH", "ENDPOINTS", "OWNER_RULES", "DATA_RULE", "providerRequest"], R: [] },
  read: { G: ["PRICES", "str", "readAnswer", "errorCode", "reportBody", "costOf"], R: ["resultBody"] },
};
const lib = (which) => {
  const g = decls(read("../intelligence-gateway/gateway.cjs"));
  const r = decls(read("./runner.cjs"));
  const pick = (d, names) => slim(names.map((n) => { if (!d[n]) throw new Error("missing " + n); return d[n]; }).join("\n"));
  const n = NEEDS[which];
  const exp = (names) => names.filter((x) => /^[a-z]/.test(x) && x !== "str").join(", ");
  return `const G = (() => {\n${pick(g, n.G)}\nreturn { ${exp(n.G)} };\n})();\nconst R = (() => {\n${pick(r, n.R)}\nreturn { ${exp(n.R)} };\n})();\n`;
};
const codeNode = (name, body, which) => `node({ type: "n8n-nodes-base.code", version: 2, config: { name: ${J(name)}, parameters: { mode: "runOnceForAllItems", jsCode: ${J((which ? lib(which) : "") + body)} } } })`;
const post = (name, url, cred, json, extra = "") =>
  `node({ type: "n8n-nodes-base.httpRequest", version: 4.2, config: { name: ${J(name)}, onError: "continueRegularOutput", parameters: { method: "POST", url: ${J(url)}, authentication: "genericCredentialType", genericAuthType: "httpBearerAuth", ${extra}sendBody: true, specifyBody: "json", jsonBody: expr(${J(json)}), options: { response: { response: { fullResponse: true, neverError: true } }, timeout: 30000 } }, credentials: ${cred} } })`;

// The SKILL.md parts methodOf() reads, so the prompt is the skill's own versioned method.
const methodOnly = (md) => ["Method", "Quality requirements", "Failure handling"].map((h) => { const m = md.match(new RegExp("## " + h + "\\n([\\s\\S]*?)(?=\\n## |$)")); return m ? `## ${h}\n${m[1].trim()}` : ""; }).join("\n");

export function skillSdk() {
  const md = read("../../skills/deep-research/SKILL.md");
  const plan = `// Change the question here before pressing "Execute workflow". Questions go to Claude, so no private details.
const QUESTION = ${J(DEFAULT_QUESTION)};
const p = R.planRun(G, { skill: 'deep-research', agent: 'market-research', agentName: 'Nadia Ferreira', question: QUESTION, runRef: 'n8n-' + $execution.id, skillMd: ${J(methodOnly(md))}, today: new Date().toISOString() });
if (p.refuse) throw new Error('Skill Runner refused: ' + p.refuse);
return [{ json: { plan: p } }];
`;
  const request = `const plan = $('Plan the run').first().json.plan;
const grant = $input.first().json.body;
return [{ json: { grant, claudeBody: G.providerRequest(grant, plan.system, plan.input, plan.schema).body } }];
`;
  const readIt = `const plan = $('Plan the run').first().json.plan;
const grant = $('Build Claude request').first().json.grant;
const answer = G.readAnswer(grant, $input.first().json);
return [{ json: { report: G.reportBody(grant, answer, 1), result: R.resultBody(G, plan, grant, answer) } }];
`;
  const refused = `const a = $input.first().json;
return [{ json: { refused: true, status: a.statusCode, reason: (a.body && (a.body.reason || a.body.message)) || 'Atlas refused the call.' } }];
`;
  return `import { workflow, node, trigger, ifElse, expr } from "@n8n/workflow-sdk";

// Atlas · Skill Runner (Skills Engine). Generated by ops/skill-runner/build-sdk.mjs; edit that file, not this one.
// Runs one model skill for one agent, by hand only: today Nadia Ferreira's deep-research on Claude.
// Atlas decides first (intelligence gateway reserve: switch, budget, limits), Claude answers with its own web
// search, the call is reported back (API Usage tab), and Nadia's data key posts the deliverable to Atlas, which
// grades it with the skill's checks and files it unverified for Khaneil's review. It changes nothing else.

const byHand = trigger({ type: "n8n-nodes-base.manualTrigger", version: 1, config: { name: "Run by hand" } });
const plan = ${codeNode("Plan the run", plan, "plan")};
const reserve = ${post("Ask Atlas first", `${SITE}/api/hooks/intelligence/reserve`, GATEWAY, "{{ JSON.stringify($json.plan.reserve) }}")};
const allowed = ifElse({ version: 2.2, config: { name: "Atlas allowed it?", parameters: { conditions: { options: { caseSensitive: true, leftValue: "", typeValidation: "loose" }, conditions: [{ leftValue: expr("{{ $json.body && $json.body.allow === true }}"), rightValue: true, operator: { type: "boolean", operation: "true", singleValue: true } }], combinator: "and" }, options: {} } } });
const request = ${codeNode("Build Claude request", request, "request")};
const askClaude = node({ type: "n8n-nodes-base.httpRequest", version: 4.2, config: { name: "Ask Claude (web search)", onError: "continueRegularOutput", parameters: { method: "POST", url: "https://api.anthropic.com/v1/messages", authentication: "predefinedCredentialType", nodeCredentialType: "anthropicApi", sendHeaders: true, headerParameters: { parameters: [{ name: "anthropic-version", value: "2023-06-01" }] }, sendBody: true, specifyBody: "json", jsonBody: expr("{{ JSON.stringify($json.claudeBody) }}"), options: { response: { response: { fullResponse: true, neverError: true } }, timeout: 300000 } }, credentials: ${J(ANTHROPIC)} } });
const readAnswer = ${codeNode("Read the answer", readIt, "read")};
const report = ${post("Report the call to Atlas", `${SITE}/api/hooks/intelligence/report`, GATEWAY, "{{ JSON.stringify($json.report) }}")};
const result = ${post("Send Nadia's result to Atlas", `${SITE}/api/hooks/data/skills/deep-research/result`, NADIA_KEY, "{{ JSON.stringify($('Read the answer').first().json.result) }}", `sendHeaders: true, headerParameters: { parameters: [{ name: "Idempotency-Key", value: expr("{{ 'skill-' + $('Read the answer').first().json.result.runRef }}") }] }, `)};
const refused = ${codeNode("Atlas refused", refused)};

export default workflow("atlas-skill-runner", "Atlas · Skill Runner")
  .add(byHand).to(plan).to(reserve)
  .to(allowed.onTrue(request.to(askClaude).to(readAnswer).to(report).to(result)).onFalse(refused));
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(new URL("../n8n/atlas-skill-runner.sdk.js", import.meta.url), skillSdk());
  console.log("wrote ops/n8n/atlas-skill-runner.sdk.js");
}
