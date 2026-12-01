import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";
import { sampleGithub } from "./propertiesFixtures";
import { NOW as GITHUB_NOW } from "./github";

// The Career Studio tab with a run record the real engine made from its synthetic fixtures
// (ops/career-studio/fixtures: a made-up person and made-up jobs), saved as career-studio.run.json.
// The workflow is a draft. NO_RUN=1 shows the tab before any run. Screenshots go to SHOT_DIR when set;
// BEFORE=1 captures the Mission section as it was (no Career Studio tab).
const out = process.env.SHOT_DIR ?? "";
const RUN = readFileSync(new URL("./career-studio.run.json", import.meta.url), "utf8");
const runId = (JSON.parse(RUN) as { runId: string }).runId;
const TIME = Date.parse("2026-11-29T15:30:00Z");
const OWNER = "career-opportunity-studio";
const at = "2026-11-29T15:00:00.000Z";
const FILES = [
  ["out_c1", "shortlist", "Career shortlist (ranked jobs)", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "not_required"],
  ["out_c2", "resume-reference", "Master resume reference (not tailored)", "application/pdf", "awaiting"],
  ["out_c3", "resume-reference-source", "Master resume reference source data", "application/json", "not_required"],
  ["out_c4", "job-records", "Career job records and scores", "application/json", "not_required"],
  ["out_c5", "run", "Career Studio run record", "application/json", "not_required"],
] as const;
const outputs = FILES.map(([id, key, title, mime, approval]) => ({
  id,
  outputKey: `${OWNER}:${key}`,
  versions: 1,
  updatedAt: at,
  latest: { version: 1, title, format: "report", mime, size: 4000, summary: null, agent: OWNER, task: "career-research", workflow: OWNER, execution: runId, runUrl: null, project: "portfolio-site", building: "knowledge-repository", via: "n8n", sourceUrl: null, checksum: null, storage: "saved", storageError: null, storageAttempts: 1, verifiedAt: at, approval, producedAt: at, createdAt: at, sample: false },
}));
const N8N = {
  state: "ok",
  instance: "https://khancam15.app.n8n.cloud",
  fetchedAt: "2026-11-29T15:29:00Z",
  window: 50,
  workflows: [{ id: "qVPpxAMI6BvKuJEh", name: "Career · Opportunity Research & Resume Studio", active: false, failures24h: 0, runs: process.env.NO_RUN ? [] : [{ id: "2001", status: "success", mode: "webhook", startedAt: "2026-11-29T14:59:40Z", stoppedAt: at }] }],
};

async function open(page: Page, width: number) {
  await page.setViewportSize({ width, height: width > 600 ? 1000 : 844 });
  await page.route("**/api/**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/api/n8n") return route.fulfill({ json: N8N });
    if (u.pathname === "/api/outputs") {
      const list = process.env.NO_RUN ? [] : outputs;
      return route.fulfill({ json: { configured: true, storageConnected: true, environment: "production", total: list.length, page: 1, pageSize: 20, outputs: list, facets: { agents: [OWNER], projects: ["portfolio-site"] } } });
    }
    if (u.pathname === "/api/outputs/out_c5/versions/1/file") return route.fulfill({ body: RUN, contentType: "application/json" });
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
  test(`Career Studio tab, ${label}`, async ({ page }) => {
    await open(page, width);
    if (process.env.BEFORE) return save(page, `before-${width}`);
    await page.locator(".section-tabs button", { hasText: "Career Studio" }).click();
    await settle(page, 3);
    const cs = page.locator(".cs");
    if (process.env.NO_RUN) {
      await expect(cs.locator(".cs-run .cc-pill")).toHaveText("Waiting for profile");
      await expect(cs.locator(".cs-stage-list li", { hasText: "No run yet" })).toHaveCount(7);
      await expect(cs.locator(".cs-jobs li")).toHaveCount(0);
      return save(page, `no-run-${width}`);
    }
    await expect(cs.locator(".cs-run .cc-pill")).toHaveText("Waiting for job selection");
    await expect(cs.locator(".cs-run")).toContainText("Draft in n8n");
    await expect(cs.locator(".cs-jobs > li")).toHaveCount(JSON.parse(RUN).shortlist.length);
    await expect(cs.locator(".cs-jobs > li").first()).toContainText("AI Automation Engineer");
    await expect(cs.locator(".cs-stage-list li", { hasText: "Choose a job" })).toContainText("Waiting for you");
    await expect(cs.locator(".cc-files li", { hasText: "Master resume reference" })).toContainText("Awaiting your review");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await save(page, `after-${width}`);
  });
}
