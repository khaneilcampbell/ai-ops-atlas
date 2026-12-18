// The promptfoo provider for Atlas's deterministic suites. It calls no model: it runs the case named
// in the test's vars through Atlas's own controls (bundled in .build/cases.mjs) and returns the
// decision as JSON. Cost is always 0. See evals/promptfoo/README.md.
import { runCase } from "./.build/cases.mjs";

export default class AtlasControls {
  id() {
    return "atlas-controls";
  }

  async callApi(_prompt, context) {
    const id = context?.vars?.case;
    if (typeof id !== "string") return { error: "No case id in vars.case" };
    const started = Date.now();
    try {
      const out = await runCase(id);
      return { output: JSON.stringify(out), cost: 0, latencyMs: Date.now() - started, tokenUsage: { total: 0, prompt: 0, completion: 0 } };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }
}
