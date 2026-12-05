import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";

// Atlas Intelligence 2.0, Phase 1: the objective inside a Mission Control plan (Benjaire product
// research reference scenario). Planning runs in the browser with no network; the /api routes are
// answered "not in this check", so nothing is sent. Screenshots go to visual/out/goal-engine/.
// Run with: npx playwright test -c visual/goal-engine.config.ts
const OUT = process.env.GOAL_ENGINE_SHOTS ?? join(import.meta.dirname, "out", "goal-engine");
const TIME = Date.parse("2026-12-05T15:00:00Z");

test.use({ deviceScaleFactor: 2 });

for (const [width, height] of [[1512, 1100], [390, 844]] as const) {
  test(`Goal engine ${width}`, async ({ page }) => {
    test.setTimeout(240_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    await page.route("**/api/**", (route) => route.fulfill({ status: 404, json: { message: "Not in this check." } }));
    await openAtlas(page, { time: TIME });
    await goTo(page, "Mission");
    await settle(page, 1);
    await page.keyboard.press("Control+Shift+K");
    await settle(page, 3);
    const mc = page.getByRole("dialog", { name: "Atlas Mission Control" });
    await expect(mc).toBeVisible();
    await mc.getByRole("tab", { name: "Execute" }).click();
    const box = mc.getByRole("textbox", { name: "Tell Atlas what you want" });
    await box.fill("Research and validate a new Benjaire product idea: market research, competitor analysis and pricing, no purchases and no publishing");
    await box.press("Enter");
    await settle(page, 3);
    const panel = mc.getByLabel("Objective").last();
    const shot = async (name: string) => {
      await settle(page, 2);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: join(OUT, `${width}-${name}.png`) });
    };
    if (process.env.GOAL_ENGINE_BEFORE) {
      await shot("before");
      return;
    }
    await expect(panel).toContainText("Waiting for your approval");
    await panel.scrollIntoViewIfNeeded();
    await shot("1-objective");
    for (const s of ["Milestones", "Team"]) await panel.locator("summary", { hasText: s }).click();
    await panel.locator("summary", { hasText: "Milestones" }).scrollIntoViewIfNeeded();
    await shot("2-milestones-team");
    await panel.locator("summary", { hasText: "What you approve" }).click();
    await panel.locator("summary", { hasText: "What you approve" }).scrollIntoViewIfNeeded();
    await shot("3-approvals");
  });
}
