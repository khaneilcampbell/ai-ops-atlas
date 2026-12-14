import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";
import { answer, NOW } from "./github";

// Mission Control Overview with the Today block (design A, Dec 14) on the hosted page. The site's
// answers are stubbed with records shaped like production on Dec 14: one mission in review and one
// decision waiting, neither linked to a goal, one active Compass goal, no measurements. Folds start
// closed here (openAtlas opens them for every other spec). Screenshots go to visual/out/today/.
// Run with: npx playwright test -c visual/today.config.ts
const OUT = process.env.TODAY_SHOTS ?? join(import.meta.dirname, "out", "today");
const iso = (ms: number) => new Date(ms).toISOString();
const DAY = 86_400_000;

const mission = {
  id: "m-atlas-002", code: "ATLAS-002", title: "Atlas health review", objective: "Review Atlas health and report", desiredOutcome: null, sponsor: "khaneil", coordinator: "agent-operations-lead",
  state: "REVIEW", stateReason: null, priority: "normal", autonomy: "L1", mode: "live", budgetUsd: 1, spentUsd: 0.24, deadline: null, constraints: [], partial: false, plan: null, planProblems: [],
  approvalId: null, goalId: null, tasks: [], progress: { done: 3, total: 3, blocked: 0, awaitingApproval: 0 }, createdAt: iso(NOW - 10 * DAY), updatedAt: iso(NOW - 10 * DAY), completedAt: null,
};
const decision = {
  id: "d-001", code: "DEC-001", kind: "proposal", state: "awaiting_approval", stateLabel: "Awaiting approval", stateReason: null, title: "Career case-study page", area: "career",
  goalId: null, missionId: null, objective: null, decisionOwner: "khaneil", proposingAgent: "site-builder", reviewers: [], problem: null, recommendation: null, alternatives: [], evidence: [],
  assumptions: [], benefits: null, costs: [], risks: [], dependencies: [], actionPlan: [], maxCostUsd: 0, expiresAt: null, createdAt: iso(NOW - 3 * DAY), updatedAt: iso(NOW - 3 * DAY),
};
const goal = { id: "g1", code: "LS-002", title: "Career goal (example wording)", description: null, status: "active", target_date: null, target_value: null, baseline_value: null, budget_limit_usd: null, owner_confirmed_at: iso(NOW - 9 * DAY), archived_at: null, version: 1 };

async function open(page: Page) {
  await page.route("**/api/**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/api/missions/overview") return route.fulfill({ status: 200, json: { missions: [mission], live: true, orchestrator: true, emergencyStop: null } });
    if (u.pathname === "/api/missions/decisions") return route.fulfill({ status: 200, json: { decisions: [decision] } });
    if (u.pathname === "/api/data/strategy") return route.fulfill({ status: 200, json: { goals: [goal], measurements: [], approvals: [], decisions: [] } });
    if (u.pathname.startsWith("/api/github")) {
      const b = answer(u.pathname.slice("/api/github".length) + u.search);
      return route.fulfill({ status: b == null ? 404 : 200, json: b ?? { message: "Not Found" } });
    }
    return route.fulfill({ status: 404, json: { message: "Not in this check." } });
  });
  await openAtlas(page, { storage: { overviewOpen: [] } });
  await goTo(page, "Mission");
  await settle(page, 2);
}

for (const [label, width, height] of [["desktop", 1512, 945], ["iphone", 390, 844]] as const) {
  test(`today ${label}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    await open(page);
    const today = page.locator(".today");
    await expect(today).toContainText("4 things, 2 urgent");
    await expect(today).toContainText("DEC-001 · Career case-study page");
    await expect(today).toContainText("ATLAS-002 · Atlas health review");
    await expect(today).toContainText("Never measured");
    await expect(page.locator(".mc-fold")).toHaveCount(4);
    await expect(page.locator(".mc-fold-body")).toHaveCount(0);
    await page.screenshot({ path: join(OUT, `${label}-today.png`) });
    await page.locator(".mc-else-head").evaluate((e) => e.scrollIntoView({ block: "start" }));
    await settle(page, 1);
    await page.screenshot({ path: join(OUT, `${label}-folds.png`) });

    // "Open" on the decision unfolds its group and scrolls to Decisions.
    await today.locator(".today-line", { hasText: "DEC-001" }).getByRole("button", { name: "Open" }).click();
    await expect(page.locator('[data-fold="work"] .mc-fold-body')).toBeVisible();
    // The scroll waits for the group to mount; the clock is paused, so step it.
    await settle(page, 2);
    await expect(page.locator("#mc-decisions")).toBeInViewport();
    await page.screenshot({ path: join(OUT, `${label}-opened-decisions.png`) });
  });
}
