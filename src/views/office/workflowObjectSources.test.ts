import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("one workflow-object registry: interiors (stabilization PR 1)", () => {
  it("reads objects only through the registry in every interior, with one selection colour", () => {
    for (const f of ["BusinessHqInterior.tsx", "InnovationInterior.tsx"]) {
      const src = readFileSync(new URL(`./${f}`, import.meta.url), "utf8");
      expect(src, f).not.toMatch(/BOC_WORKFLOW_OBJECTS|ISC_WORKFLOW_OBJECTS|WORKFLOW_OBJECTS\[/);
      expect(src, f).toMatch(/objectsFor\(/);
      expect(src, f).not.toMatch(/#d4a94c/i);
    }
  });
});
