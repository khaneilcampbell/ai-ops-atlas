import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SKILL_REGISTRY } from "./registry";

// ATLAS-AGENT-DEV-001 step 4: the Oracle tool sandbox (ops/tool-sandbox/server.py) runs only what
// tools/manifest.json lists, at the sha256 pinned there. The manifest must mirror the approved tool skills in
// catalog/skills/skills.yaml, and each pin must match the file on disk. Edit a tool => new version and pin.
const root = join(__dirname, "..", "..");
const manifest = JSON.parse(readFileSync(join(root, "tools", "manifest.json"), "utf8")) as { tools: Record<string, { version: string; entry: string; sha256: string; sandbox: { timeout_ms: number; memory_mb: number; max_output_kb: number } }> };
const tools = SKILL_REGISTRY.skills.filter((s) => s.kind === "tool" && s.status === "approved");
const sha = (p: string) => createHash("sha256").update(readFileSync(join(root, p))).digest("hex");

describe("tool sandbox manifest", () => {
  it("lists exactly the approved tool skills", () => {
    expect(Object.keys(manifest.tools).sort()).toEqual(tools.map((s) => s.id).sort());
  });

  it("matches each registry entry and the code on disk", () => {
    for (const s of tools) {
      const m = manifest.tools[s.id];
      expect({ id: s.id, version: m.version, entry: m.entry, sha256: m.sha256 }).toEqual({ id: s.id, version: s.version, entry: s.tool!.entry, sha256: s.tool!.sha256 });
      expect({ id: s.id, sha256: sha(m.entry) }).toEqual({ id: s.id, sha256: m.sha256 });
      expect(m.sandbox).toEqual({ timeout_ms: s.tool!.sandbox.timeoutMs, memory_mb: s.tool!.sandbox.memoryMb, max_output_kb: s.tool!.sandbox.maxOutputKb });
    }
  });
});
