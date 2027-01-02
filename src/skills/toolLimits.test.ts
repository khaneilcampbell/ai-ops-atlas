import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TOOL_LIMITS } from "./types";

// The registry's tool ceilings and the sandbox runner's must be the same numbers (ATLAS-AGENT-DEV-001).
describe("tool limits match the sandbox", () => {
  const py = readFileSync(join(__dirname, "../../ops/tool-sandbox/sandbox.py"), "utf8");
  const num = (name: string) => Number(new RegExp(`^${name} = ([\\d_]+)$`, "m").exec(py)?.[1]?.replace(/_/g, "") ?? NaN);
  it("timeout, memory and output", () => {
    expect(num("MAX_TIMEOUT_MS")).toBe(TOOL_LIMITS.timeoutMs);
    expect(num("MAX_MEMORY_MB")).toBe(TOOL_LIMITS.memoryMb);
    expect(num("MAX_OUTPUT_KB")).toBe(TOOL_LIMITS.maxOutputKb);
  });
});
