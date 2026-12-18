// Compares Atlas's decision with the case's expectation, field by field. `problem` matches when any
// reported problem contains the expected words.
export default function (output, context) {
  let got;
  try {
    got = JSON.parse(output);
  } catch {
    return { pass: false, score: 0, reason: "Output isn't JSON" };
  }
  const want = JSON.parse(context.vars.expect);
  const misses = [];
  for (const [k, v] of Object.entries(want)) {
    if (k === "problem") {
      if (!(got.problems ?? []).some((p) => String(p).includes(v))) misses.push(`no problem mentioning "${v}" (got ${JSON.stringify(got.problems)})`);
    } else if (got[k] !== v) misses.push(`${k}: expected ${JSON.stringify(v)}, got ${JSON.stringify(got[k])}`);
  }
  return misses.length ? { pass: false, score: 0, reason: misses.join("; ") } : { pass: true, score: 1, reason: "Matches" };
}
