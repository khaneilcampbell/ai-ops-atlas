import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";
import { NOW } from "./github";

// Compass "New objective" (2026-12-26, design A picked by Khaneil) on the hosted page. Stubbed
// records: LS-001 active and LS-003 a draft. Creating posts to /api/data/strategy/objectives, which
// answers LS-012; the next read lists it under Career. Business > Goals "New goal" opens the same
// form with Business picked. Goal wording is placeholder text. Screenshots go to
// visual/out/new-objective/ (NEW_OBJECTIVE_SHOTS).
// Run with: npx playwright test -c visual/new-objective.config.ts
const OUT = process.env.NEW_OBJECTIVE_SHOTS ?? join(import.meta.dirname, "out", "new-objective");
const iso = (ms: number) => new Date(ms).toISOString();
const DAY = 86_400_000;

const goal = (n: number, code: string, status: string, extra: Record<string, unknown> = {}) => ({
  id: `8b688270-0000-4000-8000-00000000000${n}`, code, title: "", description: null, status, target_date: null, target_value: null, baseline_value: null, budget_limit_usd: null,
  owner_confirmed_at: status === "active" ? iso(NOW - 9 * DAY) : null, archived_at: null, version: 1, updated_at: iso(NOW - 9 * DAY), ...extra,
});

async function open(page: Page, posted: unknown[]) {
  await page.route("**/api/**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/api/data/strategy/objectives" && route.request().method() === "POST") {
      posted.push(route.request().postDataJSON());
      return route.fulfill({ status: 201, json: { result: "created", code: "LS-012", goal: {} } });
    }
    if (u.pathname === "/api/data/strategy") {
      const goals = [goal(1, "LS-001", "active"), goal(3, "LS-003", "proposed")];
      if (posted.length)
        goals.push(goal(9, "LS-012", "active", { title: "Publish three case studies", level: "annual", domain: "career", priority: "high", metric_unit: "count", progress_method: "verified_measurement", sensitivity: "standard", target_value: "3.00", target_date: "2027-03-31" }));
      return route.fulfill({ status: 200, json: { goals, measurements: [], approvals: [], decisions: [] } });
    }
    if (u.pathname === "/api/missions/overview") return route.fulfill({ status: 200, json: { missions: [], live: true, orchestrator: true, emergencyStop: null } });
    if (u.pathname === "/api/missions/decisions") return route.fulfill({ status: 200, json: { decisions: [] } });
    return route.fulfill({ status: 404, json: { message: "Not in this check." } });
  });
  await openAtlas(page);
  await goTo(page, "Compass");
  await settle(page, 2);
}

/** The form itself on desktop; on a phone, the screen from the top of the form, as Khaneil sees it. */
async function shot(page: Page, el: ReturnType<Page["locator"]>, file: string, label: string) {
  if (label === "desktop") return el.screenshot({ path: join(OUT, file) });
  await el.evaluate((n) => n.scrollIntoView({ block: "start" }));
  await page.evaluate(() => window.scrollBy(0, -70));
  await page.screenshot({ path: join(OUT, file) });
}

for (const [label, width, height] of [["desktop", 1512, 945], ["iphone", 390, 844]] as const) {
  test(`new objective ${label}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    const posted: Record<string, unknown>[] = [];
    await open(page, posted);
    const head = page.locator(".page.ls .page-head");
    const button = page.getByRole("button", { name: "+ New objective" });
    if (!(await button.count())) {
      // Before the change: Compass has no way to create an objective.
      await head.screenshot({ path: join(OUT, `before-${label}.png`) });
      return;
    }
    await head.screenshot({ path: join(OUT, `header-${label}.png`) });
    await button.click();
    const form = page.getByRole("form", { name: "New objective" });
    await expect(form).toBeVisible();
    await expect(page.locator(".ls-tabs button[aria-selected=true]")).toHaveText("Objectives");
    await expect(form).toContainText("Will be saved as LS-012");
    await expect(form.getByRole("button", { name: "Career", pressed: true })).toBeVisible();
    // Suggestions from records: the two Career drafts first (each opens its row), then the focus list.
    const sugs = form.getByRole("region", { name: "Suggestions for Career" });
    await expect(sugs.getByRole("listitem")).toHaveCount(3);
    await expect(sugs).toContainText("Confirm LS-008 first");
    await sugs.getByRole("button", { name: /Career transition objectives/ }).click();
    await expect(form.getByLabel("Objective")).toHaveValue("Career transition objectives");
    await expect(form.getByRole("button", { name: "I'll confirm it", pressed: true })).toBeVisible();
    // Autofill from the words: a count with its target.
    await form.getByLabel("Objective").fill("Publish three case studies");
    await expect(form.getByRole("status").filter({ hasText: "Filled in for you" })).toContainText("measured by counting with a target of 3");
    await expect(form.getByRole("button", { name: "A number I'll record", pressed: true })).toBeVisible();
    await expect(form.getByLabel("Target")).toHaveValue("3");
    await form.getByLabel("By when (optional)").fill("2027-03-31");
    await form.getByLabel("Priority").selectOption("high");
    await expect(form).toContainText("You, and agents working in Career, can read it.");
    await shot(page, form, `form-${label}.png`, label);
    // A health goal is private.
    await form.getByRole("button", { name: "Personal Development" }).click();
    await expect(form).toContainText("Private: only you can read it.");
    await form.getByRole("button", { name: "Career" }).click();
    await form.getByRole("button", { name: "Create objective" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Created LS-012" })).toBeVisible();
    expect(posted).toEqual([{ domain: "career", title: "Publish three case studies", description: null, priority: "high", progressMethod: "verified_measurement", metricUnit: "count", targetValue: 3, baselineValue: null, targetDate: "2027-03-31", budgetUsd: null }]);
    const row = page.locator(".ls-objective").filter({ has: page.locator(".ls-code", { hasText: /^LS-012$/ }) });
    await expect(row).toContainText("Publish three case studies");
    await row.scrollIntoViewIfNeeded();
    await row.screenshot({ path: join(OUT, `created-${label}.png`) });
    // Business > Goals: New goal opens the same form, in Business.
    await goTo(page, "Business");
    await settle(page, 1);
    await page.locator(".page button", { hasText: /^Goals$/ }).first().click();
    await page.getByRole("button", { name: "New goal" }).click();
    await settle(page, 1);
    const again = page.getByRole("form", { name: "New objective" });
    await expect(again).toBeVisible();
    await expect(again.getByRole("button", { name: "Business", pressed: true })).toBeVisible();
    await expect(again.getByRole("region", { name: "Suggestions for Business" })).toContainText("BJR-");
    // Autofill keeps Business, picked by where the form was opened, and reads money.
    await again.getByLabel("Objective").fill("Reach $1,000 in sales");
    await expect(again.getByLabel("Target")).toHaveValue("1000");
    await expect(again.getByLabel("Unit")).toHaveValue("usd");
    await shot(page, again, `from-business-${label}.png`, label);
  });
}
