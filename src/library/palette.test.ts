import { describe, expect, it } from "vitest";
import { ACCENTS, CATEGORY_ACCENT, COLLECTION_ACCENT, categoryAccent, collectionAccent } from "./palette";
import { CATEGORIES } from "./taxonomy";
import { SMART_COLLECTIONS } from "./collections";
import { readFileSync } from "node:fs";

describe("library palette", () => {
  it("gives every category and smart collection a known accent", () => {
    for (const c of CATEGORIES) expect(ACCENTS).toContain(CATEGORY_ACCENT[c]);
    for (const c of SMART_COLLECTIONS) expect(ACCENTS).toContain(COLLECTION_ACCENT[c.id]);
  });
  it("falls back to gold for unknown or missing values", () => {
    expect(categoryAccent(null)).toBe("acc-gold");
    expect(collectionAccent("nope")).toBe("acc-gold");
    expect(categoryAccent("reports")).toBe("acc-blue");
  });
  it("defines a CSS rule for every accent", () => {
    const css = readFileSync("src/styles/library.css", "utf8");
    for (const a of ACCENTS) expect(css).toMatch(new RegExp(`\\.acc-${a}\\s*\\{`));
  });
});
