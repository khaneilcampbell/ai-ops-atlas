import { test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { goTo, openAtlas, settle } from "./atlas";

// Life Strategy Center, Phase 2 (2026-12-04): the sidebar entry, the Overview and the Objectives
// page at desktop and iPhone width. Review shots only, into LIFE_SHOTS:
// LIFE_SHOTS=visual/out/life-strategy npx playwright test -c visual visual/life-strategy.visual.ts
// On the parent commit there's no Life Strategy entry: the sidebar shot is the "before".
test.use({ deviceScaleFactor: 2 });
test.skip(!process.env.LIFE_SHOTS, "Set LIFE_SHOTS to the output folder to take these review shots");
const out = process.env.LIFE_SHOTS ?? "";

for (const width of [1512, 390])
  test(`Life Strategy ${width}`, async ({ page }) => {
    test.setTimeout(240_000);
    mkdirSync(out, { recursive: true });
    await page.setViewportSize({ width, height: width > 600 ? 1000 : 844 });
    await openAtlas(page);
    await goTo(page, "Projects");
    await page.screenshot({ path: `${out}/nav-${width}.png` });
    if (!(await page.getByText("Life Strategy", { exact: true }).count()) && width > 600) return;
    await goTo(page, "Life Strategy");
    await settle(page, 2);
    await page.screenshot({ path: `${out}/overview-${width}.png`, fullPage: true });
    await page.locator(".ls-tabs button", { hasText: "Objectives" }).click();
    await settle(page, 1);
    await page.screenshot({ path: `${out}/objectives-${width}.png`, fullPage: true });
    await page.locator(".ls-tabs button", { hasText: "Settings" }).click();
    await settle(page, 1);
    await page.screenshot({ path: `${out}/settings-${width}.png` });
  });
