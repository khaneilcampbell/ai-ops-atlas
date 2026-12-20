import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";

// The Agents tile in Intel > Overview, which counted skills as agents (ATLAS-AUDIT-001). The Data
// Intelligence dataset row is checked in src/catalog/workforce.test.ts. Screenshots go to
// visual/out/workforce/ (or WORKFORCE_OUT), not baselines.
const OUT = process.env.WORKFORCE_OUT ?? join(import.meta.dirname, "out", "workforce");

for (const [name, size] of [["desktop", { width: 1512, height: 982 }], ["iphone", { width: 390, height: 844 }]] as const) {
  test(`Overview agent tiles, ${name}`, async ({ page }) => {
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize(size);
    await openAtlas(page);
    await goTo(page, "Intel");
    await page.locator(".section-tabs button", { hasText: /^\s*Overview/ }).first().click();
    await settle(page);
    const tile = page.locator(".card.tile", { hasText: "Agents" }).first();
    await tile.scrollIntoViewIfNeeded();
    await tile.locator("xpath=..").screenshot({ path: join(OUT, `overview-${name}.png`) });
  });
}
