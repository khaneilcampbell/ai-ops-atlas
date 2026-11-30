import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";
import { sampleGithub } from "./propertiesFixtures";
import { NOW as GITHUB_NOW } from "./github";

// The Command Center mission, from the first real run of the Atlas System Health Check (n8n
// execution 1125, 2026-11-29): its run record is mission-command-center.run.json, unchanged. The
// workflow is still a draft, so the mission says Draft. Screenshots go to SHOT_DIR when set;
// BEFORE=1 captures the Mission section as it was (no Command Center tab).
const out = process.env.SHOT_DIR ?? "";
const RUN = readFileSync(new URL("./mission-command-center.run.json", import.meta.url), "utf8");
const TIME = Date.parse("2026-11-29T08:15:00Z");
const OWNER = "atlas-health-monitor";
const FILES = [
  ["out_e14214be6736ec0d957c", "system-health-report", "System Health Report", "application/pdf", "not_required"],
  ["out_d0a38c22eaca8e59c74c", "system-health-issue-log", "System Health Issue Log", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "not_required"],
  ["out_f7a68bc1ca904627bb77", "system-health-fixes", "Applied Fixes Summary", "text/markdown", "awaiting"],
  ["out_a484d5b15187563c9518", "system-health-recommendations", "Optimization Recommendations", "text/markdown", "not_required"],
  ["out_f9f9f00d6b775b1575f0", "system-health-next-steps", "Next Steps (Action Plan)", "text/markdown", "not_required"],
  ["out_1463a5fc84974f85a740", "system-health-run", "System Health Check run", "application/json", "not_required"],
] as const;
const at = "2026-11-29T06:11:57.465Z";
const outputs = FILES.map(([id, key, title, mime, approval]) => ({
  id,
  outputKey: `${OWNER}:${key}`,
  versions: 1,
  updatedAt: at,
  latest: { version: 1, title, format: "report", mime, size: 4000, summary: null, agent: OWNER, task: "system-health-check", workflow: "atlas-system-health-check", execution: `n8n-1125-${key}`, runUrl: null, project: "ai-ops-atlas", building: null, via: "n8n", sourceUrl: null, checksum: null, storage: "saved", storageError: null, storageAttempts: 1, verifiedAt: at, approval, producedAt: at, createdAt: at, sample: false },
}));
const N8N = {
  state: "ok",
  instance: "https://khancam15.app.n8n.cloud",
  fetchedAt: "2026-11-29T08:14:00Z",
  window: 50,
  workflows: [{ id: "dNjG5zzqCdRsxTbM", name: "Atlas · System Health Check", active: false, failures24h: 0, runs: [{ id: "1125", status: "success", mode: "manual", startedAt: "2026-11-29T06:11:46.175Z", stoppedAt: "2026-11-29T06:11:58.889Z" }] }],
};
const check = (id: string, label: string, state: string, detail: string) => ({ id, label, state, detail, checkedAt: "2026-11-29T08:14:00Z" });
const HEALTH = {
  overall: "degraded",
  checkedAt: "2026-11-29T08:14:00Z",
  credentials: [],
  metrics: { workflowSuccessRate: null, workflowFailures24h: null, runningExecutions: null, lastAgentRunAt: null },
  checks: [check("database", "Live database (D1)", "healthy", "Answered in 14 ms."), check("github-api", "GitHub API (site token)", "healthy", "Read token works."), check("n8n", "n8n workflows", "healthy", "29 workflows read.")],
};

async function open(page: Page, width: number) {
  await page.setViewportSize({ width, height: width > 600 ? 1000 : 844 });
  await page.route("**/api/**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/api/n8n") return route.fulfill({ json: N8N });
    if (u.pathname === "/api/health") return route.fulfill({ json: HEALTH });
    if (u.pathname === "/api/outputs") return route.fulfill({ json: { configured: true, storageConnected: true, environment: "production", total: outputs.length, page: 1, pageSize: 20, outputs, facets: { agents: [OWNER], projects: ["ai-ops-atlas"] } } });
    if (u.pathname === "/api/outputs/out_1463a5fc84974f85a740/versions/1/file") return route.fulfill({ body: RUN, contentType: "application/json" });
    if (u.pathname.startsWith("/api/github")) {
      const body = sampleGithub(u.pathname.slice("/api/github".length) + u.search, GITHUB_NOW);
      return route.fulfill({ status: body == null ? 404 : 200, json: body ?? { message: "Not Found" } });
    }
    return route.fulfill({ status: 404, json: { message: "Not in this check." } });
  });
  await openAtlas(page, { time: TIME });
  await settle(page, 4);
  await goTo(page, "Mission");
  await settle(page, 2);
}
const save = async (page: Page, name: string) => {
  if (!out) return;
  mkdirSync(out, { recursive: true });
  await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
};

for (const [label, width] of [["desktop", 1512], ["phone", 390]] as const) {
  test(`Command Center mission from the first real run, ${label}`, async ({ page }) => {
    await open(page, width);
    if (process.env.BEFORE) return save(page, `before-${width}`);
    await page.locator(".section-tabs button", { hasText: "Command Center" }).click();
    await settle(page, 3);
    const cc = page.locator(".cc");
    await expect(cc.locator(".cc-pill")).toHaveText("Draft");
    await expect(cc.locator(".cc-member")).toHaveCount(4);
    await expect(cc.locator(".cc-step.st-done")).toHaveCount(6);
    await expect(cc.locator(".cc-progress-label")).toContainText("100% complete");
    await expect(cc.locator(".cc-files li", { hasText: "Applied Fixes Summary" })).toContainText("Awaiting your OK");
    await expect(cc.locator(".cc-integrations li", { hasText: "Slack" })).toContainText("Not connected");
    await expect(cc.locator(".cc-integrations li", { hasText: "n8n" })).toContainText("Live");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await save(page, `after-${width}`);
    if (width < 600) {
      await cc.locator(".cc-flow").scrollIntoViewIfNeeded();
      await settle(page, 1);
      await save(page, `after-${width}-workflow`);
      await cc.locator(".cc-outputs").scrollIntoViewIfNeeded();
      await settle(page, 1);
      await save(page, `after-${width}-outputs`);
    }
  });
}
