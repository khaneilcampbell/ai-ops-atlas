// ATLAS-EVAL-002 runner: "Busy retry __N__: pick" (n8n Code node, one per round; build-workflow.mjs fills in
// the round's node names). Khaneil, 2026-12-22: when Google answers 503 "overloaded" even after the gateway's
// own 3 quick attempts, try that call once more 2 minutes later (defect R-4: pilot days 1 and 2
// each lost one agent's mission this way). Only busy failures are retried, never a refusal, a quota
// deferral or a bad answer. The retry uses call + 10 so the gateway sees a new idempotency key. No AI here.
const plans = $('__PLAN__').all().map((i) => i.json);
const res = $('__INFER__').all().map((i) => i.json);
const busy = (r) => r?.body?.status === 'failed' && /\(unavailable\)|UNAVAILABLE|overloaded|high demand/i.test(r.body.reason || '');
const out = [];
plans.forEach((p, n) => { if (p.body && busy(res[n])) out.push({ json: { idx: n, key: p.key, agent: p.agent, body: { ...p.body, call: p.body.call + 10 } } }); });
return out.length ? out : [{ json: { none: true } }];
