import { test, expect, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { openAtlas, settle, waitForScene, selectBuilding } from "./atlas";

/**
 * Atlas Intelligence Core (Phase 1): the status ring at the foot of the Command Center's funnel atrium, the
 * Intelligence Core chip in the interior header, and the dashboard it opens, at desktop and iPhone width.
 * BEFORE=1 takes only the interior shots (for main, which has no chip or dashboard).
 *
 * Run: CORE_SHOTS=1 SHOT_DIR=... npx playwright test -c visual/local-chromium.config.ts intelligence-core
 */
const out = process.env.SHOT_DIR ?? "artifacts/intelligence-core";
test.use({ actionTimeout: 30_000 });
test.skip(!process.env.CORE_SHOTS, "Screenshots on request only (CORE_SHOTS=1).");

async function intoGround(page: Page) {
  await selectBuilding(page, "Atlas Command Center");
  await settle(page, 3);
  await page.getByRole("button", { name: "Enter building", exact: true }).click();
  await page.clock.runFor(1200);
  await settle(page, 4);
  await waitForScene(page);
  const nav = page.getByRole("navigation", { name: "Choose Atlas Command Center floor" });
  await expect(nav).toBeVisible();
  return nav;
}

// Screenshot fixtures (Phase 3): two Task Center tasks waiting for dispatch. Never shipped data.
const fixtureTask = (id: string, title: string, over: Record<string, unknown> = {}) => ({
  id, title, description: "Screenshot fixture", status: "queued", priority: "high", source: "manual", dependencyIds: [], requiresApproval: false,
  createdAt: "2026-11-30T20:00:00Z", updatedAt: "2026-11-30T20:00:00Z", rev: 1, createdBy: { kind: "person", id: "khaneil", name: "Khaneil" },
  categories: [], maxAttempts: 3, attempts: [], approvals: [], artifacts: [], usage: [], events: [], eventsTrimmed: 0, ...over,
});
const FIXTURE_TASKS = {
  version: 1,
  tasks: [
    fixtureTask("fixture-1", "Fixture: triage the failing CI tests on the Atlas pull request"),
    fixtureTask("fixture-2", "Fixture: check repository health after the dependency update", { status: "failed", agentId: "repo-intelligence", agentName: "Repository Intelligence", error: "Screenshot fixture failure" }),
  ],
};

for (const [w, h] of [[1512, 900], [390, 844]] as const)
  test(`Intelligence Core at ${w}`, async ({ page }) => {
    test.setTimeout(600_000);
    mkdirSync(out, { recursive: true });
    await page.setViewportSize({ width: w, height: h });
    await openAtlas(page, { light: "day", storage: process.env.BEFORE ? {} : { tasks: FIXTURE_TASKS } });
    const nav = await intoGround(page);
    await page.screenshot({ path: `${out}/${w}-1-all-floors.png` });
    await nav.getByRole("button", { name: "Ground", exact: true }).click();
    await settle(page, 3);
    await waitForScene(page);
    await page.screenshot({ path: `${out}/${w}-2-ground.png` });
    if (process.env.BEFORE) return;
    await page.getByRole("button", { name: /Open Intelligence Core/ }).click();
    await settle(page, 2);
    const panel = page.getByRole("dialog", { name: "Atlas Intelligence Core" });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("region", { name: "Sources" })).toBeVisible();
    await page.screenshot({ path: `${out}/${w}-3-dashboard.png` });
    await panel.getByRole("region", { name: "Sources" }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${out}/${w}-4-dashboard-sources.png` });
    // Phase 2: Executive Intelligence answers a question and drafts a mission.
    const exec = panel.getByRole("region", { name: "Executive Intelligence" });
    await exec.getByRole("button", { name: "Investigate failed workflows." }).click();
    await exec.getByRole("button", { name: "Find opportunities for Benjaire." }).click();
    await settle(page, 1);
    await exec.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${out}/${w}-5-executive.png` });
    await exec.getByRole("article").nth(1).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${out}/${w}-6-executive-answer.png` });
      // Phase 3: Agent Dispatch recommends agents for waiting tasks and previews a team.
    const disp = panel.getByRole("region", { name: "Agent Dispatch" });
    await disp.getByRole("textbox", { name: "Work to dispatch" }).fill("Review and verify the CI workflow repair");
    await disp.getByRole("checkbox").check();
    await disp.getByRole("button", { name: "Recommend" }).click();
    await settle(page, 1);
    await disp.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${out}/${w}-7-dispatch.png` });
    await disp.getByRole("article").nth(1).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${out}/${w}-8-dispatch-tasks.png` });
      // Phase 4: Organizational Knowledge searches memory and outputs, with each source's state.
    const know = panel.getByRole("region", { name: "Organizational Knowledge" });
    await know.getByRole("textbox", { name: "Search organizational knowledge" }).fill("approval before publishing or deployment");
    await know.getByRole("button", { name: "Search" }).click();
    await settle(page, 2);
    await know.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${out}/${w}-9-knowledge.png` });
      // Phase 6: Strategy Meetings shows a meeting's setup and the Strategy Center's real state.
    const meet = panel.getByRole("region", { name: "Strategy Meetings" });
    await meet.getByRole("combobox", { name: "Meeting type" }).selectOption("engineering");
    await settle(page, 1);
    await meet.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${out}/${w}-10-meetings.png` });
    // Phase 7: Scenario Planning compares six strategies with every figure labelled.
    const scn = panel.getByRole("region", { name: "Scenario Planning" });
    await scn.scrollIntoViewIfNeeded();
    await settle(page, 1);
    await page.screenshot({ path: `${out}/${w}-11-scenarios.png` });
    await scn.getByRole("row", { name: /Low-cost/ }).click();
    await scn.getByRole("article").scrollIntoViewIfNeeded();
    await settle(page, 1);
    await page.screenshot({ path: `${out}/${w}-12-scenario-detail.png` });
  });
