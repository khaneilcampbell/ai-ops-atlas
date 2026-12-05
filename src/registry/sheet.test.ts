import { describe, expect, it } from "vitest";
import fixture from "./fixtures/registrySheet.json";
import { LIMITS, parseSnapshot, tabOfRange, validSnapshot } from "./sheet";

const NOW = Date.UTC(2026, 11, 4, 9);

describe("reading what n8n sends", () => {
  it("takes the Sheets batchGet answer as is, keeps only the agent tabs, in Atlas order", () => {
    const s = parseSnapshot(fixture, NOW)!;
    expect(s.tabs.map((t) => t.name)).toEqual(["Registry", "By district", "Retired"]);
    expect(s.sentAt).toBe("2026-12-04T05:00:58.000Z");
    const reg = s.tabs[0];
    expect(reg.header).toHaveLength(23);
    // The blank row at the end is dropped; short rows are padded to the header.
    expect(reg.rows).toHaveLength(3);
    expect(s.tabs[1].rows[1]).toEqual(["AI Engineering", "Agent Operations Center", ""]);
    expect(s.tabs[2].rows).toEqual([]);
    expect(validSnapshot(s)).toBe(true);
  });

  it("also takes { tabs: [{ name, values }] } and falls back to the site's clock", () => {
    const s = parseSnapshot({ tabs: [{ name: "Top 10 Agents", values: [["rank", "agent_name"], [1, "Idea"]] }] }, NOW)!;
    expect(s.tabs[0]).toEqual({ name: "Top 10 Agents", header: ["rank", "agent_name"], rows: [["1", "Idea"]] });
    expect(s.sentAt).toBe(new Date(NOW).toISOString());
  });

  it("reads quoted tab names out of A1 ranges", () => {
    expect(tabOfRange("'By district'!A1:N83")).toBe("By district");
    expect(tabOfRange("Registry!A1:W83")).toBe("Registry");
    expect(tabOfRange("Registry")).toBe("Registry");
  });

  it("refuses anything that isn't a sheet copy or is over the limits", () => {
    expect(parseSnapshot(null)).toBeNull();
    expect(parseSnapshot({ foo: 1 })).toBeNull();
    expect(parseSnapshot({ valueRanges: [] })).toBeNull();
    expect(parseSnapshot({ valueRanges: [{ range: "Buildings!A1", values: [["a"]] }] })).toBeNull();
    const tooWide = [Array.from({ length: LIMITS.columns + 1 }, () => "x")];
    expect(parseSnapshot({ tabs: [{ name: "Registry", values: tooWide }] })).toBeNull();
    const tooLong = Array.from({ length: LIMITS.rows + 2 }, () => ["x"]);
    expect(parseSnapshot({ tabs: [{ name: "Registry", values: tooLong }] })).toBeNull();
    expect(parseSnapshot({ tabs: [{ name: "Registry", values: ["not a row"] }] })).toBeNull();
  });

  it("cuts very long cells and names untitled columns", () => {
    const s = parseSnapshot({ tabs: [{ name: "Registry", values: [["name"], ["a", "x".repeat(LIMITS.cell + 50)]] }] })!;
    expect(s.tabs[0].header).toEqual(["name", "Column 2"]);
    expect(s.tabs[0].rows[0][1]).toHaveLength(LIMITS.cell);
  });

  it("re-checks stored copies before showing them", () => {
    expect(validSnapshot({ sentAt: "x", tabs: [{ name: "Registry", header: ["a"], rows: [["b"]] }] })).toBe(true);
    expect(validSnapshot({ sentAt: "x", tabs: [{ name: "Buildings", header: [], rows: [] }] })).toBe(false);
    expect(validSnapshot({ sentAt: "x", tabs: [{ name: "Registry", header: ["a"], rows: [[1]] }] })).toBe(false);
  });
});
