// The Mac app (Khaneil, 2026-12-22: the Mac app is the main priority): Mission Control keeps only mission work,
// Intel → Production shows website management and autonomous operations with the emergency stop, Needs you's
// stop lands there, Activity shows the numbers and Business → Leads & customers shows client inquiries.
//   npx playwright test -c visual/production-mac.config.ts
import { expect, test } from "@playwright/test";
import { goTo, settle } from "./atlas";
import { openMacAtlas } from "./macBridge";
test("Mac app: Mission holds mission work; Production holds websites and the emergency stop", async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 1512, height: 982 });
  await page.addInitScript(() => {
    type Shell = { invoke: (cmd: string, args?: unknown) => Promise<unknown> };
    let inner: Shell | undefined;
    Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, get: () => inner, set: (v: Shell) => {
      const invoke = v.invoke;
      v.invoke = async (cmd: string, args?: unknown) => cmd === "live_inquiries" ? { inquiries: [{ id: "inq-00000001", received_at: "2026-10-27T10:00:00Z", name: "Maya", email: "maya@northpeak.example", company: "North Peak", category: "website", category_label: "Website project", message: "Hi", host: "benjaire.com" }], configured: true } : invoke(cmd, args);
      inner = v;
    } });
  });
  await openMacAtlas(page, {});
  await goTo(page, "Mission");
  await expect(page.locator(".mc-fold")).toHaveCount(3);
  await expect(page.locator("#website-management")).toHaveCount(0);
  await goTo(page, "Production");
  await expect(page.getByRole("heading", { name: "Production", level: 1 })).toBeVisible();
  await expect(page.locator("#website-management")).toBeVisible();
  await expect(page.locator("#autonomous-operations")).toBeVisible();
  await expect(page.locator("#autonomous-operations").getByRole("button", { name: "Emergency stop" })).toBeVisible();
  await goTo(page, "Mission");
  await page.locator(".needs-open").first().click();
  await settle(page);
  await page.locator(".needs-stop").click();
  for (let i = 0; i < 20; i++) await settle(page, 1);
  await expect(page.locator("#autonomous-operations")).toBeInViewport();
  await goTo(page, "Activity");
  await expect(page.locator(".workspace-numbers")).toBeVisible();
  await goTo(page, "Business");
  await page.getByRole("tab", { name: "Leads & customers" }).click();
  await settle(page);
  for (let i = 0; i < 10; i++) await settle(page, 1);
  await expect(page.locator("#client-inquiries")).toBeVisible();
  expect(errors).toEqual([]);
});
