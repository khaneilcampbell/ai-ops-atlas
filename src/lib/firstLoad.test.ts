import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The 3D engine (three, @react-three/*) is about a megabyte. It loads with the 3D map (Map3D is
// lazy), not with the app shell. Production audit, Dec 7: building logic had pulled it into the
// first download through four small constants, doubling the main bundle. This walks the static
// imports from src/main.tsx (type-only imports and dynamic import() are skipped, as Vite does) and
// fails when any file on that path imports the engine. Fix: move the plain values to a three-free
// file (see agentRig.ts, towerMetrics.ts, stadiumShape.ts, toolBrand.ts) and re-export them.

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const ENGINE = /^(three|@react-three\/[^/]+)(\/|$)/;
const STATIC = /^\s*(?:import|export)\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']/gm;

function resolve(from: string, spec: string): string | null {
  const base = join(dirname(from), spec);
  for (const p of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")]) {
    if (/\.(ts|tsx)$/.test(p) && existsSync(p)) return p;
  }
  return null;
}

function engineImportsOnFirstLoad() {
  const entry = join(SRC, "main.tsx");
  const seen = new Map<string, string | null>([[entry, null]]);
  const queue = [entry];
  const hits: string[] = [];
  while (queue.length) {
    const file = queue.shift()!;
    const code = readFileSync(file, "utf8");
    for (const m of code.matchAll(STATIC)) {
      const spec = m[1];
      if (ENGINE.test(spec)) {
        const path: string[] = [];
        for (let c: string | null = file; c; c = seen.get(c) ?? null) path.unshift(relative(SRC, c));
        hits.push(`${path.join(" -> ")} imports ${spec}`);
        continue;
      }
      if (!spec.startsWith(".")) continue;
      const next = resolve(file, spec);
      if (next && !seen.has(next)) { seen.set(next, file); queue.push(next); }
    }
  }
  return { hits, files: seen.size };
}

describe("first download", () => {
  it("keeps the 3D engine out of the app shell; it loads with the 3D map", () => {
    const { hits, files } = engineImportsOnFirstLoad();
    expect(files).toBeGreaterThan(100); // the walk really followed the app
    expect(hits).toEqual([]);
  });
});
