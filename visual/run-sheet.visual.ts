import { expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { goTo, openAtlas, settle } from "./atlas";

// On-demand Run, step 1 (2026-12-04): the Run button on Priya Raman's profile and the sheet it opens
// (her tasks, a task's options, the dry run plan, Ask anything). Screenshots only, into
// visual/out/run-sheet/ (RUN_SHOTS overrides), not baselines.
test.use({ deviceScaleFactor: 1 });
const out = process.env.RUN_SHOTS ?? "visual/out/run-sheet";

for (const width of [1512, 390])
  test(`Run sheet ${width}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(out, { recursive: true });
    await page.setViewportSize({ width, height: width > 500 ? 945 : 844 });
    await openAtlas(page, { storage: { "registry-prefs-agents": { view: "all" } } });
    await goTo(page, "Agents");
    await page.locator('.reg-row[data-id="atlas-health-monitor"]').click();
    await settle(page, 1);
    const run = page.locator(".run-btn:visible").first();
    await expect(run).toBeVisible();
    await page.screenshot({ path: `${out}/${width}-1-profile.png` });
    await run.click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByRole("radio", { name: /System Health Check/ })).toBeVisible();
    await page.screenshot({ path: `${out}/${width}-2-tasks.png` });
    await sheet.getByRole("radio", { name: /System Health Check/ }).click();
    await sheet.getByRole("button", { name: /Next: options/ }).click();
    await expect(sheet.getByText("Before it starts")).toBeVisible();
    await page.screenshot({ path: `${out}/${width}-3-options.png` });
    await sheet.getByRole("button", { name: "Start dry run" }).click();
    await expect(sheet.getByText(/Nothing was sent, started or spent/)).toBeVisible();
    await page.screenshot({ path: `${out}/${width}-4-plan.png` });
    await sheet.getByRole("button", { name: "Back", exact: true }).click();
    await sheet.getByRole("button", { name: "Back", exact: true }).click();
    await sheet.getByRole("tab", { name: "Ask anything" }).click();
    await sheet.getByRole("textbox").fill("Email all customers about the outage");
    await expect(sheet.getByText(/Waits for your approval/)).toBeVisible();
    await page.screenshot({ path: `${out}/${width}-5-ask-approval.png` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  });
