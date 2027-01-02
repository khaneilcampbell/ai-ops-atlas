import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas } from "./atlas";

// Fix with Claude: Mission Control's next-step items and Intel → Production's failing workflows (moved there
// from Mission Control on 2026-12-22) each get a button that opens the Journey dialog (ATLAS-FIX-001, design C):
// Open in Claude Code (a pre-filled claude.ai/code session), Copy prompt, and Create GitHub issue as a separate link. Screenshots go to visual/out/fix-with-claude/ for review.
const OUT = join(import.meta.dirname, "out", "fix-with-claude", process.env.FIX_PHASE ?? "after");
const shot = async (page: Page, name: string, selector: string) => {
  mkdirSync(OUT, { recursive: true });
  await page.locator(selector).first().scrollIntoViewIfNeeded();
  await page.locator(selector).first().screenshot({ path: join(OUT, `${name}.png`), animations: "disabled", caret: "hide" });
};
const SHOTS_ONLY = !!process.env.FIX_PHASE && process.env.FIX_PHASE !== "after";

async function open(page: Page) {
  await openAtlas(page, { storage: { "mission-tab": "overview" } });
  await goTo(page, "Mission");
}

async function expectFocusButton(page: Page) {
  await expect(page.locator(".mission-focus .fix-claude").first()).toBeVisible();
}

async function expectFailingButton(page: Page) {
  const failing = page.locator(".mc-failing .fix-claude").first();
  await expect(failing).toBeVisible();
  expect(await failing.getAttribute("href")).toBeNull();
}

async function openDialog(page: Page) {
  await page.locator(".mc-failing .fix-claude").first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  return dialog;
}

async function expectDialog(page: Page) {
  const dialog = await openDialog(page);
  const go = new URL((await dialog.locator(".fix-go").getAttribute("href"))!);
  expect(go.origin + go.pathname).toBe("https://claude.ai/code");
  expect(go.searchParams.get("repositories")).toBe("khaneilcampbell/benjaire.com");
  expect(go.searchParams.get("prompt")).toContain("----- BEGIN ATLAS DATA -----");
  expect(go.searchParams.get("prompt")).toContain("Repository: khaneilcampbell/benjaire.com");
  const issue = new URL((await dialog.getByText("Create GitHub issue instead").getAttribute("href"))!);
  expect(issue.pathname).toBe("/khaneilcampbell/ai-ops-atlas/issues/new");
  expect(issue.searchParams.get("labels")).toBe("claude-fix");
  await expect(dialog.getByRole("button", { name: "Copy prompt" })).toBeVisible();
  return dialog;
}

async function expectWithinPhone(page: Page) {
  for (const b of await page.locator(".fix-claude").all()) {
    const box = (await b.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  }
}

test("failing workflows and next steps offer Fix with Claude", async ({ page }) => {
  await open(page);
  if (!SHOTS_ONLY) await expectFocusButton(page);
  await shot(page, "desktop-focus", ".mission-focus");
  await goTo(page, "Production");
  if (!SHOTS_ONLY) await expectFailingButton(page);
  await shot(page, "desktop-failing", ".mc-failing");
  if (!SHOTS_ONLY) {
    const dialog = await expectDialog(page);
    await shot(page, "desktop-dialog", ".fix-journey");
    await dialog.locator("summary").click();
    await shot(page, "desktop-dialog-details", ".fix-journey");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  }
});

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("the buttons fit the phone layout", async ({ page }) => {
    await open(page);
    if (!SHOTS_ONLY) {
      await expectFocusButton(page);
      await expectWithinPhone(page);
    }
    await shot(page, "phone-focus", ".mission-focus");
    await goTo(page, "Production");
    if (!SHOTS_ONLY) {
      await expectFailingButton(page);
      await expectWithinPhone(page);
    }
    await shot(page, "phone-failing", ".mc-failing");
    if (!SHOTS_ONLY) {
      const dialog = await expectDialog(page);
      const box = (await dialog.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
      await page.screenshot({ path: join(OUT, "phone-dialog.png"), animations: "disabled", caret: "hide" });
    }
  });
});

test.describe("Mac", () => {
  test.use({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/20.0 Safari/605.1.15" });

  test("the primary button opens the Claude desktop app, with the browser as backup", async ({ page }) => {
    await open(page);
    await goTo(page, "Production");
    await page.locator(".mc-failing .fix-claude").first().click();
    const dialog = page.getByRole("dialog");
    const go = (await dialog.locator(".fix-go").getAttribute("href"))!;
    expect(go.startsWith("claude://code/new?q=")).toBe(true);
    expect(decodeURIComponent(go.slice("claude://code/new?q=".length))).toContain("Repository: khaneilcampbell/benjaire.com");
    expect(new URL(go.replace("claude://", "https://x/")).searchParams.get("folder")).toBe("/Users/khaneil/Documents/GitHub/ai-ops-atlas");
    await expect(dialog.getByLabel("Atlas folder on this Mac")).toHaveValue("/Users/khaneil/Documents/GitHub/ai-ops-atlas");
    await expect(dialog.locator(".fix-go")).toHaveText(/Open in the Claude app/);
    const web = new URL((await dialog.getByRole("link", { name: "Open in browser" }).getAttribute("href"))!);
    expect(web.origin + web.pathname).toBe("https://claude.ai/code");
    await shot(page, "mac-dialog", ".fix-journey");
  });
});

test.describe("iPhone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 20_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/20.0 Mobile/15E148 Safari/604.1" });

  test("the primary button opens the Claude iOS app with the repository", async ({ page }) => {
    await open(page);
    await goTo(page, "Production");
    await page.locator(".mc-failing .fix-claude").first().click();
    const dialog = page.getByRole("dialog");
    const go = new URL((await dialog.locator(".fix-go").getAttribute("href"))!);
    expect(go.origin + go.pathname).toBe("https://claude.ai/code/new");
    expect(go.searchParams.get("repo")).toBe("khaneilcampbell/benjaire.com");
    await expect(dialog.locator(".fix-go")).toHaveText(/Open in the Claude app/);
    await page.screenshot({ path: join(OUT, "iphone-dialog.png"), animations: "disabled", caret: "hide" });
  });
});
