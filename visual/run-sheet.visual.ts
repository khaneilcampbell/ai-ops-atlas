import { expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { goTo, openAtlas, settle } from "./atlas";

// On-demand Run (2026-12-04, Run now 2026-12-05): the Run button on Priya Raman's profile and the
// sheet it opens (her tasks, a task's options, the preview, Ask anything, Run now to Mission Control),
// then Run now on a workflow on the signed n8n start list (its fill-in form). Screenshots only, into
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
    await sheet.getByRole("button", { name: "Show preview" }).click();
    await expect(sheet.getByText(/Nothing was sent, started or spent/)).toBeVisible();
    await page.screenshot({ path: `${out}/${width}-4-plan.png` });
    await sheet.getByRole("button", { name: "Back", exact: true }).click();
    await sheet.getByRole("button", { name: "Back", exact: true }).click();
    await sheet.getByRole("tab", { name: "Ask anything" }).click();
    await sheet.getByRole("textbox").fill("Email all customers about the outage");
    await expect(sheet.getByText(/Waits for your approval/)).toBeVisible();
    await page.screenshot({ path: `${out}/${width}-5-ask-approval.png` });
    // Free text has no workflow to start, so Run now sends it to Mission Control.
    await sheet.getByRole("textbox").fill("Summarise yesterday's failed runs");
    await sheet.getByRole("radio", { name: "Run now" }).click();
    await expect(sheet.getByText("Ready to send to Mission Control.")).toBeVisible();
    await page.screenshot({ path: `${out}/${width}-6-run-now-mission.png` });
    // System Health Check is on the start list (2026-12-05), so Run now starts it in n8n.
    await sheet.getByRole("tab", { name: /tasks/ }).click();
    await sheet.getByRole("radio", { name: /System Health Check/ }).click();
    await sheet.getByRole("button", { name: /Next: options/ }).click();
    await sheet.getByRole("textbox").fill("");
    await sheet.getByRole("radio", { name: "Run now" }).click();
    await expect(sheet.getByText("Ready to run now.")).toBeVisible();
    await page.screenshot({ path: `${out}/${width}-6b-run-now-health-check.png` });
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();

    // A workflow on the signed n8n start list: Run now opens its fill-in form (nothing is sent here).
    await goTo(page, "Agents");
    await page.locator('.reg-row[data-id="commerce-operations-manager"]').click();
    await settle(page, 1);
    await page.locator(".run-btn:visible").first().click();
    const direct = sheet.getByRole("radio", { name: /Run Design Run/ });
    await direct.click();
    await sheet.getByRole("button", { name: /Next: options/ }).click();
    await sheet.getByRole("radio", { name: "Run now" }).click();
    await expect(sheet.getByText("Ready to run now.")).toBeVisible();
    await page.screenshot({ path: `${out}/${width}-7-run-now-n8n.png` });
    await sheet.getByRole("button", { name: "Next: fill in and run" }).click();
    await expect(sheet.locator(".n8n-start")).toBeVisible();
    await page.screenshot({ path: `${out}/${width}-8-n8n-form.png` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  });

// Khaneil, 2026-12-05: in Safari the sheet opened clipped behind the Roster profile (a sticky, scrolling
// panel). The sheet now renders on <body>; this checks it sits on top of everything on the Roster tab.
test("Run sheet on top of the Roster profile", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1512, height: 945 });
  await openAtlas(page);
  await goTo(page, "Agents");
  await page.getByRole("tab", { name: "Roster" }).click();
  await page.getByText("Andre Thompson").first().click();
  await settle(page, 1);
  await page.locator(".run-btn:visible").first().click();
  const sheet = page.getByRole("dialog", { name: /Run a task/ });
  await expect(sheet).toBeVisible();
  const box = (await sheet.boundingBox())!;
  const onTop = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest(".run-sheet"), [box.x + box.width / 2, box.y + 24]);
  expect(onTop).toBe(true);
  await page.screenshot({ path: `${out}/1512-9-roster.png` });
});
