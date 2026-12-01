import { describe, expect, it } from "vitest";
import { classify, parseNameStatus } from "./ci-scope.mjs";

const m = (...files) => files.map((file) => ({ status: "M", file }));

describe("classify", () => {
  it("runs everything when it cannot tell", () => {
    expect(classify(null).full).toBe(true);
    expect(classify([]).full).toBe(true);
    expect(classify(m(...Array.from({ length: 301 }, (_, i) => `src/f${i}.ts`))).full).toBe(true);
  });

  it("runs everything when the build or CI setup changes", () => {
    for (const f of ["package.json", "package-lock.json", "tsconfig.json", "tsconfig.test.json", "vite.config.ts", "vitest.config.ts", "eslint.config.js", ".github/workflows/ci.yml", ".github/workflows/codeql.yml", "scripts/ci-scope.mjs"]) {
      const r = classify(m(f));
      expect(r.full, f).toBe(true);
      expect(r.rust && r.web, f).toBe(true);
    }
  });

  it("treats added or edited docs as docs only", () => {
    const r = classify([{ status: "A", file: "changelog.d/x.md" }, ...m("docs/ci.md", "README.md", "docs/shots/a.png")]);
    expect(r).toMatchObject({ full: false, docsOnly: true, web: false, rust: false });
  });

  it("never treats deleted or renamed docs as docs only", () => {
    expect(classify([{ status: "D", file: "docs/a.md" }]).docsOnly).toBe(false);
    expect(classify(parseNameStatus("R100\tdocs/a.md\tdocs/b.md")).docsOnly).toBe(false);
  });

  it("does not count markdown that code reads as docs", () => {
    for (const f of ["src/x/notes.md", "ops/fix-with-claude/prompt.md", "catalog/a.md", "docs/intelligence-hub/a.md"]) {
      expect(classify(m(f)).docsOnly, f).toBe(false);
    }
  });

  it("needs Rust only when the desktop shell or what it compiles in changes", () => {
    expect(classify(m("src/views/Map.tsx")).rust).toBe(false);
    expect(classify(m("catalog/ai-ops-atlas.yaml")).rust).toBe(false);
    for (const f of ["src-tauri/src/lib.rs", "src-tauri/tauri.conf.json", "src/manage/agents.json", "ops/security/glib-regression/src/lib.rs"]) {
      expect(classify(m(f)).rust, f).toBe(true);
    }
  });

  it("flags workflow changes for the Actions scan", () => {
    expect(classify(m(".github/workflows/visual.yml")).workflows).toBe(true);
    expect(classify(m("src/App.tsx")).workflows).toBe(false);
  });
});

describe("parseNameStatus", () => {
  it("keeps both sides of a rename", () => {
    expect(parseNameStatus("M\ta.ts\nR090\told.ts\tnew.ts\n")).toEqual([
      { status: "M", file: "a.ts" },
      { status: "R", file: "old.ts" },
      { status: "R", file: "new.ts" },
    ]);
  });
});
