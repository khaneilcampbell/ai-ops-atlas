import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { openAtlas, settle } from "./atlas";
import { answer, NOW } from "./github";

// The Needs you drawer (design v2, Dec 21) on the hosted page, with records shaped like production:
// a mission plan waiting for its OK (approves in place), an outside-world approval (opens its record),
// a safe "other" approval (approves in place), a decision and a mission in review. Since ATLAS-UX-002
// the list also holds the one problem to fix that the stand-in GitHub data has (a failing CI run), so
// the count is the same number Mission Control's badge and Today show.
// Screenshots go to visual/out/needs-you/. Run with: npx playwright test -c visual/needs-you.config.ts
const OUT = process.env.NEEDS_SHOTS ?? join(import.meta.dirname, "out", "needs-you");
const iso = (ms: number) => new Date(ms).toISOString();
const HOUR = 3_600_000;

const base = {
  objective: "", desiredOutcome: null, sponsor: "khaneil", stateReason: null, priority: "normal", autonomy: "L1", spentUsd: 0, deadline: null, constraints: [], partial: false,
  plan: null, planProblems: [], goalId: "g1", tasks: [], completedAt: null,
};
const plan = {
  ...base, id: "m-atlas-009", code: "ATLAS-009", title: "Etsy listing refresh", coordinator: "benjaire-ops-monitor", state: "AWAITING_APPROVAL", mode: "live", budgetUsd: 3,
  approvalId: "ap-plan", progress: { done: 0, total: 4, blocked: 0, awaitingApproval: 0 }, createdAt: iso(NOW - 2 * HOUR), updatedAt: iso(NOW - 2 * HOUR),
};
const review = {
  ...base, id: "m-atlas-008", code: "ATLAS-008", title: "Competitor price scan", coordinator: "agent-operations-lead", state: "REVIEW", mode: "live", budgetUsd: 1,
  approvalId: null, progress: { done: 3, total: 3, blocked: 0, awaitingApproval: 0 }, createdAt: iso(NOW - 30 * HOUR), updatedAt: iso(NOW - 24 * HOUR),
};
const decision = {
  id: "d-004", code: "DEC-004", kind: "proposal", state: "awaiting_approval", stateLabel: "Awaiting approval", stateReason: null, title: "Launch price: $7 or $9?", area: "business",
  goalId: "g1", missionId: null, objective: null, decisionOwner: "khaneil", proposingAgent: "benjaire-ops-monitor", reviewers: [], problem: null, recommendation: null, alternatives: [], evidence: [],
  assumptions: [], benefits: null, costs: [], risks: [], dependencies: [], actionPlan: [], maxCostUsd: 0, expiresAt: null, createdAt: iso(NOW - 5 * HOUR), updatedAt: iso(NOW - 5 * HOUR),
};
const approval = (id: string, kind: string, action: string, context: string, hours: number) => ({
  id, kind, proposed_action: action, context, area: "business", requested_by: "benjaire-ops-monitor", goal_code: "BJR-001", created_at: iso(NOW - hours * HOUR), expires_at: null,
});
const approvals = [
  approval("ap-email", "external_message", "Send follow-up email to 12 buyers", "Real customers will receive it.", 26),
  approval("ap-note", "other", "Save the weekly summary to the Library", "Writes one note inside Atlas; nothing leaves Atlas.", 3),
];

async function open(page: Page) {
  await page.route("**/api/**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/api/missions/overview") return route.fulfill({ status: 200, json: { missions: [plan, review], live: true, orchestrator: true, emergencyStop: null } });
    if (u.pathname === "/api/missions/decisions") return route.fulfill({ status: 200, json: { decisions: [decision] } });
    if (u.pathname === "/api/data/strategy") return route.fulfill({ status: 200, json: { goals: [], measurements: [], approvals, decisions: [] } });
    if (u.pathname.startsWith("/api/github")) {
      const b = answer(u.pathname.slice("/api/github".length) + u.search);
      return route.fulfill({ status: b == null ? 404 : 200, json: b ?? { message: "Not Found" } });
    }
    return route.fulfill({ status: 404, json: { message: "Not in this check." } });
  });
  await openAtlas(page, { storage: { overviewOpen: [] } });
  await settle(page, 2);
}

for (const [label, width, height] of [["desktop", 1512, 945], ["iphone", 390, 844]] as const) {
  test(`needs you ${label}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    await open(page);
    const opener = label === "iphone" ? page.locator(".phone-tabs .nav-item", { hasText: "Needs you" }) : page.locator(".header .needs-open");
    await page.screenshot({ path: join(OUT, `${label}-closed.png`) });
    await expect(opener).toContainText("6");
    await opener.click();
    await settle(page, 1);
    const panel = page.getByRole("dialog", { name: /things wait for you/ });
    await expect(panel).toContainText("6 things wait for you");
    await expect(panel.getByRole("region", { name: "Fix" }).locator(".needs-card")).toHaveCount(1);
    // Only the mission plan and the inside-Atlas approval approve in place; the email opens first.
    await expect(panel.getByRole("button", { name: "Approve", exact: true })).toHaveCount(2);
    await expect(panel.locator(".needs-card", { hasText: "12 buyers" })).toContainText("Leaves Atlas");
    await expect(panel.locator(".needs-card", { hasText: "12 buyers" }).getByRole("button", { name: /Open to approve/ })).toBeVisible();
    await expect(panel.locator(".needs-card", { hasText: "DEC-004" }).getByRole("button", { name: "Choose" })).toBeVisible();
    await expect(panel.locator(".needs-card", { hasText: "ATLAS-008" }).getByRole("button", { name: "Open to check" })).toBeVisible();
    await page.screenshot({ path: join(OUT, `${label}-open.png`) });
    await panel.locator(".needs-body").evaluate((e) => e.scrollTo(0, e.scrollHeight));
    await settle(page, 1);
    await page.screenshot({ path: join(OUT, `${label}-open-end.png`) });
    await panel.getByRole("tab", { name: /Decide/ }).click();
    await expect(panel.locator(".needs-card")).toHaveCount(1);
    await page.screenshot({ path: join(OUT, `${label}-decide.png`) });
    // "Choose" opens the decision on Mission Control and closes the drawer.
    await panel.getByRole("button", { name: "Choose" }).click();
    await expect(page.locator(".needs-panel")).toHaveCount(0);
    // Mission Control loads on first open; the scroll waits for it, and the clock is paused, so step it.
    await expect(page.locator("#mc-decisions")).toBeAttached({ timeout: 30_000 });
    await settle(page, 3);
    await expect(page.locator("#mc-decisions")).toBeInViewport();
    await page.screenshot({ path: join(OUT, `${label}-opened-decision.png`) });
  });
}
