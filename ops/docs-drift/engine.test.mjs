import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { docsToRead, pathsIn, findDrift, reportOf } = require("./engine.cjs");

describe("docs drift check", () => {
  it("reads only top-level docs and the root guides", () => {
    expect(docsToRead(["docs/a.md", "docs/x/b.md", "CLAUDE.md", "src/a.md", "README.md"])).toEqual(["CLAUDE.md", "README.md", "docs/a.md"]);
  });
  it("takes backticked repo paths, without line numbers, globs or placeholders", () => {
    const text = "See `src/a.ts:12` and `server/b.ts`.\nNot `npm test`, `src/*.ts`, `catalog/<id>.yaml` or `https://x`.\nAgain `src/a.ts`";
    expect(pathsIn(text)).toEqual([{ path: "src/a.ts", line: 1 }, { path: "server/b.ts", line: 1 }]);
  });
  it("flags paths missing from the tree, folders included", () => {
    const r = findDrift(["src/a.ts", "src/views/x.tsx"], [{ path: "docs/d.md", text: "`src/a.ts` `src/views/` `src/gone.ts`" }]);
    expect(r).toEqual({ docs: 1, checked: 3, findings: [{ doc: "docs/d.md", line: 1, path: "src/gone.ts" }] });
    expect(reportOf(r, { when: "today", execution: "1" })).toContain("- line 1: `src/gone.ts`");
  });
  it("runs on the repo's own docs", () => {
    const tree = execSync("git ls-files", { encoding: "utf8" }).trim().split("\n");
    const docs = docsToRead(tree).map((p) => ({ path: p, text: readFileSync(p, "utf8") }));
    const r = findDrift(tree, docs);
    expect(r.docs).toBeGreaterThan(10);
    expect(r.checked).toBeGreaterThan(r.findings.length);
  });
  it("the n8n workflow carries this engine unchanged", () => {
    const engine = readFileSync(new URL("./engine.cjs", import.meta.url), "utf8").split("// @engine-start\n")[1].split("// @engine-end")[0];
    const sdk = readFileSync(new URL("../n8n/atlas-docs-drift-check.sdk.js", import.meta.url), "utf8");
    expect(sdk).toContain(JSON.stringify(engine).slice(1, -1).slice(0, 400));
  });
});
