import { expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { goTo, openAtlas, settle } from "./atlas";

// Phase 7.6 personal command center: the Command brief at the top of Mission Control. The
// Workspace > Setup portfolio and tool cards went with the Hub page on 2026-12-17. Screenshots go to visual/out/command-center/
// (not baselines). Before the change, the same places are captured so they can be compared.
test.use({ deviceScaleFactor: 2 });
const out = process.env.CC_SHOTS ?? "visual/out/command-center";

for (const width of [1512, 390])
  test(`Personal command center ${width}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(out, { recursive: true });
    await page.setViewportSize({ width, height: 900 });
    await openAtlas(page);
    await goTo(page, "Mission");
    await settle(page, 1);
    await page.screenshot({ path: `${out}/mission-${width}.png` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);

    // Hub (Workspace > Setup and Tools) was removed 2026-12-17; the sidebar no longer lists it.
    await expect(page.getByRole("button", { name: "Hub", exact: true })).toHaveCount(0);
  });
