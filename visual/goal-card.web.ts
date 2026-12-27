import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";
import { NOW } from "./github";

// Compass › Objectives goal card (UX-003A, design A picked by Khaneil Dec 24) on the hosted page.
// Stubbed records: LS-001 active with three missions (one running, one waiting for approval, one
// completed with a successful receipt), LS-004 active with none, LS-003 still a draft. Goal wording is
// placeholder text, as in the source. Screenshots go to visual/out/goal-card/ (GOAL_CARD_SHOTS).
// Run with: npx playwright test -c visual/goal-card.config.ts
const OUT = process.env.GOAL_CARD_SHOTS ?? join(import.meta.dirname, "out", "goal-card");
const iso = (ms: number) => new Date(ms).toISOString();
const DAY = 86_400_000;
const G1 = "8b688270-0000-4000-8000-000000000001";
const G4 = "8b688270-0000-4000-8000-000000000004";

const goal = (id: string, code: string, status: string) => ({
  id, code, title: "", description: null, status, target_date: null, target_value: null, baseline_value: null, budget_limit_usd: null,
  owner_confirmed_at: status === "active" ? iso(NOW - 9 * DAY) : null, archived_at: null, version: 1, updated_at: iso(NOW - 9 * DAY),
});
const mission = (id: string, code: string, title: string, state: string, o: Record<string, unknown> = {}) => ({
  id, code, title, objective: title, desiredOutcome: null, sponsor: "khaneil", coordinator: "agent-operations-lead", state, stateReason: null, priority: "normal", autonomy: 1,
  mode: "live", budgetUsd: 3, spentUsd: 0.4, deadline: null, constraints: [], partial: false, plan: null, planProblems: [], approvalId: null, goalId: G1, tasks: [],
  progress: { done: 1, total: 4, blocked: 0, awaitingApproval: 0 }, createdAt: iso(NOW - DAY), updatedAt: iso(NOW - DAY), completedAt: null, ...o,
});
const missions = [
  mission("m-018", "ATLAS-018", "Application pack for target roles", "AWAITING_APPROVAL", { createdAt: iso(NOW - 0.5 * DAY) }),
  mission("m-017", "ATLAS-017", "Weekly role scan", "RUNNING"),
  mission("m-015", "ATLAS-015", "Release candidate review", "COMPLETED", { createdAt: iso(NOW - 3 * DAY), completedAt: iso(NOW - 3 * DAY), mode: "dry_run" }),
  mission("m-016", "ATLAS-016", "Operation Crew Health", "RUNNING", { goalId: null, constraints: ["No goal, because it is a standing Operations & Governance program mission."] }),
];
const receipt = { version: 1, missionId: "m-015", code: "ATLAS-015", title: "Release candidate review", mode: "dry_run", state: "COMPLETED", outcome: "successful", outcomeLabel: "Successful", reasons: ["Accepted, every step and check passed."], actions: [] };

async function open(page: Page) {
  await page.route("**/api/**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/api/missions/overview") return route.fulfill({ status: 200, json: { missions, live: true, orchestrator: true, emergencyStop: null } });
    if (u.pathname === "/api/missions/m-015/receipt") return route.fulfill({ status: 200, json: receipt });
    if (u.pathname === "/api/missions/decisions") return route.fulfill({ status: 200, json: { decisions: [] } });
    if (u.pathname === "/api/data/strategy") return route.fulfill({ status: 200, json: { goals: [goal(G1, "LS-001", "active"), goal(G4, "LS-004", "active"), goal("8b688270-0000-4000-8000-000000000003", "LS-003", "proposed")], measurements: [], approvals: [], decisions: [] } });
    return route.fulfill({ status: 404, json: { message: "Not in this check." } });
  });
  await openAtlas(page);
  await goTo(page, "Compass");
  await settle(page, 1);
  await page.locator(".ls-tabs button", { hasText: "Objectives" }).click();
  await settle(page, 2);
}

for (const [label, width, height] of [["desktop", 1512, 945], ["iphone", 390, 844]] as const) {
  test(`goal card ${label}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    await open(page);
    const card = page.getByLabel("LS-001 missions");
    if (!(await card.count())) {
      // Before the change: the objective without its missions.
      const row = page.locator(".ls-objective").filter({ has: page.locator(".ls-code", { hasText: /^LS-001$/ }) });
      await row.scrollIntoViewIfNeeded();
      await row.screenshot({ path: join(OUT, `before-${label}.png`) });
      return;
    }
    await card.scrollIntoViewIfNeeded();
    await expect(card).toContainText("1 running · 1 waiting for you");
    await expect(card).toContainText("1 verified successful");
    await expect(card.getByText("Verified successful", { exact: true })).toBeVisible();
    await expect(card).not.toContainText("ATLAS-016");
    await page.locator(".ls-objective").filter({ has: card }).screenshot({ path: join(OUT, `after-${label}.png`) });
    await expect(page.getByLabel("LS-004 missions")).toContainText("No missions yet");
    await expect(page.getByLabel("LS-003 missions")).toContainText("Confirm this objective");
    // Plan a mission opens Mission Control's New mission form with LS-001 picked.
    await card.getByRole("button", { name: "Plan a mission for this goal" }).click();
    await settle(page, 2);
    const select = page.locator("select").filter({ has: page.locator("option", { hasText: "No goal, because" }) });
    await expect(select).toHaveValue("LS-001");
    await select.scrollIntoViewIfNeeded();
    await page.locator("form.exec-form").first().screenshot({ path: join(OUT, `plan-${label}.png`) });
  });
}
