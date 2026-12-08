import { test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { goTo, openAtlas, settle } from "./atlas";

// Atlas Compass (formerly Life Strategy Center, Phases 2 to 6): the sidebar entry, Overview, Objectives, Settings, Decisions,
// Reports and the Command Center console at desktop and iPhone width. Review shots only, into LIFE_SHOTS:
// LIFE_SHOTS=visual/out/life-strategy npx playwright test -c visual visual/life-strategy.visual.ts
// On the parent commit there's no Life Strategy entry: the sidebar shot is the "before".
test.use({ deviceScaleFactor: 2 });
test.skip(!process.env.LIFE_SHOTS, "Set LIFE_SHOTS to the output folder to take these review shots");
const out = process.env.LIFE_SHOTS ?? "";

for (const width of [1512, 390])
  test(`Atlas Compass ${width}`, async ({ page }) => {
    test.setTimeout(240_000);
    mkdirSync(out, { recursive: true });
    await page.setViewportSize({ width, height: width > 600 ? 1000 : 844 });
    await openAtlas(page);
    await goTo(page, "Projects");
    await page.screenshot({ path: `${out}/nav-${width}.png` });
    if (!(await page.getByText("Compass", { exact: true }).count()) && width > 600) return;
    await goTo(page, "Compass");
    await settle(page, 2);
    await page.screenshot({ path: `${out}/overview-${width}.png`, fullPage: true });
    // The standard layout (2026-12-05): three answers and the numbered next steps.
    for (const name of ["At a glance", "Next steps", "Strategic indicators"]) {
      const region = page.getByRole("region", { name, exact: true });
      await region.scrollIntoViewIfNeeded();
      await region.screenshot({ path: `${out}/${name.toLowerCase().replaceAll(" ", "-")}-${width}.png` });
    }
    await page.locator(".ls-tabs button", { hasText: "Objectives" }).click();
    await settle(page, 1);
    await page.screenshot({ path: `${out}/objectives-${width}.png`, fullPage: true });
    await page.locator(".ls-tabs button", { hasText: "Settings" }).click();
    await settle(page, 1);
    await page.screenshot({ path: `${out}/settings-${width}.png` });
    // Phases 4 and 5: the decision queue and journal, and the reports.
    for (const tab of ["Decisions", "Reports"]) {
      await page.locator(".ls-tabs button", { hasText: tab }).click();
      await settle(page, 1);
      await page.screenshot({ path: `${out}/${tab.toLowerCase()}-${width}.png`, fullPage: true });
    }
    // Phase 6: the Life Strategy screen in the Intelligence Core, opened from search, with one answer.
    const search = page.getByRole("textbox", { name: "Search" });
    if (!(await search.isVisible())) return;
    await search.fill("intelligence core");
    await search.press("Enter");
    await settle(page, 2);
    const consoleCard = page.getByRole("region", { name: "Atlas Compass" });
    await consoleCard.scrollIntoViewIfNeeded();
    await consoleCard.getByRole("button", { name: "Brief me" }).click();
    await settle(page, 1);
    await consoleCard.screenshot({ path: `${out}/console-${width}.png` });
  });
