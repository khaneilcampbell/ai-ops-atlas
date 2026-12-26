import { describe, expect, it } from "vitest";
import { discoverTools, LOOP_FEEDBACK, runToolLoop, selectionScore, type ToolSpec } from "./toolLoop";

const echo = (name: string, capability: string, run?: ToolSpec["run"]): ToolSpec => ({
  name,
  capability,
  description: name,
  input: { q: "string" },
  parse: (i) => (typeof (i as { q?: unknown })?.q === "string" ? { ok: true, value: i } : { ok: false, message: "q is a string" }),
  run: run ?? (async (i) => ({ ok: true, text: `read ${JSON.stringify(i)}`, sources: ["fixture"] })),
});
const ok = (a: unknown) => (a === "done" ? { ok: true as const, answer: a } : { ok: false as const, problems: ["not done"] });

describe("shared tool loop", () => {
  it("shows an agent only the tools its grants cover, and says why the rest are missing", () => {
    const { available, refused } = discoverTools("career-studio-lead", [echo("search", "research.public_sources"), echo("render", "design.render")]);
    expect(available.map((t) => t.name)).toEqual(["search"]);
    expect(refused).toEqual([{ tool: "render", capability: "design.render", reason: expect.stringContaining("isn't authorised") }]);
  });

  it("retries a transient tool failure under the capability's policy, once", async () => {
    let n = 0;
    const flaky = echo("search", "research.public_sources", async () => (++n === 1 ? { ok: false, text: "", sources: [], reason: "503", transient: true } : { ok: true, text: "fine", sources: ["x"] }));
    const steps = [{ action: "tool", tool: "search", input: { q: "a" } }, { action: "final", answer: "done" }];
    let i = 0;
    const r = await runToolLoop({ agentId: "career-studio-lead", objective: "o", tools: [flaky], decide: async () => steps[i++], evaluate: ok });
    expect(n).toBe(2);
    expect(r.observations[0]).toMatchObject({ ok: true, text: "fine" });
    expect(r.status).toBe("completed");
  });

  it("tells the decider on the last step that it must answer, and escalates when it doesn't", async () => {
    const seen: string[][] = [];
    const r = await runToolLoop({ agentId: "career-studio-lead", objective: "o", tools: [echo("search", "research.public_sources")], decide: async (v) => (seen.push(v.feedback), { action: "tool", tool: "search", input: { q: String(v.step) } }), evaluate: ok, maxSteps: 3 });
    expect(seen[2]).toContain(LOOP_FEEDBACK.last_step);
    expect(r.status).toBe("escalated");
  });

  it("lets the agent escalate when its tools can't do the job", async () => {
    const r = await runToolLoop({ agentId: "career-studio-lead", objective: "o", tools: [echo("search", "research.public_sources")], decide: async () => ({ action: "escalate", reason: "needs a LinkedIn read, which no tool allows" }), evaluate: ok });
    expect(r).toMatchObject({ status: "escalated", escalation: expect.stringContaining("LinkedIn") });
  });

  it("scores tool selection against the tools a scenario needs", () => {
    expect(selectionScore(["a", "b", "b", "c"], ["a", "b"])).toEqual({ recall: 1, extra: ["c"] });
    expect(selectionScore(["a"], ["a", "b"]).recall).toBe(0.5);
  });
});
