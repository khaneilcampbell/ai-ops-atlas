import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";
import { LIFE_STRATEGY_SEEDS, VISION_CODE } from "../src/strategy/seeds";

// Compass > Life Vision with the Copy for Duet button, as the signed-in web page shows it. The
// strategy rows are made-up sample wording served in place of /api/data/strategy, never Khaneil's.
// Screenshots go to visual/out/compass-duet/ (not baselines).
const OUT = process.env.DUET_SHOTS ?? join(import.meta.dirname, "out", "compass-duet");
const at = "2026-12-14T15:00:00Z";
const goals = LIFE_STRATEGY_SEEDS.filter((s) => s.code === VISION_CODE || s.level === "annual").map((s, i) => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, code: s.code, status: "active", target_date: null, target_value: null, baseline_value: null, budget_limit_usd: null, archived_at: null, version: 1, updated_at: at,
  ...(s.code === VISION_CODE
    ? { title: "Sample vision: a calm, independent life doing useful work", description: "Sample wording for this screenshot only.", success_criteria: null, owner_confirmed_at: at }
    : { title: `Sample objective ${i}`, description: `Sample wording ${i}.`, success_criteria: null, owner_confirmed_at: at }),
}));

for (const width of [1512, 390])
  test(`Compass Copy for Duet ${width}`, async ({ page, context }) => {
    test.setTimeout(240_000);
    mkdirSync(OUT, { recursive: true });
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.route("**/api/data/strategy", (r) => r.fulfill({ json: { goals, measurements: [], approvals: [], decisions: [] } }));
    await page.setViewportSize({ width, height: width > 600 ? 1000 : 844 });
    await openAtlas(page);
    await goTo(page, "Compass");
    await settle(page, 2);
    await page.locator(".ls-tabs button", { hasText: "Life Vision" }).click();
    await settle(page, 1);
    await page.screenshot({ path: `${OUT}/life-vision-${width}.png`, fullPage: true });
    const copy = page.getByRole("button", { name: "Copy for Duet" });
    if (!(await copy.count()) || (await copy.isDisabled())) return;
    await copy.scrollIntoViewIfNeeded();
    await copy.click();
    await page.locator(".ls-duet-preview summary").click();
    await settle(page, 1);
    await page.locator(".ls-duet").screenshot({ path: `${OUT}/copied-${width}.png` });
  });
