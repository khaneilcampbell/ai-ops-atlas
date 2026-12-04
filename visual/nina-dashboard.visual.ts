import { expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { goTo, openAtlas, selectBuilding, settle, waitForOffice } from "./atlas";

// Nina's dashboard inside her agent panel (2026-12-04). Review shots only, not baselines; runs only when
// asked: NINA_SHOTS=visual/out/nina npx playwright test -c visual visual/nina-dashboard.visual.ts
test.use({ deviceScaleFactor: 2 });
test.skip(!process.env.NINA_SHOTS, "Set NINA_SHOTS to the output folder to take these review shots");
const out = process.env.NINA_SHOTS ?? "visual/out/nina";

for (const width of [1512, 390])
  test(`Nina dashboard ${width}`, async ({ page }) => {
    test.setTimeout(240_000);
    mkdirSync(out, { recursive: true });
    await page.setViewportSize({ width, height: 1000 });
    await openAtlas(page, { storage: { "registry-prefs-agents": { view: "all" } } });
    await goTo(page, "Agents");
    await settle(page, 2);
    await page.locator('.reg-row[data-id="site-builder"]').click();
    await settle(page, 2);
    await page.screenshot({ path: `${out}/panel-${width}.png` });
    const dash = page.getByLabel("Nina's website dashboard");
    if (await dash.isVisible().catch(() => false)) {
      await dash.evaluate((e) => e.scrollIntoView({ block: "start" }));
      await settle(page, 1);
      await page.screenshot({ path: `${out}/dashboard-${width}.png` });
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  });

// The Website Operations Studio inside the Projects & Portfolio Studio: the building panel names it, then Floor 2.
for (const width of [1512, 390])
  test(`Website Operations Studio ${width}`, async ({ page }) => {
    test.setTimeout(240_000);
    mkdirSync(out, { recursive: true });
    await page.setViewportSize({ width, height: 1000 });
    await openAtlas(page);
    await selectBuilding(page, "Projects & Portfolio Studio");
    await settle(page, 2);
    const named = page.getByLabel("Website Operations Studio");
    if (await named.isVisible().catch(() => false)) {
      await named.evaluate((e) => e.scrollIntoView({ block: "start" }));
      await settle(page, 1);
    }
    await page.screenshot({ path: `${out}/building-panel-${width}.png` });
    await page.getByRole("button", { name: "Enter building" }).first().click();
    await settle(page, 4);
    await waitForOffice(page);
    await page.getByRole("button", { name: "Floor 2", exact: true }).click();
    await settle(page, 4);
    await page.screenshot({ path: `${out}/studio-floor-${width}.png` });
  });
