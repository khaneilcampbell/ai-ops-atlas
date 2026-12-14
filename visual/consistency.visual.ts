import { expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { goTo, openAtlas, settle } from "./atlas";

// Intel → Explorer → System Health with the AGDC-001 "Is Atlas in step?" block (2026-12-09).
// Screenshots only, into visual/out/consistency/ (CONSISTENCY_SHOTS overrides), not baselines.
// Before the block exists it shoots System Health as it was, as the "before" picture.
test.use({ deviceScaleFactor: 1 });
const out = process.env.CONSISTENCY_SHOTS ?? "visual/out/consistency";

for (const width of [1512, 390])
  test(`System Health consistency ${width}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(out, { recursive: true });
    await page.setViewportSize({ width, height: 900 });
    await openAtlas(page);
    await goTo(page, "Intel");
    await settle(page, 1);
    await page.getByRole("tab", { name: "System Health" }).click();
    await expect(page.locator(".ix-health")).toBeVisible();
    await settle(page, 1);
    const block = page.locator(".ix-sync");
    if (await block.count()) {
      await expect(block.getByText("Is Atlas in step?")).toBeVisible();
      await expect(block.locator(".ix-answer")).toHaveCount(3);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    await page.locator(".ix-health").screenshot({ path: `${out}/health-${width}.png` });
  });
