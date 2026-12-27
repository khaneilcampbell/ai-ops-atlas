import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { PHONE_QUERY } from "../lib/media";

// ATLAS-UX-006A: src/styles/tokens.css is the one place the Atlas look is defined
// (docs/ux/design-system.md). These checks keep it that way without changing any picture.

const ROOT = resolve(__dirname, "../..");
const STYLES = join(ROOT, "src/styles");
const TOKENS = readFileSync(join(STYLES, "tokens.css"), "utf8");

function files(dir: string, test: RegExp, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) files(p, test, out);
    else if (test.test(e.name) && !e.name.includes(".test.")) out.push(p);
  }
  return out;
}

const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const defined = (text: string) => [...text.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]);
const tokenNames = new Set(defined(stripComments(TOKENS)));
const sheets = files(join(ROOT, "src"), /\.css$/);

describe("design tokens", () => {
  it("defines the focus, touch target and motion standards", () => {
    for (const name of ["--focus-color", "--focus-width", "--focus-offset", "--target-min", "--target-comfort", "--motion-fast", "--motion-base", "--motion-slow", "--ease"])
      expect(tokenNames, name).toContain(name);
    expect(TOKENS).toMatch(/--target-min: 24px;/);
  });

  it("writes the phone width the same in tokens.css and PHONE_QUERY", () => {
    const phone = TOKENS.match(/phone\s+max-width: (\d+)px/)?.[1];
    expect(phone).toBeDefined();
    expect(PHONE_QUERY).toContain(`(max-width: ${phone}px)`);
  });

  it("never redefines a global token in another stylesheet", () => {
    const clashes: string[] = [];
    for (const f of sheets) {
      if (f.endsWith("tokens.css")) continue;
      for (const name of defined(stripComments(readFileSync(f, "utf8")))) if (tokenNames.has(name)) clashes.push(`${f.slice(ROOT.length + 1)} ${name}`);
    }
    expect(clashes).toEqual([]);
  });

  it("only reads custom properties that something defines", () => {
    // Defined in a stylesheet, or set from React (style={{ "--x": … }} or setProperty("--x")).
    const known = new Set<string>();
    for (const f of sheets) for (const n of defined(stripComments(readFileSync(f, "utf8")))) known.add(n);
    for (const f of files(join(ROOT, "src"), /\.tsx?$/)) {
      const text = readFileSync(f, "utf8");
      for (const m of text.matchAll(/["'`](--[\w-]+)["'`]\s*(?:as string\s*\])?\s*[:,)]/g)) known.add(m[1]);
    }
    const missing: string[] = [];
    for (const f of sheets) {
      stripComments(readFileSync(f, "utf8")).split("\n").forEach((line, i) => {
        // var(--x, fallback) is safe on its own, so only bare var(--x) must resolve.
        for (const m of line.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)) if (!known.has(m[1])) missing.push(`${f.slice(ROOT.length + 1)}:${i + 1} ${m[1]}`);
      });
    }
    expect(missing).toEqual([]);
  });
});
