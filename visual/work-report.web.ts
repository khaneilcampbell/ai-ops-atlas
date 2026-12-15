import { expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { goTo, openAtlas, settle } from "./atlas";

// The Intelligence Report tab (was Work report until Dec 15, 2026) in an agent's panel (Khaneil, 2026-12-04), at desktop and iPhone width.
// Screenshots go to visual/out/work-report/ (WORK_REPORT_SHOTS overrides), not baselines.
test.use({ deviceScaleFactor: 1 });
const out = process.env.WORK_REPORT_SHOTS ?? "visual/out/work-report";
const agent = process.env.WORK_REPORT_AGENT ?? "site-builder";

for (const width of [1512, 390])
  test(`Work report ${agent} ${width}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(out, { recursive: true });
    await page.setViewportSize({ width, height: 900 });
    await openAtlas(page, { storage: { "registry-prefs-agents": { view: "all" } } });
    await goTo(page, "Agents");
    await page.locator(`.reg-row[data-id="${agent}"]`).click();
    await settle(page, 1);
    const tab = page.getByRole("tab", { name: "Intelligence Report" });
    await expect(tab).toHaveAttribute("aria-selected", "false");
    await tab.click();
    await expect(page.locator(".wr-intel, .wr-exec, .wr-tiles").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("To improve", { exact: false })).toBeVisible();
    await settle(page, 1);
    await page.screenshot({ path: `${out}/${agent}-${width}.png` });
    // The whole tab, for review: a tall window so nothing is cut.
    await page.setViewportSize({ width, height: 3200 });
    await settle(page, 1);
    const panel = page.locator('[role="tabpanel"]:visible', { has: page.locator(".wr") }).first();
    await panel.screenshot({ path: `${out}/${agent}-${width}-tab.png`, timeout: 15_000 }).catch(() => undefined);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  });
