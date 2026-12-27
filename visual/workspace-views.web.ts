import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";

// Workspace views (design v2, Dec 21): Settings → Atlas Studio → Views. Picking Executive lists
// Compass, Agents, Tasks, Auto, Projects and Settings; every other section stays under All (the More
// sheet on iPhone). Screenshots go to visual/out/views/. Run: npx playwright test -c visual/workspace-views.config.ts
const OUT = process.env.VIEWS_SHOTS ?? join(import.meta.dirname, "out", "views");
const labels = (page: import("@playwright/test").Page) => page.locator("nav.sidebar .nav-item span").allTextContents();

test("views desktop", async ({ page }) => {
  test.setTimeout(180_000);
  mkdirSync(OUT, { recursive: true });
  await page.setViewportSize({ width: 1512, height: 945 });
  await openAtlas(page);
  expect(await labels(page)).toEqual(["Projects", "Compass", "Agents", "Auto", "Tasks", "Intel", "Grid", "Settings"]);
  await goTo(page, "Settings");
  await page.locator(".section-tabs button", { hasText: "Atlas Studio" }).click();
  await settle(page, 2);
  const card = page.locator(".views-card");
  await expect(card.locator('[data-view="classic"]')).toContainText("In use");
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(OUT, "desktop-studio-views.png") });

  await card.getByRole("button", { name: "Use the Executive view" }).click();
  await settle(page, 2);
  expect(await labels(page)).toEqual(["Compass", "Agents", "Tasks", "Auto", "Projects", "All", "Settings"]);
  await expect(page.locator(".view-switch button[aria-pressed=true], .view-switch .on").first()).toContainText("Mission Control");
  await page.screenshot({ path: join(OUT, "desktop-executive.png") });

  await page.getByRole("button", { name: "All sections" }).click();
  await settle(page, 1);
  const all = page.getByRole("dialog", { name: "All sections" });
  await expect(all).toContainText("Grid");
  await expect(all).toContainText("Intel");
  await page.screenshot({ path: join(OUT, "desktop-all.png") });
  await all.locator(".all-list button", { hasText: "Grid" }).click();
  await settle(page, 2);
  await expect(page.locator("nav.sidebar .nav-item.active")).toContainText("All");

  // Back to Classic from the All sheet: today's sidebar again.
  await page.getByRole("button", { name: "All sections" }).click();
  await page.getByRole("group", { name: "View" }).getByRole("button", { name: "Classic" }).click();
  await settle(page, 2);
  expect(await labels(page)).toEqual(["Projects", "Compass", "Agents", "Auto", "Tasks", "Intel", "Grid", "Settings"]);
});

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("views iphone", async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await openAtlas(page);
    await goTo(page, "Settings");
    await page.locator(".section-tabs button", { hasText: "Atlas Studio" }).click();
    await settle(page, 2);
    await page.locator(".views-card").scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(OUT, "iphone-studio-views.png") });
    // Use opens the view's first page (Operator: Tasks).
    await page.locator(".views-card").getByRole("button", { name: "Use the Operator view" }).click();
    await settle(page, 2);
    await expect(page.getByRole("button", { name: "More sections" })).toContainText("Tasks");
    await page.getByRole("button", { name: "More sections" }).click();
    await settle(page, 1);
    const more = page.locator(".more-list");
    for (const s of ["Tasks", "Auto", "Projects", "Compass", "Grid", "Business", "Settings"]) await expect(more).toContainText(s);
    await page.screenshot({ path: join(OUT, "iphone-more.png") });
  });
});
