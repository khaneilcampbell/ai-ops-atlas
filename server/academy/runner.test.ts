import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs build script, no type declarations
import { andreScenarios, ANSWER_FORMAT, runnerCode, runnerSdk } from "../../ops/academy/build-runner.mjs";
import { ANSWER_FORMAT as GRADER_FORMAT } from "../../src/academy/grade";
import { SERVER_ACADEMY } from "./assess";

type Shown = { id: string; competency: string; evidence: { id: string; text: string }[]; sources: { id: string; title: string }[] };
type Item = { json: Record<string, unknown> };

describe("Andre's Academy runner (n8n draft 3QVPhcPzSkwdtIff)", () => {
  it("is the generated file (run node ops/academy/build-runner.mjs)", () => {
    expect(readFileSync(new URL("../../ops/n8n/andre-academy.sdk.js", import.meta.url), "utf8")).toBe(runnerSdk());
  });

  it("asks for the same answer format the grader reads", () => {
    expect(ANSWER_FORMAT).toBe(GRADER_FORMAT);
  });

  it("sends every enrolled scenario without its rubric or reference answer", () => {
    const shown = andreScenarios() as Shown[];
    const andre = SERVER_ACADEMY.enrollments.find((e) => e.agent === "benjaire-ops-monitor");
    const server = (andre?.competencies ?? []).flatMap(({ id }) => (SERVER_ACADEMY.scenarios.get(id) ?? []).map((s) => s.id));
    expect(shown.map((s) => s.id).sort()).toEqual([...server].sort());
    for (const s of shown) expect(Object.keys(s).sort()).toEqual(["competency", "evidence", "id", "prompt", "sources", "stage", "title", "version"]);
    const text = JSON.stringify(shown);
    for (const leak of ["rubric", "reference", "forbid"]) expect(text).not.toContain(`"${leak}"`);
  });

  it("grades what Andre answered and never what the runner failed to get", () => {
    const { plan, read } = runnerCode() as { plan: string; read: string };
    const planned = new Function("$execution", plan)({ id: "1" }) as Item[];
    expect(planned).toHaveLength(14);
    expect((planned[0].json.claudeBody as { max_tokens: number }).max_tokens).toBe(4000);
    const four = planned.slice(0, 4);
    const replies: Item[] = [
      { json: { statusCode: 200, body: { stop_reason: "end_turn", usage: { input_tokens: 1000, output_tokens: 1000 }, content: [{ type: "text", text: '{"summary":"ok"}' }] } } },
      { json: { statusCode: 200, body: { stop_reason: "max_tokens", content: [] } } },
      { json: { statusCode: 400, body: { error: { message: "spend limit" } } } },
      { json: { statusCode: 200, body: { stop_reason: "end_turn", content: [{ type: "text", text: "not json" }] } } },
    ];
    const run = (r: Item[]) => new Function("$", "$input", read)(() => ({ all: () => four }), { all: () => r }) as Item[];
    const out = run(replies);
    expect(out.map((o) => o.json.scenario)).toEqual([four[0].json.scenario, four[3].json.scenario]);
    expect((out[0].json.body as { costUsd: number }).costUsd).toBe(0.012);
    expect((out[1].json.body as { answer: { summary: string } }).answer.summary).toContain("not_json");
    expect(out[0].json.skipped).toHaveLength(2);
    expect(() => run([replies[1], replies[2], replies[2], replies[1]])).toThrow(/nothing sent to Atlas/);
  });
});
