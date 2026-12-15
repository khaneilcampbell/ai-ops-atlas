import { expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { goTo, openAtlas, settle } from "./atlas";

// Career Execution Agent start form with the resume choice (layout B, Khaneil 2026-12-15): the
// saved resume by default, then "Upload a different one" with a sample PDF read on the device.
// Nothing is sent: the shots stop before Confirm. Screenshots go to visual/out/resume-upload/.
test.use({ deviceScaleFactor: 1 });
const out = process.env.RESUME_UPLOAD_SHOTS ?? "visual/out/resume-upload";

for (const width of [1512, 390])
  test(`resume upload ${width}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(out, { recursive: true });
    await page.setViewportSize({ width, height: 900 });
    await openAtlas(page);
    await goTo(page, "Task Center");
    await page.getByRole("button", { name: "New task" }).first().click();
    await page.getByLabel("Title").fill("Tailor resume for the sample role");
    await page.getByRole("radio", { name: /^Career Application Coordinator/ }).first().dispatchEvent("click");
    const wf = page.locator(".task-field", { hasText: "Workflow" }).locator("select");
    const value = await wf.locator("option", { hasText: "n8n" }).first().getAttribute("value");
    await wf.selectOption(value!);
    await page.getByRole("button", { name: "Create task" }).click();
    await settle(page, 1);
    if (!(await page.getByRole("dialog", { name: "Task details" }).isVisible().catch(() => false))) {
      await page.locator(".task-title", { hasText: "Tailor resume for the sample role" }).first().click();
      await settle(page, 1);
    }
    const start = page.getByRole("button", { name: "Start in n8n" });
    if (!(await start.isVisible().catch(() => false))) return; // main: read-only
    await start.click();
    await page.locator(".n8n-start").scrollIntoViewIfNeeded();
    await settle(page, 1);
    await page.locator(".n8n-start").screenshot({ path: `${out}/saved-${width}.png` });
    await page.getByRole("radio", { name: "Upload a different one" }).check();
    await page.locator(".n8n-start input[type=file]").setInputFiles("visual/fixtures/sample-resume.pdf");
    await expect(page.locator(".start-doc-file")).toBeVisible({ timeout: 20_000 });
    await settle(page, 1);
    await page.locator(".n8n-start").screenshot({ path: `${out}/uploaded-${width}.png` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  });
