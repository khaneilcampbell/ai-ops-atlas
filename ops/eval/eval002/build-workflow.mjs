// Builds the n8n Workflow SDK code for "Atlas · EVAL-002 missions (Gemini)" from the Code node files
// in ./n8n, so the workflow in n8n and the files in the repo stay the same. Prints to stdout:
//   node ops/eval/eval002/build-workflow.mjs > /tmp/eval002-workflow.js
// then create or update the workflow with the n8n MCP tools. Two triggers: Start (by hand, always a dry
// run) and the pilot's daily 6:30 AM New York schedule (live, pilot days only; see n8n/01-gather.js).
// Publishing it is the pilot switch (src/certification/eval002/pilot.ts): Khaneil approved it 2026-12-20.
import { readFileSync } from "node:fs";

const here = new URL("./n8n/", import.meta.url);
const js = (f) => JSON.stringify(readFileSync(new URL(f, here), "utf8"));
const code = (name, file, x) => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)}, position: [${x}, 0], parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: ${js(file)} } } })`;
const infer = (name, x) => `node({ type: 'n8n-nodes-base.httpRequest', version: 4.3, config: { name: ${JSON.stringify(name)}, position: [${x}, 0], credentials: { httpBearerAuth: { id: 'itbZy0VhTp6mx3Kc', name: 'Atlas bridge (callback)' } }, parameters: { method: 'POST', url: 'https://ai-ops-atlas.pages.dev/api/hooks/intelligence/infer', authentication: 'genericCredentialType', genericAuthType: 'httpBearerAuth', sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody: expr('{{ JSON.stringify($json.body) }}'), options: { batching: { batch: { batchSize: 1, batchInterval: 6000 } }, response: { response: { fullResponse: true, neverError: true } }, timeout: 120000 } } } })`;
process.stdout.write(`import { workflow, node, trigger, expr } from '@n8n/workflow-sdk';
const start = trigger({ type: 'n8n-nodes-base.manualTrigger', version: 1, config: { name: 'Start', position: [0, 0] } });
const daily = trigger({ type: 'n8n-nodes-base.scheduleTrigger', version: 1.2, config: { name: 'Pilot daily 6:30 AM New York', position: [0, 200], parameters: { rule: { interval: [{ field: 'days', daysInterval: 1, triggerAtHour: 6, triggerAtMinute: 30 }] } } } });
const gather = ${code("Gather sources and plan round 1", "01-gather.js", 220)};
const infer1 = ${infer("Gateway infer round 1", 440)};
const round2 = ${code("Round 2: economics and peer reviews", "02-round2.js", 660)};
const infer2 = ${infer("Gateway infer round 2", 880)};
const round3 = ${code("Round 3: verify numbers, Andre revises", "03-round3.js", 1100)};
const infer3 = ${infer("Gateway infer round 3", 1320)};
const record = ${code("Mission record", "04-record.js", 1540)};
export default workflow('eval002-missions', 'Atlas · EVAL-002 missions (Gemini)', { settings: { timezone: 'America/New_York' } }).add(daily).to(gather).add(start).to(gather).to(infer1).to(round2).to(infer2).to(round3).to(infer3).to(record);
`);
