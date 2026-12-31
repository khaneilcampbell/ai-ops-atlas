import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";

// Service limits gauge tiles (layout B) with /api/data/limits answered by a stub of the real readings from
// 2026-12-31 (Cloudflare refused: token without Account Analytics), and the site unreachable.
// Screenshots go to visual/out/service-limits/ (not baselines). Set SL_OUT to put them elsewhere.
const OUT = process.env.SL_OUT ?? join(import.meta.dirname, "out", "service-limits");

const limits = {
  readAt: "2026-12-31T02:30:00Z",
  gemini: [
    { model: "gemini-3.5-flash-lite", used: 3, limit: 50, verified: false },
    { model: "gemini-3.8-flash", used: 20, limit: 20, verified: true },
  ],
  geminiResetsAt: "2026-12-31T08:00:00Z",
  n8n: { used: 1020, limit: 2500, estimate: true, detail: "~34 a day (last 7 days)", note: "plan size from n8n's Dec 14 notice" },
  oracle: { used: 324, limit: 952, detail: "disk 11.5 / 50.9 GB · CPU 0.6%" },
  cloudflare: { used: null, limit: 10_000_000, note: "The site's Cloudflare token needs Account Analytics Read" },
  github: { used: 212, limit: 5000, resetsAt: "2026-12-31T03:00:00Z" },
  database: { used: 24, limit: 500 },
};

async function open(page: Page, res: { status: number; json: unknown } | null) {
  if (res) await page.route("**/api/data/limits", (route) => route.fulfill(res));
  await openAtlas(page);
  await goTo(page, "API");
  await page.getByText(/^\s*Provider usage/).first().click();
  await settle(page);
  const card = page.getByRole("region", { name: "Service limits" });
  await card.scrollIntoViewIfNeeded();
  return card;
}

for (const [name, size] of [["desktop", { width: 1512, height: 982 }], ["iphone", { width: 390, height: 2600 }]] as const) {
  test(`Service limits, real readings, ${name}`, async ({ page }) => {
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize(size);
    const card = await open(page, { status: 200, json: limits });
    await expect(card.getByText("20 / 20 today")).toBeVisible();
    await expect(card.getByText("~1,020 / 2,500 a month")).toBeVisible();
    await expect(card.getByText("Memory 324 / 952 MB")).toBeVisible();
    await expect(card.getByText("The site's Cloudflare token needs Account Analytics Read")).toBeVisible();
    await expect(card.locator(".sl-tile").first()).toContainText("Gemini 3.8 Flash");
    await card.screenshot({ path: join(OUT, `after-${name}.png`) });
  });

  test(`Service limits, site unreachable, ${name}`, async ({ page }) => {
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize(size);
    const card = await open(page, { status: 503, json: { message: "The Atlas database isn't set up on the site yet." } });
    await expect(card.getByText("The Atlas database isn't set up on the site yet.")).toBeVisible();
    // Only Claude can still read live: it comes from the usage this device logs, not from the site.
    for (const title of ["Oracle Cloud worker", "n8n executions", "GitHub API", "Supabase database"]) await expect(card.locator(".sl-tile", { hasText: title }).locator(".sl-pill")).toHaveText("Not read");
    await card.screenshot({ path: join(OUT, `off-${name}.png`) });
  });
}
