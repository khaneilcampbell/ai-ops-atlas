import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";
import { NOW } from "./github";

// Header search grouped by kind and Library in the sidebar (UX-004B, design A picked by Khaneil
// Dec 24) on the hosted page. Stubbed records: one Compass goal, two missions, one open database
// task and one Library report, all matching "listing". Goal wording is sample text.
// Screenshots go to visual/out/search-library/ (SEARCH_SHOTS).
// Run with: npx playwright test -c visual/search-library.config.ts
const OUT = process.env.SEARCH_SHOTS ?? join(import.meta.dirname, "out", "search-library");
const iso = (ms: number) => new Date(ms).toISOString();
const DAY = 86_400_000;
const G = "8b688270-0000-4000-8000-000000000002";

const goal = { id: G, code: "LS-001", title: "Listings goal (sample)", description: null, status: "active", target_date: null, target_value: null, baseline_value: null, budget_limit_usd: null, owner_confirmed_at: iso(NOW - 9 * DAY), archived_at: null, version: 1, updated_at: iso(NOW - 9 * DAY) };
const mission = (id: string, code: string, title: string, state: string, o: Record<string, unknown> = {}) => ({
  id, code, title, objective: title, desiredOutcome: null, sponsor: "khaneil", coordinator: "agent-operations-lead", state, stateReason: null, priority: "normal", autonomy: 1,
  mode: "live", budgetUsd: 3, spentUsd: 0.4, deadline: null, constraints: [], partial: false, plan: null, planProblems: [], approvalId: null, goalId: G, goalCode: "LS-001", tasks: [],
  progress: { done: 1, total: 4, blocked: 0, awaitingApproval: 0 }, createdAt: iso(NOW - DAY), updatedAt: iso(NOW - DAY), completedAt: null, ...o,
});
const missions = [mission("m-014", "ATLAS-014", "Benjaire listing refresh", "COMPLETED", { completedAt: iso(NOW - 5 * DAY) }), mission("m-019", "ATLAS-019", "Listing photo checks", "RUNNING")];
const task = { taskId: "t-1", lane: "needs_khaneil", owner: "khaneil", play: null, automations: [], reason: "waiting on you", title: "Review Benjaire listing photos", status: "queued", createdBy: "andre", createdAt: iso(NOW - 2 * DAY) };
const version = {
  version: 1, title: "Benjaire listing brief v3", format: "md", mime: "text/markdown", size: 4200, summary: "Listing copy and photo notes.", agent: "Andre", task: null, workflow: null, execution: "exec-1", runUrl: null,
  project: null, building: null, via: null, sourceUrl: null, checksum: null, storage: "saved", storageError: null, storageAttempts: 1, verifiedAt: null, approval: "not_required", producedAt: iso(NOW - 5 * DAY), createdAt: iso(NOW - 5 * DAY), sample: false, category: "report",
};
const output = { id: "out_0123456789abcdef0123", outputKey: "benjaire-listing-brief", latest: version, versions: 3, updatedAt: iso(NOW - 5 * DAY) };

async function open(page: Page) {
  await page.route("**/api/**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/api/missions/overview") return route.fulfill({ status: 200, json: { missions, live: true, orchestrator: true, emergencyStop: null } });
    if (u.pathname === "/api/missions/decisions") return route.fulfill({ status: 200, json: { decisions: [] } });
    if (u.pathname === "/api/data/strategy") return route.fulfill({ status: 200, json: { goals: [goal], measurements: [], approvals: [], decisions: [] } });
    if (u.pathname === "/api/data/overview") return route.fulfill({ status: 200, json: { waiting: { tasks: [task], counts: {} } } });
    if (u.pathname === `/api/outputs/${output.id}`) return route.fulfill({ status: 200, json: { ...output, history: [version] } });
    if (u.pathname === "/api/outputs") return route.fulfill({ status: 200, json: { configured: true, storageConnected: true, environment: "production", total: 1, page: 1, pageSize: 50, outputs: [output], facets: { agents: ["Andre"], projects: [] } } });
    return route.fulfill({ status: 404, json: { message: "Not in this check." } });
  });
  await openAtlas(page);
  await goTo(page, (page.viewportSize()?.width ?? 0) < 600 ? "Mission" : "Mission Control");
  await settle(page, 1);
}

for (const [label, width, height] of [["desktop", 1512, 945], ["iphone", 390, 844]] as const) {
  test(`search and library ${label}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    await open(page);
    if (label === "iphone") await page.getByRole("button", { name: "Search", exact: true }).first().click();
    const box = page.getByRole("textbox", { name: "Search" }).first();
    const after = /goals/.test((await box.getAttribute("placeholder")) ?? "");
    await box.fill("listing");
    await settle(page, 2);
    await page.screenshot({ path: join(OUT, `${after ? "after" : "before"}-search-${label}.png`) });
    const groups = page.locator(".search-group");
    if (!(await groups.count())) return; // before the change: no grouped results, no Library page
    await expect(page.getByRole("group", { name: "Goals" })).toContainText("LS-001");
    await expect(page.getByRole("group", { name: "Missions" })).toContainText("ATLAS-014");
    await expect(page.getByRole("group", { name: "Tasks" })).toContainText("Review Benjaire listing photos");
    await expect(page.getByRole("group", { name: "Library" })).toContainText("Benjaire listing brief v3");
    // A Library result opens the Library page at that document.
    await page.getByRole("group", { name: "Library" }).getByRole("button").first().click();
    await settle(page, 2);
    await expect(page.locator(".ilib.as-page")).toBeVisible();
    await page.screenshot({ path: join(OUT, `after-library-${label}.png`) });
    // ⌘K still reaches the header search from inside the Library page.
    if (label === "desktop") {
      await page.getByRole("searchbox", { name: "Search the library" }).focus();
      await page.keyboard.press("Control+k");
      await expect(page.getByRole("textbox", { name: "Search", exact: true })).toBeFocused();
    }
    // A goal result opens Compass at that goal.
    if (label === "iphone") await page.getByRole("button", { name: "Search", exact: true }).first().click();
    await page.getByRole("textbox", { name: "Search" }).first().fill("LS-001");
    await settle(page, 1);
    await page.getByRole("group", { name: "Goals" }).getByRole("button").first().click();
    await settle(page, 2);
    await expect(page.locator("#goal-LS-001")).toBeFocused();
    // A life domain lands on its card on Objectives.
    if (label === "iphone") await page.getByRole("button", { name: "Search", exact: true }).first().click();
    await page.getByRole("textbox", { name: "Search" }).first().fill("LSD-001");
    await settle(page, 1);
    await page.getByRole("group", { name: "Goals" }).getByRole("button").first().click();
    await settle(page, 2);
    await expect(page.locator("#goal-LSD-001")).toBeFocused();
    if (label === "iphone") {
      await page.getByRole("button", { name: "More sections" }).click();
      await settle(page, 1);
      await page.screenshot({ path: join(OUT, "after-more-iphone.png") });
    }
  });
}
