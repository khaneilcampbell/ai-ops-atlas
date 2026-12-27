// ATLAS-EVAL-002 runner: "Results round __N__" (n8n Code node, one per round). The gateway answers of this
// round in plan order, with any busy call replaced by its retry 2 minutes later (see retry-pick.js).
// Later rounds and the mission record read results from here, never from the gateway node directly.
const res = $('__INFER__').all().map((i) => i.json);
if ($('Gateway retry __N__').isExecuted) {
  const picks = $('Busy retry __N__: pick').all().map((i) => i.json);
  const again = $('Gateway retry __N__').all().map((i) => i.json);
  picks.forEach((p, k) => { if (p.idx !== undefined && again[k]) res[p.idx] = { ...again[k], retriedAfterBusy: true, firstAttempt: res[p.idx]?.body ?? null }; });
}
return res.map((json) => ({ json }));
