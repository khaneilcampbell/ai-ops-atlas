import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";
import { answer, NOW } from "./github";

// Intel → Cloud (Khaneil, 2026-12-21) on the hosted page with GET /api/data/runtime stubbed: a running worker
// with its history, the same before migration 0026 (no history yet), and the site unreachable. Desktop and
// phone. Screenshots go to visual/out/cloud-tab/ (not baselines).
// Run with: npx playwright test -c visual/cloud-tab.config.ts
const OUT = process.env.CLOUD_SHOTS ?? join(import.meta.dirname, "out", "cloud-tab");
const ago = (m: number) => new Date(NOW - m * 60_000).toISOString();
const metrics = { cpu_pct: 0.4, load_1m: 0.02, uptime_s: 17_640, mem_used_mb: 331, mem_total_mb: 952, disk_used_gb: 11.4, disk_total_gb: 50.9, crew_runtime: 1, completed_jobs: 0 };
const top = Math.floor(NOW / 3_600_000) * 3_600_000;
const history = Array.from({ length: 24 }, (_, i) => {
  const cpu = i === 9 ? null : 0.3 + ((i * 7) % 5) / 10 + (i === 20 ? 6 : 0);
  return { hour: new Date(top - (23 - i) * 3_600_000).toISOString(), beats: cpu == null ? 0 : 12, cpuAvg: cpu, cpuMax: cpu == null ? null : cpu * 2, memPct: cpu == null ? null : 34.8 };
});
const job = (state: string, mission: string, agent: string, work: string, finishedMin: number, mem: number | null, error: string | null = null) => ({
  id: `${mission}-${state}`, state, agentId: agent, work, missionCode: mission, title: null, workerId: "atlas-cloud-runtime-01",
  createdAt: ago(finishedMin + 1), claimedAt: new Date(Date.parse(ago(finishedMin + 1)) + 28_000).toISOString(), finishedAt: ago(finishedMin), error, memUsedMb: mem,
});
const status = (withHistory: boolean) => ({
  configured: true,
  workers: [{ workerId: "atlas-cloud-runtime-01", state: "running", version: "atlas-runtime-worker/1", concurrency: 1, lastHeartbeatAt: ago(2), online: true, metrics }],
  jobs: { queued: 0, running: 0, reported24h: 1, failed24h: 0, expired24h: 0 },
  lastReportedAt: ago(30),
  lastReport: { missionCode: "ATLAS-016", title: "Repository health report", agentId: "repo-intelligence", at: ago(30) },
  detail: {
    history: withHistory ? history : null,
    idle: withHistory ? { days: 1, cpuP95: 1.4, memP95: 35.2 } : null,
    jobs: [
      job("reported", "ATLAS-016", "repo-intelligence", "engineering.repo_health", 30, 338),
      job("reported", "ATLAS-011", "benjaire-ops-monitor", "operations.cloud_review", 2_200, 316),
    ],
    agents: [
      { agentId: "repo-intelligence", at: ago(30), state: "reported" },
      { agentId: "benjaire-ops-monitor", at: ago(2_200), state: "reported" },
    ],
    spend: { monthUsd: 0.0061, byAgent: { "repo-intelligence": 0.0061 } },
    stop: { active: false },
  },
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
  await goTo(page, "Cloud");
  await settle(page, 2);
}

for (const [name, viewport] of [["desktop", { width: 1512, height: 900 }], ["phone", { width: 393, height: 852 }]] as const) {
  test.describe(name, () => {
    test.use({ viewport });

    test("running, with history, jobs, agents and safety", async ({ page }) => {
      mkdirSync(OUT, { recursive: true });
      await open(page, { status: 200, json: status(true) });
      const main = page.locator(".cloud-page");
      await expect(main).toContainText("Is it running?");
      await expect(main).toContainText("331 of 952 MB");
      await expect(main).toContainText("AI spend on cloud jobs");
      await expect(main).toContainText("$0.0061");
      await expect(main.locator(".cloud-chart > span")).toHaveCount(24);
      await expect(main).toContainText("Memory is above it");
      await expect(main.getByRole("table").nth(0)).toContainText("Repository health report");
      await expect(main).toContainText("inside Andre's job");
      await expect(main.locator(".cloud-dispatcher")).toContainText("Dispatched by Yusuf");
      await expect(main.locator(".cloud-dispatcher")).toContainText("no model calls");
      await expect(main.getByRole("button", { name: "Open in Library" })).toHaveCount(2);
      await expect(main).toContainText("Falls back to your Macs");
      await page.screenshot({ path: `${OUT}/${name}-cloud-top.png` });
      // The page scrolls inside the app frame: a tall window shows all of it in one picture.
      await page.setViewportSize({ width: viewport.width, height: name === "phone" ? 4600 : 1700 });
      await settle(page, 1);
      await page.screenshot({ path: `${OUT}/${name}-cloud.png` });
    });

    test("before 0026: says the history isn't kept yet", async ({ page }) => {
      await open(page, { status: 200, json: status(false) });
      await expect(page.locator(".cloud-page")).toContainText("doesn't keep heartbeat history yet");
      await page.screenshot({ path: `${OUT}/${name}-no-history.png` });
    });

    test("site not reachable", async ({ page }) => {
      await open(page, { status: 503, json: { message: "The Atlas database isn't set up on the site yet." } });
      await expect(page.locator(".cloud-page")).toContainText("database isn't set up");
      await page.screenshot({ path: `${OUT}/${name}-off.png` });
    });
  });
}
