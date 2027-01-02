import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";
import { answer, NOW } from "./github";

// Mission Control V2 Overview (ATLAS-UX-008B, design A, Khaneil 2027-01-02) on the hosted page. The site's
// answers are stubbed with records shaped like production on 2027-01-02: ATLAS-024 blocked on LS-004 (its
// research step used all 3 tries), ATLAS-017 a finished dry run on LS-001, ATLAS-026 accepted with no goal,
// two active objectives, no measurements. Goal wording is placeholder text (goal wording stays private).
// SHOTS_ONLY=1 takes the pictures without the checks (for the "before" run on the base branch).
// Run with: npx playwright test -c visual/mission-control-v2.config.ts
const OUT = process.env.MC2_SHOTS ?? join(import.meta.dirname, "out", "mission-control-v2");
const SHOTS_ONLY = process.env.SHOTS_ONLY === "1";
const iso = (ms: number) => new Date(ms).toISOString();
const HOUR = 3_600_000;

const G1 = "00000000-0000-4000-8000-000000000001";
const G4 = "00000000-0000-4000-8000-000000000004";
const goal = (id: string, code: string, o: Record<string, unknown> = {}) => ({
  id, code, title: `${code} (example wording)`, description: null, status: "active", target_date: null, target_value: null, baseline_value: null,
  budget_limit_usd: null, owner_confirmed_at: iso(NOW - 30 * 24 * HOUR), archived_at: null, version: 1, updated_at: iso(NOW - 24 * HOUR), ...o,
});
const task = (key: string, title: string, state: string, o: Record<string, unknown> = {}) => ({
  id: `t-${key}`, key, title, kind: "work", department: "business_operations", work: key, agentId: "niche-scout", agentName: "Niche scout", state, dependsOn: [], reviews: null, runIf: null, outcome: null,
  attempts: 1, revisions: 0, maxCostUsd: 0.3, costUsd: 0, approvalId: null, externalExecutionId: null, blockedReason: null, error: null, findings: [], deliverables: [],
  startedAt: null, finishedAt: null, ...o,
});
const base = {
  objective: "", desiredOutcome: null, sponsor: "khaneil", coordinator: "agent-operations-lead", stateReason: null, priority: "normal", autonomy: "L1", budgetUsd: 3, spentUsd: 0,
  deadline: null, constraints: [], partial: false, plan: null, planProblems: [], approvalId: null, tasks: [], createdAt: iso(NOW - 48 * HOUR), completedAt: null,
};
const missions = [
  {
    ...base, id: "m-024", code: "ATLAS-024", title: "Find a first product to test", state: "BLOCKED", mode: "live", goalId: G4, spentUsd: 0.41, updatedAt: iso(NOW - 2 * HOUR),
    progress: { done: 1, total: 3, blocked: 1, awaitingApproval: 0 },
    tasks: [
      task("plan", "Plan the research", "completed"),
      task("research", "Shortlist product niches", "failed", { attempts: 3, error: "Product research step failed its own checks twice, then used all 3 tries." }),
      task("report", "Write the decision report", "pending"),
    ],
  },
  { ...base, id: "m-017", code: "ATLAS-017", title: "Career plan", state: "COMPLETED", mode: "dry_run", goalId: G1, updatedAt: iso(NOW - 8 * 24 * HOUR), progress: { done: 3, total: 3, blocked: 0, awaitingApproval: 0 } },
  { ...base, id: "m-026", code: "ATLAS-026", title: "Executive assessment", state: "COMPLETED", mode: "live", goalId: null, spentUsd: 0.3, updatedAt: iso(NOW - 5 * HOUR), progress: { done: 4, total: 4, blocked: 0, awaitingApproval: 0 } },
];
const goals = [goal(G1, "LS-001", { target_value: 3 }), goal(G4, "LS-004", { target_value: 1000, target_date: "2027-03-31" })];

async function open(page: Page) {
  await page.route("**/api/**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/api/missions/overview") return route.fulfill({ status: 200, json: { missions, live: true, orchestrator: true, emergencyStop: null } });
    if (u.pathname.startsWith("/api/missions/") && u.pathname.endsWith("/receipt")) return route.fulfill({ status: 200, json: { outcome: "partial", reasons: ["No deliverable passed its check."], evidence: [], checks: [] } });
    if (u.pathname === "/api/missions/decisions") return route.fulfill({ status: 200, json: { decisions: [] } });
    if (u.pathname === "/api/data/strategy") return route.fulfill({ status: 200, json: { goals, measurements: [], approvals: [], decisions: [] } });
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
  test(`overview ${label}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    await open(page);
    await expect(page.locator(".ask-box")).toBeVisible();
    await page.screenshot({ path: join(OUT, `${label}-overview.png`), fullPage: true });
    if (SHOTS_ONLY) return;

    const xo = page.locator(".xo");
    await expect(xo.locator(".xo-headline")).toHaveText("1 mission is blocked. Nothing needs your decision. No verified results yet.");
    await expect(xo.locator(".xo-tile")).toHaveCount(4);
    await expect(xo.locator(".xo-tile.bad")).toContainText("ATLAS-024");
    await expect(xo.locator(".xo-tile").nth(3)).toContainText("of 2 accepted missions");
    // Ranked: LS-001 is critical, LS-004 high. Outcome stays "Not measured yet" even though steps finished.
    await expect(xo.locator(".xo-card")).toHaveCount(2);
    await expect(xo.locator(".xo-card").nth(0)).toHaveAttribute("data-code", "LS-001");
    const ls4 = xo.locator('.xo-card[data-code="LS-004"]');
    await expect(ls4).toContainText("Target $1,000 by Mar 31");
    await expect(ls4).toContainText("Not measured yet");
    await expect(ls4).toContainText("ATLAS-024 · 1 of 3 steps · Blocked");
    await expect(ls4.locator(".xo-blocker")).toContainText("used all 3 tries");
    await expect(ls4.locator(".xo-segs > span.x")).toHaveCount(1);
    // Everything that was on the page is still there, folded under More.
    await expect(page.locator(".mc-fold")).toHaveCount(3);

    // + New mission puts the cursor in the one intake that exists.
    await page.getByRole("button", { name: "+ New mission" }).click();
    await expect(page.locator(".ask-box input, .ask-box textarea").first()).toBeFocused();

    // The Missions view holds the missions list, executive control and approvals.
    await page.getByRole("tab", { name: "Missions" }).click();
    await expect(page.locator("#mc-missions")).toBeVisible();
    await expect(page.locator(".xo")).toHaveCount(0);
    await settle(page, 1);
    await page.screenshot({ path: join(OUT, `${label}-missions.png`), fullPage: true });
  });
}
