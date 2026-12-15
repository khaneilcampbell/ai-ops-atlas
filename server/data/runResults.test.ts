import { describe, expect, it } from "vitest";
import type { D1, D1Statement } from "../live";
import { executionNumberOf, resultLineOf, withResultLines } from "./runResults";

// Mirrored n8n runs take their result line from what they filed in the Output Library (Khaneil, 2026-12-15).
const NOW = Date.now();
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();

function fakeLive(rows: { execution_id: string; summary: string | null }[], calls: unknown[][] = []): D1 {
  const stmt = (sql: string): D1Statement => {
    let bound: unknown[] = [];
    const s: D1Statement = {
      bind: (...v: unknown[]) => ((bound = v), s),
      run: async () => ({}),
      all: async <T,>() => {
        calls.push([sql, ...bound]);
        return { results: rows as unknown as T[] };
      },
    };
    return s;
  };
  return { prepare: stmt, batch: async () => [] };
}

describe("executionNumberOf", () => {
  it("finds the n8n execution in the ids workflows write", () => {
    expect(executionNumberOf("n8n-3394-pdf")).toBe("3394");
    expect(executionNumberOf("n8n-1303-agent-agent-operations-lead-pdf")).toBe("1303");
    expect(executionNumberOf("price-watch-3358")).toBe("3358");
    expect(executionNumberOf("3395")).toBe("3395");
    expect(executionNumberOf("outcome-intelligence-phase-1-report")).toBeNull();
  });
});

describe("resultLineOf", () => {
  it("uses the only summary, or counts the files and leads with the first", () => {
    expect(resultLineOf(["  Site healthy.\n "])).toBe("Site healthy.");
    expect(resultLineOf(["Report for Nina.", "Workbook."])).toBe("Filed 2 files in the Library. Report for Nina.");
    expect(resultLineOf(["", " "])).toBeNull();
    expect(resultLineOf(["x".repeat(3000)])!.length).toBe(2000);
  });
});

describe("withResultLines", () => {
  const n8n = (id: string, extra: Record<string, unknown> = {}) => ({ catalogId: "nina-website-reliability", source: "n8n", externalId: id, status: "succeeded", startedAt: ago(60), ...extra });

  it("adds the Library summary to n8n runs that filed something, and leaves the rest alone", async () => {
    const calls: unknown[][] = [];
    const live = fakeLive([{ execution_id: "n8n-3380", summary: "khaneilcampbell.com is healthy." }, { execution_id: "price-watch-9", summary: "other run" }, { execution_id: "n8n-3381-a", summary: "First." }, { execution_id: "n8n-3381-b", summary: "Second." }], calls);
    const own = n8n("3382", { resultSummary: "Already said." });
    const gh = { catalogId: "atlas-ci", source: "github", externalId: "3380", status: "succeeded", startedAt: ago(5) };
    const { runs, added } = await withResultLines(live, [n8n("3380"), n8n("3381"), own, n8n("3383"), gh]);
    expect(added).toBe(2);
    expect(runs.map((r) => (r as { resultSummary?: string }).resultSummary)).toEqual(["khaneilcampbell.com is healthy.", "Filed 2 files in the Library. First.", "Already said.", undefined, undefined]);
    // One read, from an hour before the oldest run.
    expect(calls).toHaveLength(1);
    expect(Date.parse(calls[0][1] as string)).toBeCloseTo(NOW - 120 * 60_000, -4);
  });

  it("passes runs through when there is no Library or it can't be read", async () => {
    const runs = [n8n("1")];
    expect(await withResultLines(undefined, runs)).toEqual({ runs, added: 0 });
    const broken: D1 = { prepare: () => { throw new Error("no such table"); }, batch: async () => [] };
    expect(await withResultLines(broken, runs)).toEqual({ runs, added: 0 });
  });
});
