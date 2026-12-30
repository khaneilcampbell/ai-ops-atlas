import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";
import { answer } from "./github";
import { openMacAtlas } from "./macBridge";

// Yusuf's profile inside his Overview, layout B (Khaneil 2026-12-30: "Implement B console instead"; ATLAS-EXEC-002). Two answers from
// the missions overview: "none" (no assessment yet, as production is today) and "example" (one finished
// assessment with two finding lines in the worker's shape; test data, never shown as real). Screenshots go to
// visual/out/yusuf-profile/. YUSUF_BEFORE=1 takes the before shots. Run: npx playwright test -c visual/yusuf-profile.config.ts
const OUT = process.env.YUSUF_SHOTS ?? join(import.meta.dirname, "out", "yusuf-profile");
const BEFORE = process.env.YUSUF_BEFORE === "1";

const task = {
  id: "t1", key: "assess", title: "Assess Atlas's production gaps", kind: "work", department: "agent_operations", work: "operations.executive_assessment",
  agentId: "agent-operations-lead", agentName: "Yusuf Demir", state: "completed", dependsOn: [], reviews: null, runIf: null, outcome: null, attempts: 1, revisions: 0,
  maxCostUsd: 0.01, costUsd: 0, approvalId: null, externalExecutionId: null, blockedReason: null, error: null, deliverables: [],
  startedAt: "2026-10-28T14:00:00Z", finishedAt: "2026-10-28T14:01:00Z",
  findings: [
    "G-approved-idle · high · needs Khaneil: Approved missions never started (owner khaneil)",
    "G-goals-unowned · low · no approval: Active goals with no owner agent (owner agent-operations-lead)",
  ],
};
const mission = { id: "m1", code: "ATLAS-099", title: "Executive assessment", objective: "", desiredOutcome: null, sponsor: "khaneil", coordinator: "agent-operations-lead", state: "COMPLETED", stateReason: null, priority: "normal", autonomy: "supervised", mode: "live", budgetUsd: 0.1, spentUsd: 0, deadline: null, constraints: [], partial: false, plan: null, planProblems: [], approvalId: null, tasks: [task], progress: { done: 1, total: 1, blocked: 0, awaitingApproval: 0 }, createdAt: "2026-10-28T13:59:00Z", updatedAt: "2026-10-28T14:01:00Z", completedAt: "2026-10-28T14:01:00Z" };
const OVERVIEW = { none: { missions: [], live: true, orchestrator: true, emergencyStop: null }, example: { missions: [mission], live: true, orchestrator: true, emergencyStop: null } };

async function openYusuf(page: Page) {
  await goTo(page, "Agents");
  await settle(page, 2);
  await page.locator('.reg-row[data-id="agent-operations-lead"]').first().click();
  await settle(page, 2);
  const overview = page.getByRole("tab", { name: "Overview" }).or(page.getByRole("button", { name: "Overview", exact: true })).first();
  if (await overview.isVisible().catch(() => false)) await overview.click();
  await settle(page, 2);
}

test.use({ deviceScaleFactor: 2 });

for (const width of [1512, 390])
  for (const kind of ["none", "example"] as const) {
    test(`Yusuf's profile on the web page ${kind} ${width}`, async ({ page }) => {
      test.setTimeout(180_000);
      mkdirSync(OUT, { recursive: true });
      await page.setViewportSize({ width, height: 1400 });
      await page.route("**/api/**", async (route) => {
        const u = new URL(route.request().url());
        if (u.pathname === "/api/missions/overview") return route.fulfill({ status: 200, json: OVERVIEW[kind] });
        if (u.pathname.startsWith("/api/github")) {
          const body = answer(u.pathname.slice("/api/github".length) + u.search);
          return route.fulfill({ status: body == null ? 404 : 200, json: body ?? { message: "Not Found" } });
        }
        return route.fulfill({ status: 404, json: { message: "Not in this check." } });
      });
      await openAtlas(page, { storage: { "registry-prefs-agents": { view: "all" } } });
      await openYusuf(page);
      if (BEFORE) return void (await page.screenshot({ path: join(OUT, `before-${width}.png`) }));
      const card = page.getByRole("region", { name: "What Yusuf is doing" });
      await card.scrollIntoViewIfNeeded();
      await expect(card).toContainText("Models and limits");
      await expect(card).toContainText(kind === "none" ? "No assessment yet" : "Approved missions never started");
      await expect(card).toContainText(kind === "none" ? "Nothing yet" : "1 decision");
      await expect(card).not.toContainText("Start assessment");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await card.screenshot({ path: join(OUT, `after-${kind}-${width}.png`) });
    });
  }

// The Mac app reads the same overview with its website sync key.
test("Yusuf's profile in the Mac app", async ({ page }) => {
  test.setTimeout(180_000);
  mkdirSync(OUT, { recursive: true });
  await page.setViewportSize({ width: 1512, height: 1400 });
  await openMacAtlas(page, { missions: OVERVIEW.example });
  await goTo(page, "Agents");
  await settle(page, 2);
  await page.getByRole("tab", { name: "All entries" }).or(page.getByRole("button", { name: "All entries" })).first().click();
  await openYusuf(page);
  const card = page.getByRole("region", { name: "What Yusuf is doing" });
  await expect(card).toContainText("Approved missions never started");
  await card.screenshot({ path: join(OUT, `after-mac-1512.png`) });
});
