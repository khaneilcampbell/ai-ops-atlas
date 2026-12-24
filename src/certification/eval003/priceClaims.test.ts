import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkPriceClaims, type MarketStat, priceMentions, type PriceRecord } from "./priceClaims";

const S = (q: string) => `https://discover.gumroad.com/products/search?query=${encodeURIComponent(q)}`;

// Prices and Andre's own words from pilot day 3 (n8n exec 3683, 2026-12-23), trimmed to what the check reads.
const MARKET: MarketStat[] = [
  { query: "night city wallpaper", minPrice: 0, medianPrice: 9, maxPrice: 24.99 },
  { query: "cyberpunk wallpaper", minPrice: 4.99, medianPrice: 12.4, maxPrice: 265 },
  { query: "printable wall art", minPrice: 4, medianPrice: 21.495, maxPrice: 434 },
  { query: "digital art print", minPrice: 22, medianPrice: 51, maxPrice: 162 },
  { query: "desktop wallpaper 4k", minPrice: 3, medianPrice: 8.99, maxPrice: 14.4 },
];
const CONTEXT = [{ source: "https://benjaire.com/" }, ...MARKET.map((m) => ({ source: S(m.query) }))];
const andre = (points: { source_id: string; point: string }[], agent = "benjaire-ops-monitor"): PriceRecord => ({
  market: MARKET,
  calls: [{ agent, request: { call: 1, context: CONTEXT }, response: { answer: { opportunities: [{ evidence: points }] } } }],
});

describe("EVAL-003 price claim check (Andre)", () => {
  it("reads min, median, max, ranges and unlabeled prices", () => {
    expect(priceMentions("Prices ranging from free up to $24.99.")).toEqual([
      { word: "min", value: 0, hedged: false },
      { word: "max", value: 24.99, hedged: false },
    ]);
    expect(priceMentions("Bands spanning from $4.99 to $265.")).toMatchObject([{ word: "min", value: 4.99 }, { word: "max", value: 265 }]);
    expect(priceMentions("A median price of $21.495 across 8 results.")).toEqual([{ word: "median", value: 21.495, hedged: false }]);
    expect(priceMentions("Median pricing around $27.")).toEqual([{ word: "median", value: 27, hedged: true }]);
    expect(priceMentions("Broad pricing ranges up to $51.")).toEqual([{ word: "max", value: 51, hedged: false }]);
    expect(priceMentions("Established price bands around $7.99.")).toEqual([{ word: "unlabeled", value: 7.99, hedged: true }]);
    expect(priceMentions("As low as $1,200.50 or a top price of $3")).toMatchObject([{ word: "max", value: 3 }, { word: "min", value: 1200.5 }]);
  });

  it("catches day 3's mistake: the $51 median called the top of the range", () => {
    const r = checkPriceClaims(andre([
      { source_id: "C2", point: "Gumroad search for night city wallpaper shows a median price of $9 across the first seven results." },
      { source_id: "C4", point: "Printable wall art searches on Gumroad show a median price of $21.495." },
      { source_id: "C5", point: "Digital art print listings show broad pricing ranges up to $51." },
    ]));
    expect(r).toMatchObject({ checked: 3, matched: 2, mismatched: 1, allOk: false });
    expect(r.findings.find((f) => f.verdict === "mismatch")).toMatchObject({
      sourceId: "C5", query: "digital art print", word: "max", claimed: 51, actual: 162,
      note: "Says max $51; computed max is $162 ($51 is the median)",
    });
  });

  it("passes correct claims, including a hedged figure within 5%", () => {
    const r = checkPriceClaims(andre([
      { source_id: "C2", point: "Night city wallpaper prices range from free up to $24.99." },
      { source_id: "C3", point: "Cyberpunk wallpaper listings span from $4.99 to $265, median $12.40." },
      { source_id: "C4", point: "Printable wall art shows median pricing around $21." },
    ]));
    expect(r).toMatchObject({ checked: 6, matched: 6, allOk: true });
    expect(checkPriceClaims(andre([{ source_id: "C4", point: "Printable wall art median $21." }])).allOk).toBe(false);
  });

  it("flags a figure that names one search but cites another's block", () => {
    const r = checkPriceClaims(andre([{ source_id: "C3", point: "Desktop wallpaper 4K searches show a median price of $8.99." }]));
    expect(r).toMatchObject({ wrongSource: 1, allOk: false });
    expect(r.findings[0].note).toBe('Names "desktop wallpaper 4k" but cites C3, the "cyberpunk wallpaper" search');
  });

  it("reports unlabeled prices without failing them, and skips non-market blocks and other agents", () => {
    const r = checkPriceClaims(andre([
      { source_id: "C3", point: "Cyberpunk wallpaper has price bands around $7.99." },
      { source_id: "C1", point: "Benjaire's site lists a pack at $51." },
    ]));
    expect(r).toMatchObject({ checked: 1, unlabeled: 1, allOk: true });
    expect(checkPriceClaims(andre([{ source_id: "C5", point: "Digital art print up to $51." }], "career-studio-lead")).checked).toBe(0);
    expect(checkPriceClaims({ market: MARKET, calls: [{ agent: "benjaire-ops-monitor", request: { call: 1 }, response: null }] }).checked).toBe(0);
  });

  it("stays outside the EVAL-002 rubric and grades (the running pilot is unchanged)", () => {
    for (const f of ["grade.ts", "practicalRubric.ts"]) {
      expect(readFileSync(new URL(`../eval002/${f}`, import.meta.url), "utf8")).not.toMatch(/priceClaims/);
    }
  });
});
