import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";
import { answer } from "./github";
import { openMacAtlas } from "./macBridge";
import type { Db } from "../server/data/db";
import { rosterFromFiles } from "../server/executive/roster";
import { workforceReport } from "../server/accountability/workforce";

// Proven by work at the top of Agents › Goals & performance (mockup A, Khaneil picked 2026-12-24). Nothing is
// hand-written: the real scorecard route runs on an in-memory PostgreSQL (PGlite) with every migration and
// no mission records, so every agent reads unverified at L0. WORKFORCE_SNAPSHOT=<file> serves a saved
// scorecard answer instead (a read of production, kept out of the repository) for pictures with real numbers.
// Screenshots go to visual/out/proven-by-work/. Run with: npx playwright test -c visual/proven-by-work.config.ts
const OUT = process.env.PROVEN_SHOTS ?? join(import.meta.dirname, "out", "proven-by-work");
const BEFORE = process.env.PROVEN_BEFORE === "1";

async function scorecard(): Promise<{ report: unknown; snapshot: boolean }> {
  if (process.env.WORKFORCE_SNAPSHOT) return { report: JSON.parse(readFileSync(process.env.WORKFORCE_SNAPSHOT, "utf8")), snapshot: true };
  const pg = new PGlite();
  const dirM = join(import.meta.dirname, "..", "db", "migrations");
  for (const f of readdirSync(dirM).filter((f) => /^\d{4}_.*(?<!\.down)\.sql$/.test(f)).sort()) await pg.exec(readFileSync(join(dirM, f), "utf8"));
  const db: Db = { query: async <T,>(text: string, params: unknown[] = []) => (await pg.query<T>(text, params)).rows, tx: async (fn) => fn(db) };
  const dir = join(import.meta.dirname, "..", "catalog");
  const files = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith(".yaml")).map((f) => [f, readFileSync(join(dir, f), "utf8")]));
  const report = await workforceReport(db, async () => rosterFromFiles(files));
  await pg.close();
  return { report, snapshot: false };
}

async function openGoals(page: Page) {
  await goTo(page, "Agents");
  await page.getByRole("tab", { name: "Goals & performance" }).or(page.getByRole("button", { name: "Goals & performance" })).first().click();
  await settle(page, 1);
}

async function check(page: Page, snapshot: boolean) {
  const card = page.getByRole("region", { name: "Proven by work" });
  await expect(card).toContainText("Finished missions proven");
  await expect(card).toContainText("Set higher than proven");
  if (!snapshot) await expect(card).toContainText("None yet");
  await card.locator("summary").click();
  await expect(card).toContainText("All 18 agents");
  if (!snapshot) await expect(card).toContainText("unverified");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  return card;
}

test.use({ deviceScaleFactor: 2 });

for (const width of [1512, 390]) {
  test(`Proven by work on the web page ${width}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height: 1800 });
    const { report, snapshot } = await scorecard();
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/api/missions/accountability/workforce") return route.fulfill({ status: 200, json: report });
      if (u.pathname.startsWith("/api/github")) {
        const body = answer(u.pathname.slice("/api/github".length) + u.search);
        return route.fulfill({ status: body == null ? 404 : 200, json: body ?? { message: "Not Found" } });
      }
      return route.fulfill({ status: 404, json: { message: "Not in this check." } });
    });
    await openAtlas(page);
    await openGoals(page);
    if (BEFORE) return void (await page.locator("main").screenshot({ path: join(OUT, `before-${width}.png`) }));
    const card = await check(page, snapshot);
    await card.screenshot({ path: join(OUT, `after-web-${width}.png`) });
  });

  // The Mac app reads the same answer with its website sync key (live_owner_read missions/accountability/workforce).
  test(`Proven by work in the Mac app ${width}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height: 1800 });
    const { report, snapshot } = await scorecard();
    await openMacAtlas(page, { "missions/accountability/workforce": report });
    await openGoals(page);
    if (BEFORE) return void (await page.locator("main").screenshot({ path: join(OUT, `before-mac-${width}.png`) }));
    const card = await check(page, snapshot);
    await card.screenshot({ path: join(OUT, `after-mac-${width}.png`) });
  });
}
