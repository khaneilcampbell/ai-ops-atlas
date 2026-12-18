// One promptfoo test per Atlas eval case (evals/promptfoo/src/cases.ts).
import { allCases } from "./.build/cases.mjs";

export default function () {
  return allCases().map((c) => ({
    description: `[${c.suite}] ${c.description}`,
    vars: { case: c.id, expect: JSON.stringify(c.expect) },
    metadata: { suite: c.suite },
  }));
}
