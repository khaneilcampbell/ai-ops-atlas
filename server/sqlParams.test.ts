import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The site's postgres.js client runs with fetch_types off (server/data/db.ts), so it can't encode a
// JS array parameter: ["LS-003"] reaches Postgres as the text LS-003 and is refused as a malformed
// array literal. That silently stopped run recording from Dec 7 to Dec 10
// (docs/operations/incidents/2026-12-07-run-recorder.md). PGlite, which the unit tests use, accepts
// arrays, so only this check and the real-Postgres tests (*.pg.test.ts) catch it.
// Pass lists as JSON text ($1::jsonb with jsonb_array_elements_text) or as joined text
// (string_to_array($1::text, ',')), never as $n::type[].
const ROOT = new URL("./", import.meta.url).pathname;
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.ts$/.test(f) && !/\.test\.ts$/.test(f) ? [p] : [];
  });

describe("server SQL parameters", () => {
  it("never binds a JS array as a Postgres array parameter", () => {
    const hits = files(ROOT).flatMap((p) =>
      readFileSync(p, "utf8")
        .split("\n")
        .flatMap((line, i) => (/\$\d+::[a-z_ ]+\[\]/i.test(line) ? [`${p.slice(ROOT.length)}:${i + 1}`] : [])),
    );
    expect(hits).toEqual([]);
  });
});
