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
    await expect(panel).toContainText("Planned, not started");
    await panel.scrollIntoViewIfNeeded();
    await shot("1-journey");
    await panel.locator(".mc-j-two").scrollIntoViewIfNeeded();
    await shot("2-done-questions");
    // Phases 1b and 8: Save objective and Atlas suggests, at the end of the objective.
    await panel.getByRole("button", { name: "Save objective" }).scrollIntoViewIfNeeded();
    await shot("3-save");
    await page.keyboard.press("Escape");
    await settle(page, 1);
    // Phase 1c: a sentence in the header search offers to plan it.
    if (width > 900) {
      const search = page.getByRole("textbox", { name: "Search", exact: true });
      await search.fill("grow Benjaire revenue this quarter");
      await settle(page, 1);
      await expect(page.getByText("Plan this as an objective")).toBeVisible();
      await shot("4-search");
      await page.getByText("Plan this as an objective").click();
      await settle(page, 2);
      await expect(page.getByRole("textbox", { name: "Tell Atlas what you want" })).toHaveValue("grow Benjaire revenue this quarter");
      await shot("5-search-opened");
      await page.keyboard.press("Escape");
    }
  });
}

// Phase 9: objectives saved from Mission Control in Atlas Compass (Overview step, Objectives tab).
for (const [width, height] of [[1512, 1100], [390, 844]] as const) {
  test(`Saved objectives in Compass ${width}`, async ({ page }) => {
    test.setTimeout(240_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    await page.route("**/api/**", (route) => route.fulfill({ status: 404, json: { message: "Not in this check." } }));
    const row = (code: string, title: string, status: string, target: string | null) => ({ id: code, code, title, description: null, status, target_date: target, target_value: null, baseline_value: null, budget_limit_usd: null, owner_confirmed_at: status === "proposed" ? null : "2026-12-05T15:00:00Z", archived_at: null, version: 1, updated_at: "2026-12-05T15:00:00Z" });
    await page.route("**/api/data/strategy", (route) =>
      route.fulfill({ json: { goals: [], measurements: [], approvals: [], decisions: [], objectives: [row("OBJ-002", "Validate a new Benjaire product idea", "proposed", null), row("OBJ-001", "Grow Benjaire revenue this quarter", "active", "2027-03-31")] } }),
    );
    await openAtlas(page, { time: TIME });
    await goTo(page, "Compass");
    await settle(page, 3);
    await expect(page.getByText("Confirm objectives saved from Mission Control")).toBeVisible();
    await page.screenshot({ path: join(OUT, `${width}-6-compass-overview.png`) });
    await page.getByRole("tab", { name: "Objectives" }).click();
    await settle(page, 2);
    const saved = page.getByRole("region", { name: "From Mission Control" });
    await saved.scrollIntoViewIfNeeded();
    await settle(page, 1);
    await page.screenshot({ path: join(OUT, `${width}-7-compass-saved.png`) });
  });
}
