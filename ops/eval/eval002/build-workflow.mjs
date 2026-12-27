// Builds the n8n Workflow SDK code for "Atlas · EVAL-002 missions (Gemini)" from the Code node files
// in ./n8n, so the workflow in n8n and the files in the repo stay the same. Prints to stdout:
//   node ops/eval/eval002/build-workflow.mjs > /tmp/eval002-workflow.js
// then create or update the workflow with the n8n MCP tools. Two triggers: Start (by hand, always a dry
// run) and the pilot's daily 6:30 AM New York schedule (live, pilot days only; see n8n/01-gather.js).
// Publishing it is the pilot switch (src/certification/eval002/pilot.ts): Khaneil approved it 2026-12-20.
import { readFileSync } from "node:fs";

const here = new URL("./n8n/", import.meta.url);
const fill = (f, vars) => Object.entries(vars).reduce((t, [k, v]) => t.replaceAll(`__${k}__`, v), readFileSync(new URL(f, here), "utf8"));
const js = (f, vars = {}) => JSON.stringify(fill(f, vars));
const code = (name, file, x, vars, y = 0) => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)}, position: [${x}, ${y}], parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: ${js(file, vars)} } } })`;
// Busy retry (Khaneil, 2026-12-22): after each gateway round, pick calls Google refused as overloaded, wait
// 2 minutes, call once more, then merge into "Results round N", which later rounds read.
const retry = (n, plan, x) => {
  const v = { N: String(n), PLAN: plan, INFER: `Gateway infer round ${n}` };
  return `const pick${n} = ${code(`Busy retry ${n}: pick`, "retry-pick.js", x, v, 220)};
const any${n} = ifElse({ version: 2.2, config: { name: 'Busy retry ${n}: any?', position: [${x + 160}, 220], parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 }, conditions: [{ id: 'busy${n}', leftValue: expr('{{ $json.none === true }}'), rightValue: '', operator: { type: 'boolean', operation: 'false', singleValue: true } }], combinator: 'and' }, options: {} } } });
const wait${n} = node({ type: 'n8n-nodes-base.wait', version: 1.1, config: { name: 'Busy retry ${n}: wait 2 min', position: [${x + 320}, 160], parameters: { resume: 'timeInterval', amount: 2, unit: 'minutes' } } });
const again${n} = ${infer(`Gateway retry ${n}`, x + 480, 160)};
const results${n} = ${code(`Results round ${n}`, "retry-results.js", x + 640, v, 220)};`;
};
const infer = (name, x, y = 0) => `node({ type: 'n8n-nodes-base.httpRequest', version: 4.3, config: { name: ${JSON.stringify(name)}, position: [${x}, ${y}], credentials: { httpBearerAuth: { id: 'itbZy0VhTp6mx3Kc', name: 'Atlas bridge (callback)' } }, parameters: { method: 'POST', url: 'https://ai-ops-atlas.pages.dev/api/hooks/intelligence/infer', authentication: 'genericCredentialType', genericAuthType: 'httpBearerAuth', sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody: expr('{{ JSON.stringify($json.body) }}'), options: { batching: { batch: { batchSize: 1, batchInterval: 6000 } }, response: { response: { fullResponse: true, neverError: true } }, timeout: 120000 } } } })`;
process.stdout.write(`import { workflow, node, trigger, ifElse, expr } from '@n8n/workflow-sdk';
const start = trigger({ type: 'n8n-nodes-base.manualTrigger', version: 1, config: { name: 'Start', position: [0, 0] } });
const daily = trigger({ type: 'n8n-nodes-base.scheduleTrigger', version: 1.2, config: { name: 'Pilot daily 6:30 AM New York', position: [0, 200], parameters: { rule: { interval: [{ field: 'days', daysInterval: 1, triggerAtHour: 6, triggerAtMinute: 30 }] } } } });
const gather = ${code("Gather sources and plan round 1", "01-gather.js", 220)};
const infer1 = ${infer("Gateway infer round 1", 440)};
const round2 = ${code("Round 2: economics and peer reviews", "02-round2.js", 660)};
const infer2 = ${infer("Gateway infer round 2", 880)};
const round3 = ${code("Round 3: verify numbers, Andre revises", "03-round3.js", 1100)};
const infer3 = ${infer("Gateway infer round 3", 1320)};
const record = ${code("Mission record", "04-record.js", 1540)};
${retry(1, "Gather sources and plan round 1", 440)}
${retry(2, "Round 2: economics and peer reviews", 880)}
${retry(3, "Round 3: verify numbers, Andre revises", 1320)}
export default workflow('eval002-missions', 'Atlas · EVAL-002 missions (Gemini)', { settings: { timezone: 'America/New_York' } })
  .add(daily).to(gather).add(start).to(gather).to(infer1).to(pick1).to(any1.onTrue(wait1.to(again1).to(results1)).onFalse(results1)).add(results1).to(round2)
  .to(infer2).to(pick2).to(any2.onTrue(wait2.to(again2).to(results2)).onFalse(results2)).add(results2).to(round3)
  .to(infer3).to(pick3).to(any3.onTrue(wait3.to(again3).to(results3)).onFalse(results3)).add(results3).to(record);
`);
