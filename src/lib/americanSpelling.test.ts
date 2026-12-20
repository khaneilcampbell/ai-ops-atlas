import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Khaneil, 2026-12-10 and 2026-12-16: Atlas uses American spelling. The British "organization"
// (with an s) kept coming back (the Agents > Team heading), so this fails when the British spelling of organize, organized,
// organization or organizer appears in the app, the server, the catalog or the site.

const ROOT = resolve(__dirname, "../..");
const DIRS = ["src", "server", "functions", "catalog", "public"];
// Built from parts so this file doesn't match itself.
const BRITISH = new RegExp("organ" + "is", "i");
const TEXT = /\.(tsx?|ya?ml|json|css|html|md)$/;

function files(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) files(p, out);
    else if (TEXT.test(e.name)) out.push(p);
  }
  return out;
}

describe("American spelling", () => {
  it("never spells organize the British way", () => {
    const hits: string[] = [];
    for (const d of DIRS)
      for (const f of files(join(ROOT, d)))
        readFileSync(f, "utf8").split("\n").forEach((line, i) => {
          if (BRITISH.test(line)) hits.push(`${f.slice(ROOT.length + 1)}:${i + 1}`);
        });
    expect(hits).toEqual([]);
  });
});
