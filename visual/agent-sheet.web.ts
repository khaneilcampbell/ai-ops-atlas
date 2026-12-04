import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";
import { answer } from "./github";
import { parseSnapshot } from "../src/registry/sheet";

// Agents > Sheet as the hosted page shows it, with the site's /api/registry/sheet answer stubbed from
// the synthetic fixture (or SHEET_JSON, a local batchGet export, for previews): a copy, a row opened,
// a filter, and the "no copy yet" state. Screenshots go to visual/out/agent-sheet/ (not baselines).
// Run with: npx playwright test -c visual/agent-sheet.config.ts
const OUT = process.env.SHEET_SHOTS ?? join(import.meta.dirname, "out", "agent-sheet");
const source = process.env.SHEET_JSON ?? join(import.meta.dirname, "..", "src", "registry", "fixtures", "registrySheet.json");
const snapshot = parseSnapshot(JSON.parse(readFileSync(source, "utf8")))!;

async function open(page: Page, body: unknown) {
  await page.route("**/api/**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/api/registry/sheet") return route.fulfill({ status: 200, json: body });
    if (u.pathname.startsWith("/api/github")) {
      const b = answer(u.pathname.slice("/api/github".length) + u.search);
      return route.fulfill({ status: b == null ? 404 : 200, json: b ?? { message: "Not Found" } });
    }
    return route.fulfill({ status: 404, json: { message: "Not in this check." } });
  });
  await openAtlas(page, { storage: { "registry-prefs-agents": { sub: "sheet" } } });
  await goTo(page, "Agents");
  await page.getByRole("tab", { name: "Sheet", exact: true }).click();
  await settle(page, 2);
}

for (const [label, width, height] of [["desktop", 1512, 945], ["iphone", 390, 844]] as const) {
  test(`sheet ${label}`, async ({ page }) => {
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    await open(page, { configured: true, snapshot: { ...snapshot, receivedAt: snapshot.sentAt } });
    await expect(page.locator(".sheet-grid")).toBeVisible();
    await expect(page.getByRole("tab", { name: /^Registry/ })).toHaveAttribute("aria-selected", "true");
    await page.screenshot({ path: join(OUT, `${label}-registry.png`), fullPage: true });
    await page.locator(".sheet-grid tbody tr").first().click();
    await expect(page.getByRole("complementary", { name: "Row details" })).toBeVisible();
    await page.screenshot({ path: join(OUT, `${label}-row.png`), fullPage: true });
    await page.getByRole("button", { name: "Close" }).click();
    const tabs = page.getByRole("tablist", { name: "Sheet tabs" }).getByRole("tab");
    await tabs.nth(1).click();
    await settle(page, 1);
    await page.screenshot({ path: join(OUT, `${label}-second-tab.png`), fullPage: true });
  });
}

test("sheet with no copy yet", async ({ page }) => {
  mkdirSync(OUT, { recursive: true });
  await page.setViewportSize({ width: 1512, height: 945 });
  await open(page, { configured: true, snapshot: null });
  await expect(page.getByText("No sheet copy in Atlas yet")).toBeVisible();
  await page.screenshot({ path: join(OUT, "desktop-empty.png") });
});
