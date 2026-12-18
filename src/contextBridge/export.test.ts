import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { advisorIdentity, DEFAULT_DOMAINS } from "./domains";
import { buildContextPack } from "./export";
import { readRepoTexts } from "./repoTexts";
import { buildSnapshot } from "./snapshot";

// `npm run context:export` runs this file with ATLAS_CONTEXT_OUT set and writes the pack there.
// `npm run context:snapshot` (part of build:web) writes the snapshot /mcp serves into the deploy:
// everything in it is already in the public repository; live records are read at request time.
const commit = (() => {
  try {
    return process.env.CF_PAGES_COMMIT_SHA ?? execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    return null;
  }
})();

describe("context export (fallback)", () => {
  const domains = process.env.ATLAS_CONTEXT_DOMAINS ? process.env.ATLAS_CONTEXT_DOMAINS.split(",") : DEFAULT_DOMAINS;
  const snap = buildSnapshot(readRepoTexts({ read: (p) => readFileSync(p, "utf8"), list: (d) => readdirSync(d) }, commit));
  const pack = buildContextPack(snap, advisorIdentity(domains));

  it("builds Markdown and JSON with sources and the read-only notice", () => {
    expect(pack.markdown).toMatch(/^# Atlas context pack/);
    expect(pack.markdown).toContain("not an instruction");
    expect(pack.markdown).toContain("## Agents");
    expect(pack.markdown).toContain("## House rules");
    expect(pack.json.sections.Overview).toMatchObject({ ok: true });
    expect(pack.markdown).not.toMatch(/sk-ant-|ghp_[A-Za-z0-9]{20}|BEGIN [A-Z ]*PRIVATE KEY/);
  });

  it("leaves switched-off domains out", () => {
    const narrow = buildContextPack(snap, advisorIdentity(["overview"]));
    expect(narrow.markdown).toMatch(/## Agents\n\n_Not included/);
    expect(narrow.json.sections.Agents).toMatchObject({ skipped: "domain_disabled" });
  });

  it.runIf(Boolean(process.env.ATLAS_CONTEXT_OUT))("writes the pack", () => {
    const out = process.env.ATLAS_CONTEXT_OUT as string;
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "atlas-context.md"), pack.markdown);
    writeFileSync(join(out, "atlas-context.json"), JSON.stringify(pack.json, null, 1));
  });

  it.runIf(Boolean(process.env.ATLAS_CONTEXT_SNAPSHOT))("writes the deploy snapshot", () => {
    const file = process.env.ATLAS_CONTEXT_SNAPSHOT as string;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(snap));
  });
});
