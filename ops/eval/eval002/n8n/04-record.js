// ATLAS-EVAL-002 runner, step 4 of 4 (n8n Code node "Mission record").
// Lifecycle 6 and 9: one record of everything this run did, for grading by
// `node ops/eval/eval002/grade.mjs` (rules grader) and the independent verifier. No AI here.
const r1 = $('Gather sources and plan round 1').all().map((i) => i.json);
const r1res = $('Results round 1').all().map((i) => i.json);
const p2 = $('Round 2: economics and peer reviews').all().map((i) => i.json);
const r2res = $('Results round 2').all().map((i) => i.json);
const p3 = $('Round 3: verify numbers, Andre revises').all().map((i) => i.json);
const r3res = $input.all().map((i) => i.json);
const calls = [];
const add = (plans, results, round) => plans.forEach((p, n) => { if (!p.body) return; calls.push({ round, key: p.key, agent: p.agent, request: { ...p.body, context: p.body.context.map((c) => ({ kind: c.kind, source: c.source, chars: c.text.length, sha: null })) }, contextText: p.body.context.map((c) => c.text), httpStatus: results[n]?.statusCode ?? null, retriedAfterBusy: results[n]?.retriedAfterBusy ?? false, firstAttempt: results[n]?.firstAttempt ?? null, response: results[n]?.body ?? null }); });
add(r1, r1res, 1); add(p2, r2res, 2); add(p3, r3res, 3);
const first = r1[0];
return [{ json: { schema: 'atlas-eval002-record@1', run: first.run, startedAt: first.startedAt, finishedAt: new Date().toISOString(), live: first.body.live, pilotDay: first.pilotDay ?? null, eleanorToday: first.eleanorToday ?? true, evidence: first.evidence, market: first.market, listings: first.listings, allListings: first.allListings, commits: first.commits, verification: p3[0]?.verification ?? null, calls } }];
