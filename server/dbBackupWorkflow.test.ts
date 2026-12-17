import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { load } from "js-yaml";

// The nightly database backup holds the database secret in a public repo, so it must never run
// repository code, never upload an unencrypted dump, and must prove each backup restores.
const text = readFileSync(join(__dirname, "..", ".github", "workflows", "db-backup.yml"), "utf8");
const wf = load(text) as { permissions: Record<string, string>; jobs: Record<string, { steps: { name?: string; uses?: string; run?: string; with?: Record<string, unknown> }[] }> };
const steps = wf.jobs.backup.steps;

describe("database backup workflow", () => {
  it("only reads the repo and never checks out its code", () => {
    expect(wf.permissions).toEqual({ contents: "read" });
    expect(steps.some((s) => s.uses?.startsWith("actions/checkout"))).toBe(false);
  });

  it("pins every action by commit", () => {
    for (const s of steps.filter((x) => x.uses)) expect(s.uses).toMatch(/@[0-9a-f]{40}\b/);
  });

  it("uploads only the encrypted dump and its checksum", () => {
    const upload = steps.find((s) => s.uses?.startsWith("actions/upload-artifact"));
    expect(String(upload?.with?.path).trim().split(/\s+/)).toEqual(["atlas-*.dump.enc", "checksum.txt"]);
    const dump = steps.find((s) => s.run?.includes("pg_dump"))?.run ?? "";
    expect(dump).toMatch(/openssl enc -aes-256-cbc -pbkdf2/);
    expect(dump).toMatch(/rm atlas\.dump/);
  });

  it("restores every backup into a throwaway database and checks every table", () => {
    const drill = steps.find((s) => s.name === "Restore drill")?.run ?? "";
    expect(drill).toMatch(/pg_restore --dbname="\$DRILL_URL"/);
    expect(drill).toMatch(/MISSING/);
    expect(drill).toMatch(/exit 1/);
  });

  it("says plainly when nothing was backed up", () => {
    expect(text).toMatch(/Not backed up/);
  });
});
