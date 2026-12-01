import { readdirSync, readFileSync, existsSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Runtime import cycles make load order matter and pull screen code into tests of plain logic
// (docs/ENGINEERING_AUDIT.md, H1/H2). This fails when a new cycle appears in src/ or server/.
// Type-only imports are erased at build time, so they don't count.
//
// The city layout cycle (22 files around src/views/map3d/scene.ts, H2) was taken apart on
// 2026-12-01: ground heights moved to map3d/ground.ts, and cityScale.ts's inline import('./scene')
// type became an `import type`. Note that an inline `import('./x').T` type counts as a runtime edge
// here; write `import type` instead.

const ROOT = resolve(__dirname, "../..");

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) sourceFiles(p, out);
    else if (/\.tsx?$/.test(e.name) && !/\.d\.ts$|\.test\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}

const IMPORT = /(?:^|\n)\s*(?:import|export)\s+(type\s+)?(?:[^'";]*?\sfrom\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;

function importGraph(): Map<string, string[]> {
  const files = ["src", "server"].flatMap((d) => sourceFiles(join(ROOT, d)));
  const known = new Set(files);
  const resolveSpec = (from: string, spec: string) => {
    if (!spec.startsWith(".")) return null;
    const base = resolve(dirname(from), spec.replace(/\.js$/, ""));
    return [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")].find((c) => known.has(c)) ?? null;
  };
  const graph = new Map<string, string[]>();
  for (const f of files) {
    const deps: string[] = [];
    for (const m of readFileSync(f, "utf8").matchAll(IMPORT)) {
      if (m[1]) continue;
      const target = resolveSpec(f, m[2] ?? m[3]);
      if (target) deps.push(target);
    }
    graph.set(f, deps);
  }
  return graph;
}

/** Strongly connected components with more than one file (Tarjan). */
function cycles(graph: Map<string, string[]>): string[][] {
  let index = 0;
  const stack: string[] = [];
  const onStack = new Set<string>();
  const idx = new Map<string, number>();
  const low = new Map<string, number>();
  const out: string[][] = [];
  const visit = (v: string) => {
    idx.set(v, index);
    low.set(v, index++);
    stack.push(v);
    onStack.add(v);
    for (const w of graph.get(v) ?? []) {
      if (!idx.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (onStack.has(w)) low.set(v, Math.min(low.get(v)!, idx.get(w)!));
    }
    if (low.get(v) === idx.get(v)) {
      const c: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        c.push(relative(ROOT, w));
      } while (w !== v);
      if (c.length > 1) out.push(c.sort());
    }
  };
  for (const v of graph.keys()) if (!idx.has(v)) visit(v);
  return out;
}

describe("import cycles", () => {
  it("finds the source files", () => {
    expect(existsSync(join(ROOT, "src/App.tsx"))).toBe(true);
    expect(importGraph().size).toBeGreaterThan(500);
  });

  it("has no runtime import cycle", () => {
    const found = cycles(importGraph());
    expect(found, `Import cycle(s):\n${found.map((c) => c.join(", ")).join("\n")}`).toEqual([]);
  });
});
