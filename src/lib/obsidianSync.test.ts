import { describe, expect, it } from "vitest";
import { clockLabel, vaultLine, type VaultSyncStatus } from "./obsidianSync";

const NOW = Date.parse("2026-12-30T20:00:00Z");
const base: VaultSyncStatus = {
  installed: true,
  running: false,
  lastStarted: "Tue Dec 30 06:00:02 EST 2026",
  lastExit: 0,
  changedNotes: 14,
  problem: null,
  logUpdatedMs: NOW - 2 * 3_600_000,
  vault: "/Users/k/Documents/Atlas Engineering Vault",
  dailyAt: "06:00",
};

describe("vaultLine", () => {
  it("says when the vault last synced and what changed", () => {
    expect(vaultLine(base, NOW)).toBe("Obsidian vault synced 2 h ago · 14 notes changed");
    expect(vaultLine({ ...base, changedNotes: 1 }, NOW)).toBe("Obsidian vault synced 2 h ago · 1 note changed");
    expect(vaultLine({ ...base, changedNotes: null }, NOW)).toBe("Obsidian vault synced 2 h ago");
  });
  it("covers loading, not set up, running, never run and failed", () => {
    expect(vaultLine(null, NOW)).toBe("Obsidian vault: checking…");
    expect(vaultLine({ ...base, installed: false }, NOW)).toContain("not set up");
    expect(vaultLine({ ...base, running: true }, NOW)).toBe("Obsidian vault refreshing… about a minute");
    expect(vaultLine({ ...base, lastExit: null, logUpdatedMs: null }, NOW)).toBe("Obsidian vault: no sync recorded yet");
    expect(vaultLine({ ...base, lastExit: 3, problem: "Sync script changed unexpectedly; not running." }, NOW)).toBe(
      "Obsidian vault: last sync 2 h ago didn't finish (Sync script changed unexpectedly; not running.)",
    );
  });
});

describe("clockLabel", () => {
  it("turns the job's daily time into a clock time", () => {
    expect(clockLabel("06:00")).toBe("6:00 AM");
    expect(clockLabel("00:30")).toBe("12:30 AM");
    expect(clockLabel("18:05")).toBe("6:05 PM");
    expect(clockLabel(null)).toBeNull();
    expect(clockLabel("6am")).toBeNull();
  });
});
