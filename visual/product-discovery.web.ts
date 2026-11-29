import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";

// The Benjaire Product Discovery mission in the Command Center, in two honest states:
//  - "draft": the workflow has never run, so every step says No run yet and the review is locked;
//  - "sample": a run record, brief and source log built by ops/product-discovery/engine.cjs from
//    the site-source fixture (not a real run), to check how a finished run reads.
// Screenshots go to SHOT_DIR when set; BEFORE=1 captures the Command Center as it was.
const require = createRequire(import.meta.url);
const E = require("../ops/product-discovery/engine.cjs");
const { answers } = require("../ops/product-discovery/fixtures/site.cjs");
const out = process.env.SHOT_DIR ?? "";
const TIME = Date.parse("2026-11-29T16:00:00Z");
const OWNER = "benjaire-product-lab";

const result = E.runDiscovery(answers());
const bodies: { file: string; body: { artifacts: { outputKey: string; title: string; mime: string; text: string; requiresApproval: boolean }[] } }[] = E.libraryBodies(result, { execution: "sample", nowMs: TIME });
const at = "2026-11-29T15:00:00.000Z";
const outputs = bodies.map(({ file, body }) => {
  const a = body.artifacts[0];
  return { id: `out_${file}`, outputKey: a.outputKey, versions: 1, updatedAt: at, latest: { version: 1, title: a.title, format: "report", mime: a.mime, size: a.text.length, summary: null, agent: OWNER, task: "product-discovery", workflow: "benjaire-product-discovery", execution: `n8n-sample-${file}`, runUrl: null, project: "benjaire-com", building: null, via: "n8n", sourceUrl: null, checksum: null, storage: "saved", storageError: null, storageAttempts: 1, verifiedAt: at, approval: a.requiresApproval ? "awaiting" : "not_required", producedAt: at, createdAt: at, sample: false } };
});
const N8N = { state: "ok", instance: "https://khancam15.app.n8n.cloud", fetchedAt: "2026-11-29T15:59:00Z", window: 50, workflows: [{ id: "Zkzfy1DfHeExIJ97", name: "Benjaire · Product Discovery", active: false, runs: [], failures24h: 0 }] };

async function open(page: Page, width: number, withRun: boolean) {
  await page.setViewportSize({ width, height: width > 600 ? 1000 : 844 });
  await page.route("**/api/**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/api/n8n") return route.fulfill({ json: N8N });
    if (u.pathname === "/api/outputs") {
      const list = withRun ? outputs : [];
      return route.fulfill({ json: { configured: true, storageConnected: true, environment: "production", total: list.length, page: 1, pageSize: 20, outputs: list, facets: { agents: [OWNER], projects: ["benjaire-com"] } } });
    }
    const file = u.pathname.match(/^\/api\/outputs\/out_(\w+)\/versions\/1\/file$/);
    if (file && withRun) {
      const b = bodies.find((x) => x.file === file[1]);
      if (b) return route.fulfill({ body: b.body.artifacts[0].text, contentType: b.body.artifacts[0].mime });
    }
    return route.fulfill({ status: 404, json: { message: "Not in this check." } });
  });
  await openAtlas(page, { time: TIME });
  await settle(page, 4);
  await goTo(page, "Mission");
  await settle(page, 1);
  await page.locator(".section-tabs button", { hasText: "Command Center" }).click();
  await settle(page, 2);
}
const save = async (page: Page, name: string) => {
  if (!out) return;
  mkdirSync(out, { recursive: true });
  await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
};
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

for (const [label, width] of [["desktop", 1512], ["phone", 390]] as const) {
  test(`Product Discovery before any run, ${label}`, async ({ page }) => {
    await open(page, width, false);
    if (process.env.BEFORE) return save(page, `before-${width}`);
    await page.locator(".cc-mission-tabs button", { hasText: "Product Discovery" }).click();
    await settle(page, 2);
    const pd = page.locator(".pd");
    await expect(pd.locator(".cc-pill").first()).toHaveText("Draft · no run yet");
    await expect(pd.locator(".cc-member")).toHaveCount(1);
    await expect(pd.locator(".cc-member")).toContainText("Benjaire Product Discovery Agent");
    await expect(pd.locator(".pd-step")).toHaveCount(7);
    await expect(pd.locator(".pd-step .cc-step-state", { hasText: "No run yet" })).toHaveCount(7);
    await expect(pd.locator(".pd-review")).toContainText("Locked: no brief yet");
    await expect(pd.locator(".pd-review button")).toHaveCount(0);
    await expect(pd.locator(".pd-sources")).toContainText("No sources yet");
    expect(await noSideScroll(page)).toBe(true);
    await save(page, `draft-${width}`);
    await pd.locator(".pd-review").scrollIntoViewIfNeeded();
    await settle(page, 1);
    await save(page, `draft-${width}-review`);
  });

  test(`Product Discovery with a sample run awaiting review, ${label}`, async ({ page }) => {
    test.skip(!!process.env.BEFORE);
    await open(page, width, true);
    await page.locator(".cc-mission-tabs button", { hasText: "Product Discovery" }).click();
    await settle(page, 3);
    const pd = page.locator(".pd");
    await expect(pd.locator(".cc-pill").first()).toHaveText("Awaiting your review");
    await expect(pd.locator(".pd-step.st-done")).toHaveCount(5);
    await expect(pd.locator(".pd-step.st-waiting")).toHaveCount(1);
    await expect(pd.locator(".pd-sources li")).toHaveCount(4);
    await expect(pd.locator(".cc-files li", { hasText: "Product Opportunity Brief" })).toContainText("Awaiting your OK");
    await expect(pd.locator(".pd-review")).toContainText("Brief ready for your review");
    await pd.locator(".pd-step", { hasText: "Score opportunities" }).click();
    await expect(pd.locator(".pd-detail")).toContainText("not proof of demand");
    expect(await noSideScroll(page)).toBe(true);
    await save(page, `sample-${width}`);
    for (const part of width < 600 ? ["pd-detail", "pd-review", "pd-sources"] : ["pd-review"]) {
      await pd.locator(`.${part}`).scrollIntoViewIfNeeded();
      await settle(page, 1);
      await save(page, `sample-${width}-${part.slice(3)}`);
    }
  });
}
