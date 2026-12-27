import { expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { goTo, openAtlas, settle } from "./atlas";

// Listing dry run card in Workflow Intelligence (COM-LIST-001 P02, design A). Screenshots go to
// visual/out/listing-dry-run/ (not baselines). Nothing is sent to Etsy: the card only plans.
test.use({ deviceScaleFactor: 2 });
const out = process.env.LST_SHOTS ?? "visual/out/listing-dry-run";

for (const width of [1512, 390])
  test(`Listing dry run card ${width}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(out, { recursive: true });
    await page.setViewportSize({ width, height: 1000 });
    await openAtlas(page);
    await goTo(page, "Mission");
    await page.locator(".ghost-btn", { hasText: "Workflow Intelligence" }).first().click();
    await settle(page, 1);
    const card = page.locator(".lst-card");
    await expect(card).toContainText("Reused 4649457509");
    await expect(card).toContainText("1 step, not sent");
    await expect(card).toContainText("6 left");
    await card.evaluate((e) => e.scrollIntoView({ block: "start" }));
    await settle(page, 1);
    await card.screenshot({ path: `${out}/card-${width}.png` });
    await card.locator("summary").click();
    await card.screenshot({ path: `${out}/card-details-${width}.png` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  });
