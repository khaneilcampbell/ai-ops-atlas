import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { openAtlas, goTo, settle } from "./atlas";
// The Agents tab opens on seven teams (Agent Organization 2.0, 2026-12-01; eight essential roles from
// 2026-11-17), each with its agents and automations nested underneath. Inactive, Archived and All entries stay one tab away.
test.use({ deviceScaleFactor: 1 });
const out = process.env.ROLE_SHOTS ?? "docs/essential-roles";
for (const width of [1512, 390])
  test(`Essential roles directory ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openAtlas(page);
    mkdirSync(out, { recursive: true });
    await goTo(page, "Agents");
    await expect(page.locator(".role-card")).toHaveCount(7);
    await settle(page, 1);
    await page.screenshot({ path: `${out}/overview-${width}.png` });
    await page.locator('.role-card[data-role="benjaire-product-lab"] > summary').click();
    // Leila, her five Product Lab skills, and Nadia (switched on 2026-12-06, #646) with Opportunity Scout and Price Watch.
    await expect(page.getByRole("list", { name: "Product & Growth members" }).getByRole("button")).toHaveCount(9);
    await page.locator('.role-card[data-role="commerce-operations-manager"] > summary').click();
    await expect(page.getByRole("list", { name: "Automations run by Client Relations Specialist" }).getByRole("button")).toHaveCount(6);
    await page.locator('.role-card[data-role="commerce-operations-manager"]').evaluate((e) => e.scrollIntoView({ block: "start" }));
    await settle(page, 1);
    await page.screenshot({ path: `${out}/roles-${width}.png` });
    await page.getByLabel("Search roles").fill("benjaire-flow-digest");
    await expect(page.locator(".role-card")).toHaveCount(1);
    await expect(page.locator('.role-card[data-role="commerce-operations-manager"] [data-id="benjaire-flow-digest"]')).toBeVisible();
    await page.locator('[data-id="benjaire-flow-digest"]').click();
    await settle(page, 1);
    await page.screenshot({ path: `${out}/search-${width}.png` });
    const close = page.getByRole("button", { name: "Close details" }); // phones show details as a sheet
    if (await close.isVisible()) await close.click();
    await page.getByLabel("Search roles").fill("");
    await page.getByRole("tab", { name: /^Archived/ }).click();
    // 12 since AGDC step 5 (#679) retired Shop Starter Delivery: Order Delivery is the one entry for that workflow.
    // 13 since Data Freshness Count was retired (#858).
    await expect(page.getByRole("list", { name: "Archived entries" }).getByRole("button")).toHaveCount(13);
    await page.screenshot({ path: `${out}/archived-${width}.png` });
    // Inactive: the Atlas Task Writer (n8n draft, #506), the Atlas Executive (paused until its n8n
    // workflows are published, #508), Atlas Engineering and Atlas QA (paused until switched on, #516), and the
    // Atlas Security Sheet (n8n draft, #510). Agent Self-Reports (#517) left when Khaneil published it on 2026-11-24.
    // Investment Operations and the five trading team seats are paused while trading is off (#518).
    // 13 since the Atlas System Health Check (n8n draft, #544) and Career Opportunity Studio (paused, #546);
    // 11 since Organizational missions (#552) switched the Atlas System Health Check and Atlas Security Sheet on.
    // 10 since Marcus Reid (trade-desk) came back on duty with the Investment Profile Study (2026-12-01).
    // 7 on this stack: Atlas Executive switched on (#646, 2026-12-05), and other seats came on with the activation sprint.
    // Back to 7: Grace's daily AI job feed and Priya's budget and credit watch were published in n8n (2026-12-06).
    // 6: Sofia's Design Run (commerce-loop) published again with Orshot listing images (2026-12-06).
    // 7: Priya's weekly outcome check joined as an unpublished n8n draft (2026-12-07).
    // 8: the Compass AI Solutions Engineering mission joined as an unpublished n8n draft (2026-12-07).
    // 10: the Compass evidence chain and Leila's problem validation joined as unpublished n8n drafts (2026-12-07).
    // 11: Business data counts joined as an unpublished n8n draft (2026-12-07).
    // 12: Grace's career assessment pilot joined as an unpublished n8n draft (#844, 2026-12-26).
    await page.getByRole("tab", { name: /^Inactive 12/ }).click();
    for (const id of ["career-job-feed", "budget-credit-watch", "commerce-loop"]) await expect(page.getByRole("list", { name: "Inactive entries" }).locator(`[data-id="${id}"]`)).toHaveCount(0);
    await expect(page.getByRole("list", { name: "Inactive entries" }).locator('[data-id="trade-desk"]')).toHaveCount(0);
    await expect(page.getByRole("list", { name: "Inactive entries" }).locator('[data-id="atlas-executive"]')).toHaveCount(0);
    for (const id of ["atlas-engineer", "atlas-qa", "investment-operations", "outcome-check", "compass-mission", "evidence-chain", "problem-validation", "business-counts", "career-assessment"]) await expect(page.getByRole("list", { name: "Inactive entries" }).locator(`[data-id="${id}"]`)).toHaveCount(1);
    await expect(page.getByRole("list", { name: "Inactive entries" }).locator('[data-id="agent-self-reports"]')).toHaveCount(0);
    await page.getByRole("tab", { name: "All entries" }).click();
    await expect(page.locator(".reg-row").first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  });
