import { describe, expect, it } from "vitest";
import fixture from "./fixtures/registrySheet.json";
import { parseSnapshot } from "./sheet";
import { chipColumns, HIDDEN_BY_DEFAULT, keyOf, kindOf, labelOf, linksOf, summarizeTab, timeText, toneOf, viewRows } from "./sheetView";

const reg = parseSnapshot(fixture)!.tabs[0];
const col = (h: string) => reg.header.indexOf(h);
const names = (rows: string[][]) => rows.map((r) => r[col("name")]);

describe("cells", () => {
  it("knows which columns are statuses, links, times and numbers", () => {
    expect(kindOf("status")).toBe("status");
    expect(kindOf("health")).toBe("status");
    expect(kindOf("Status")).toBe("status");
    expect(kindOf("links")).toBe("link");
    expect(kindOf("Links")).toBe("link");
    expect(kindOf("last_run")).toBe("time");
    expect(kindOf("Last run (UTC)")).toBe("time");
    expect(kindOf("rank")).toBe("number");
    expect(kindOf("building")).toBe("text");
    expect(keyOf("Last run (UTC)")).toBe("last_run");
    expect(labelOf("where_it_runs")).toBe("Where it runs");
  });

  it("colours statuses without guessing unknown words", () => {
    expect(toneOf("Live")).toBe("good");
    expect(toneOf("Healthy")).toBe("good");
    expect(toneOf("Draft")).toBe("warn");
    expect(toneOf("No recent runs")).toBe("warn");
    expect(toneOf("Failed")).toBe("bad");
    expect(toneOf("Retired")).toBe("gray");
    expect(toneOf("")).toBe("gray");
  });

  it("labels links and drops anything that isn't http(s)", () => {
    expect(linksOf("https://github.com/a/b | https://khancam15.app.n8n.cloud/workflow/x | javascript:alert(1) | https://docs.google.com/s")).toEqual([
      { url: "https://github.com/a/b", label: "GitHub" },
      { url: "https://khancam15.app.n8n.cloud/workflow/x", label: "n8n" },
      { url: "https://docs.google.com/s", label: "Sheet" },
    ]);
    expect(linksOf("no links here")).toEqual([]);
  });

  it("shows sheet times in Khaneil's zone and leaves other text alone", () => {
    expect(timeText("2026-12-01T00:54:12Z", "America/New_York")).toMatch(/Nov 30.*7:54/);
    expect(timeText("2026-11-12", "America/New_York")).toMatch(/Nov 12, 2026/);
    expect(timeText("Manual")).toBe("Manual");
  });

  it("hides ids and bookkeeping columns by default", () => {
    expect(HIDDEN_BY_DEFAULT.test("agent_id")).toBe(true);
    expect(HIDDEN_BY_DEFAULT.test("test_note")).toBe(true);
    expect(HIDDEN_BY_DEFAULT.test("name")).toBe(false);
  });
});

describe("the grid", () => {
  it("searches, filters and sorts with blanks last", () => {
    expect(names(viewRows(reg, "github actions", {}, null))).toEqual(["Example CI"]);
    expect(names(viewRows(reg, "", { [col("status")]: "Draft" }, null))).toEqual(["Example Flow"]);
    expect(names(viewRows(reg, "", {}, { col: col("name"), desc: true }))).toEqual(["Example Flow", "Example Docs", "Example CI"]);
    expect(names(viewRows(reg, "", {}, { col: col("last_run"), desc: false }))).toEqual(["Example Flow", "Example CI", "Example Docs"]);
    expect(names(viewRows(reg, "", {}, { col: col("last_run"), desc: true }))).toEqual(["Example CI", "Example Flow", "Example Docs"]);
  });

  it("offers status and kind chips only when they split the rows", () => {
    const chips = chipColumns(reg);
    expect(chips.map((c) => c.label)).toEqual(["Status"]);
    expect(chips[0].values.map((v) => v.value).sort()).toEqual(["Configured", "Draft", "Live"]);
  });

  it("sums up the tab: rows, live, drafts, what needs a look, latest run", () => {
    const s = summarizeTab(reg, "America/New_York");
    expect(s.map((x) => [x.label, x.value])).toEqual([
      ["Rows", "3"],
      ["Live or active", "1"],
      ["Draft or configured", "2"],
      ["Needs a look", "1"],
      ["Latest run", expect.stringMatching(/Nov 30/)],
    ]);
  });
});

describe("Excel-style colour bands", () => {
  it("gives the same value the same band, and only district, area and kind columns get one", async () => {
    const { bandOf, BAND_COLS, BAND_COUNT, FRONT_COLS } = await import("./sheetView");
    expect(bandOf("AI Engineering")).toBe(bandOf("ai engineering "));
    expect(bandOf("AI Operations")).toBeGreaterThanOrEqual(0);
    expect(bandOf("AI Operations")).toBeLessThan(BAND_COUNT);
    expect(BAND_COLS.test("district")).toBe(true);
    expect(BAND_COLS.test("building")).toBe(false);
    expect(FRONT_COLS.test("health")).toBe(true);
  });
});
