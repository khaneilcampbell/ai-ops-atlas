import { expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { goTo, openAtlas, settle } from "./atlas";

// Intel → Explorer, the Intelligence Explorer (2026-12-08). Screenshots only, into
// visual/out/explorer/ (EXPLORER_SHOTS overrides), not baselines. Before the Explorer tab exists it
// shoots the page Intel opens on instead, as the "before" picture.
test.use({ deviceScaleFactor: 1 });
const out = process.env.EXPLORER_SHOTS ?? "visual/out/explorer";

async function tallShot(page: import("@playwright/test").Page, width: number, path: string) {
  const tall = await page.evaluate(() => Math.max(...[...document.querySelectorAll("*")].map((e) => e.scrollHeight)));
  await page.setViewportSize({ width, height: Math.min(tall + 120, 6000) });
  await settle(page, 1);
  await page.screenshot({ path });
  await page.setViewportSize({ width, height: 900 });
}

for (const width of [1512, 390])
  test(`Intelligence Explorer ${width}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(out, { recursive: true });
    await page.setViewportSize({ width, height: 900 });
    await openAtlas(page);
    await goTo(page, "Intel");
    await settle(page, 1);
    const ready = await page.getByRole("heading", { name: "Intelligence Explorer" }).count();
    await tallShot(page, width, `${out}/explorer-${width}.png`);
    if (!ready) return;

    await expect(page.getByRole("tab", { name: "Architecture" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tab", { name: "System Health" })).toBeEnabled();
    // Open a domain on the map, then trace one part.
    await page.locator(".ix-domain", { hasText: "AI Agent Network" }).click();
    await settle(page, 1);
    await page.screenshot({ path: `${out}/explorer-domain-${width}.png` });
    await page.locator(".ix-node").first().click();
    await expect(page.locator(".ix-inspect h2")).not.toHaveText("Pick a part");
    await settle(page, 1);
    await tallShot(page, width, `${out}/explorer-selected-${width}.png`);

    // Search finds an agent and the inspector names its state.
    await page.getByRole("searchbox", { name: "Search the graph" }).fill("Priya");
    await page.locator(".ix-list .ix-row").first().click();
    await expect(page.locator(".ix-inspect .ix-state")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);

    // Each focused view draws columns over the same graph, keeping the picked part.
    for (const [tab, slug] of [["Agent Network", "agents"], ["Memory & Knowledge", "memory"], ["Execution Flows", "flows"], ["Mission Intelligence", "missions"], ["System Health", "health"]] as const) {
      await page.getByRole("tab", { name: tab }).click();
      await expect(page.locator(".ix-lane-title, .ix-health").first()).toBeVisible();
      await settle(page, 1);
      await page.screenshot({ path: `${out}/explorer-${slug}-${width}.png`, fullPage: false, clip: await page.locator(".ix-console").boundingBox() ?? undefined });
    }

    // The optional 3D view draws the same graph.
    await page.getByRole("tab", { name: "Architecture" }).click();
    await page.getByRole("button", { name: "3D", exact: true }).click();
    await expect(page.locator(".ix-3d canvas")).toBeVisible({ timeout: 60_000 });
    await settle(page, 3);
    await page.screenshot({ path: `${out}/explorer-3d-${width}.png`, clip: await page.locator(".ix-console").boundingBox() ?? undefined });
  });

test("Flows opens a step in the Explorer", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1512, height: 900 });
  await openAtlas(page, { storage: { "registry-prefs-automations": { sub: "flows", board: true } } });
  await goTo(page, "Automations");
  await settle(page, 1);
  await expect(page.getByRole("tab", { name: "Flows" })).toHaveAttribute("aria-selected", "true");
  const go = page.getByRole("button", { name: "Open in INTEL" });
  const step = (await page.locator(".flows-step h2").first().textContent())?.trim() ?? "";
  await go.first().click();
  await expect(page.getByRole("heading", { name: "Intelligence Explorer" })).toBeVisible();
  // The same automation opens in the inspector (the Explorer may show its full title).
  await expect(page.locator(".ix-inspect h2")).toContainText(step.split(" ")[0]);
  await settle(page, 1);
  await page.screenshot({ path: `${out}/explorer-from-flows-1512.png` });
  expect(step.length).toBeGreaterThan(0);
});
