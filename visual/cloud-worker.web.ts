import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { openAtlas, selectBuilding, settle, waitForScene } from "./atlas";
import { answer, NOW } from "./github";

// The Oracle Cloud worker card (Infrastructure Control Tower module, in Security & Infrastructure
// Center), as the hosted page shows it with GET /api/data/runtime stubbed: running, gone quiet, and not
// reachable. Desktop and phone. Screenshots go to visual/out/cloud-worker/ (not baselines).
// Run with: npx playwright test -c visual/cloud-worker.config.ts
const OUT = process.env.CLOUD_SHOTS ?? join(import.meta.dirname, "out", "cloud-worker");
const ago = (m: number) => new Date(NOW - m * 60_000).toISOString();
const metrics = { cpu_pct: 0.13, load_1m: 0.05, uptime_s: 34_501, mem_used_mb: 324.34, mem_total_mb: 952.12, disk_used_gb: 9.43, disk_total_gb: 48.4, crew_runtime: 1, completed_jobs: 1 };
const status = (online: boolean) => ({
  configured: true,
  workers: [{ workerId: "atlas-cloud-runtime-01", state: "running", version: "atlas-runtime-worker/1", concurrency: 1, lastHeartbeatAt: ago(online ? 2 : 95), online, metrics }],
  jobs: { queued: 0, running: 0, reported24h: 1, failed24h: 0, expired24h: 0 },
  lastReportedAt: ago(540),
  lastReport: { missionCode: "ATLAS-011", title: "Cloud readiness review", agentId: "benjaire-ops-monitor", at: ago(540) },
});

async function open(page: Page, runtime: { status: number; json: unknown }) {
  await page.route("**/api/**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/api/data/runtime") return route.fulfill(runtime);
    if (u.pathname.startsWith("/api/github")) {
      const body = answer(u.pathname.slice("/api/github".length) + u.search);
      return route.fulfill({ status: body == null ? 404 : 200, json: body ?? { message: "Not Found" } });
    }
    return route.fulfill({ status: 404, json: { message: "Not in this check." } });
  });
  await openAtlas(page);
  await waitForScene(page);
  await settle(page, 2);
  await selectBuilding(page, "Security & Infrastructure Center");
  const card = page.getByRole("group", { name: "Cloud worker" });
  await card.scrollIntoViewIfNeeded();
  await settle(page, 2);
  return card;
}

for (const [name, viewport] of [["desktop", { width: 1512, height: 900 }], ["phone", { width: 393, height: 852 }]] as const) {
  test.describe(name, () => {
    test.use({ viewport });

    test("running: three answers, vitals, last report", async ({ page }) => {
      mkdirSync(OUT, { recursive: true });
      const card = await open(page, { status: 200, json: status(true) });
      await expect(card.locator("summary").first()).toContainText("Running");
      await expect(card).toContainText("1 job in 24 h");
      await expect(card).toContainText("324 of 952 MB");
      await card.getByText("Details", { exact: true }).click();
      await expect(card).toContainText("ATLAS-011 · Cloud readiness review");
      await settle(page, 1);
      await card.screenshot({ path: `${OUT}/${name}-running.png` });
      await page.screenshot({ path: `${OUT}/${name}-running-page.png` });
    });

    test("quiet worker is never shown as running", async ({ page }) => {
      const card = await open(page, { status: 200, json: status(false) });
      await expect(card.locator("summary").first()).toContainText("No recent heartbeat");
      await expect(card).toContainText("nothing moves to your Macs");
      await card.screenshot({ path: `${OUT}/${name}-quiet.png` });
    });

    test("site not reachable", async ({ page }) => {
      const card = await open(page, { status: 503, json: { message: "The Atlas database isn't set up on the site yet." } });
      await expect(card.locator("summary").first()).toContainText("Not connected");
      await card.screenshot({ path: `${OUT}/${name}-off.png` });
    });
  });
}
