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

// Phase 8 screenshot fixture: device evaluations before and after an applied change, all labelled fixture.
const fixtureEval = (i: number, score: number, outputValid: number) => ({
  id: `eval_fixture-${i}_1`, key: `fixture-${i}:1`, taskId: `fixture-${i}`, attempt: 1, agentId: "repo-intelligence", promptVersion: "fixture", model: "Fixture", taskType: "Fixture",
  at: new Date(Date.parse(i < 6 ? "2026-11-10T00:00:00Z" : "2026-11-15T00:00:00Z") + i * 86_400_000).toISOString(),
  metrics: { completion: 1, outputValid, evidence: 1, toolSelection: 1, policy: 1, reliability: 1, estimatedUsd: 0.02, billedUsd: 0, tokens: 0, latencyMs: 60_000 }, score, flags: ["Screenshot fixture"],
});
const FIXTURE_INTEL = {
  version: 1, rev: 1, memory: [], decisions: [], contexts: [], audit: [], feedback: [],
  evaluations: [...[62, 60, 58, 61, 59, 60].map((s, i) => fixtureEval(i, s, 0.5)), ...[78, 80, 82, 79, 81, 80].map((s, i) => fixtureEval(i + 6, s, 1))],
  proposals: [
    { id: "prop_fixture", agentId: "repo-intelligence", kind: "validation", title: "Fixture: restate the output schema", change: "Screenshot fixture", rationale: "Fixture: schema failures before the change.", evidenceIds: ["eval_fixture-0_1"], proposedBy: { kind: "system", id: "atlas", name: "Atlas" }, createdAt: "2026-11-19T00:00:00Z", state: "applied", version: 2 },
  ],
  versions: [{ id: "ver_fixture", agentId: "repo-intelligence", kind: "validation", version: 2, proposalId: "prop_fixture", change: "Screenshot fixture", appliedBy: "Khaneil", at: "2026-11-20T00:00:00Z", appliedIn: "fixture" }],
};

for (const [w, h] of [[1512, 900], [390, 844]] as const)
  test(`Intelligence Core at ${w}`, async ({ page }) => {
    test.setTimeout(600_000);
    mkdirSync(out, { recursive: true });
    await page.setViewportSize({ width: w, height: h });
    await openAtlas(page, { light: "day", storage: process.env.BEFORE ? {} : { tasks: FIXTURE_TASKS, "agent-intel": FIXTURE_INTEL } });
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
    // Phase 8: Organizational Learning shows the loop, scores, a measured change and the periodic review.
    const learn = panel.getByRole("region", { name: "Organizational Learning" });
    await learn.scrollIntoViewIfNeeded();
    await settle(page, 1);
    await page.screenshot({ path: `${out}/${w}-13-learning.png` });
    await learn.getByRole("button", { name: "Prepare review" }).click();
    await learn.getByRole("definition").first().scrollIntoViewIfNeeded();
    await settle(page, 1);
    await page.screenshot({ path: `${out}/${w}-14-learning-review.png` });
    // Phase 9: City Operations lists the registered buildings, telemetry coverage and incidents.
    const city = panel.getByRole("region", { name: "City Operations" });
    await city.scrollIntoViewIfNeeded();
    await settle(page, 1);
    await page.screenshot({ path: `${out}/${w}-15-city.png` });
    await city.getByRole("list", { name: "Infrastructure telemetry" }).scrollIntoViewIfNeeded();
    await settle(page, 1);
    await page.screenshot({ path: `${out}/${w}-16-city-telemetry.png` });
  });

// Phase 5, smart building: the Command Center's room labels carry the Core's line, and the Strategy
// Center's presentation wall has a Meeting tab. Nothing here is a fixture: with no meeting read, the
// wall says so.
for (const [w, h] of [[1512, 900], [390, 844]] as const)
  test(`Phase 5 smart building at ${w}`, async ({ page }) => {
    test.setTimeout(900_000);
    mkdirSync(out, { recursive: true });
    await page.setViewportSize({ width: w, height: h });
    await openAtlas(page, { light: "day", storage: { labs: { strategyCenter: true, cityIncidentLights: true }, graphicsPreset: "balanced" } });
    await waitForScene(page);
    await page.screenshot({ path: `${out}/${w}-17-map-incident-lights.png` });
    const nav = await intoGround(page);
    await nav.getByRole("button", { name: "Floor 2", exact: true }).click();
    await settle(page, 4);
    await waitForScene(page);
    await page.screenshot({ path: `${out}/${w}-18-floor2-room-lines.png` });
    if (process.env.BEFORE) return;
    await page.getByRole("button", { name: /Enter Atlas Strategy Center/ }).click();
    await settle(page, 6);
    await waitForScene(page);
    await page.getByRole("navigation", { name: "Presentation wall" }).getByRole("button", { name: "Meeting", exact: true }).click();
    await settle(page, 3);
    await page.screenshot({ path: `${out}/${w}-19-strategy-wall-meeting.png` });
  });
