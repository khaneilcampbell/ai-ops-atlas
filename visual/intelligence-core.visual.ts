import { test, expect, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { openAtlas, settle, waitForScene, selectBuilding } from "./atlas";

/**
 * Atlas Intelligence Core (Phase 1): the status ring at the foot of the Command Center's funnel atrium, the
 * Intelligence Core chip in the interior header, and the dashboard it opens, at desktop and iPhone width.
 * BEFORE=1 takes only the interior shots (for main, which has no chip or dashboard).
 *
 * Run: CORE_SHOTS=1 SHOT_DIR=... npx playwright test -c visual/local-chromium.config.ts intelligence-core
 */
const out = process.env.SHOT_DIR ?? "artifacts/intelligence-core";
test.use({ actionTimeout: 30_000 });
test.skip(!process.env.CORE_SHOTS, "Screenshots on request only (CORE_SHOTS=1).");

async function intoGround(page: Page) {
  await selectBuilding(page, "Atlas Command Center");
  await settle(page, 3);
  await page.getByRole("button", { name: "Enter building", exact: true }).click();
  await page.clock.runFor(1200);
  await settle(page, 4);
  await waitForScene(page);
  const nav = page.getByRole("navigation", { name: "Choose Atlas Command Center floor" });
  await expect(nav).toBeVisible();
  return nav;
}

for (const [w, h] of [[1512, 900], [390, 844]] as const)
  test(`Intelligence Core at ${w}`, async ({ page }) => {
    test.setTimeout(600_000);
    mkdirSync(out, { recursive: true });
    await page.setViewportSize({ width: w, height: h });
    await openAtlas(page, { light: "day" });
    const nav = await intoGround(page);
    await page.screenshot({ path: `${out}/${w}-1-all-floors.png` });
    await nav.getByRole("button", { name: "Ground", exact: true }).click();
    await settle(page, 3);
    await waitForScene(page);
    await page.screenshot({ path: `${out}/${w}-2-ground.png` });
    if (process.env.BEFORE) return;
    await page.getByRole("button", { name: /Open Intelligence Core/ }).click();
    await settle(page, 2);
    const panel = page.getByRole("dialog", { name: "Atlas Intelligence Core" });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("region", { name: "Sources" })).toBeVisible();
    await page.screenshot({ path: `${out}/${w}-3-dashboard.png` });
    await panel.getByRole("region", { name: "Sources" }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${out}/${w}-4-dashboard-sources.png` });
    // Phase 2: Executive Intelligence answers a question and drafts a mission.
    const exec = panel.getByRole("region", { name: "Executive Intelligence" });
    await exec.getByRole("button", { name: "Investigate failed workflows." }).click();
    await exec.getByRole("button", { name: "Find opportunities for Benjaire." }).click();
    await settle(page, 1);
    await exec.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${out}/${w}-5-executive.png` });
    await exec.getByRole("article").nth(1).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${out}/${w}-6-executive-answer.png` });
  });
