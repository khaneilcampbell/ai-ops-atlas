import { test, expect, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { openAtlas, settle, waitForScene, selectBuilding } from "./atlas";

/**
 * Agent Interaction Engine, Strategy Center chairs: the full chair lifecycle at desktop and iPhone width. Select a
 * chair (gold outline, action ring), choose an agent, Sit Down: the agent walks in from the door around the table
 * and sits; then Work files a real Task Center task (queued, nothing runs) and the activity queue shows it; then
 * Stand Up frees the seat.
 *
 * Run: INTERACTION_SHOTS=1 SHOT_DIR=... npx playwright test -c visual/local-chromium.config.ts interaction
 */
const out = process.env.SHOT_DIR ?? "artifacts/interaction";
test.use({ actionTimeout: 30_000 });
test.skip(!process.env.INTERACTION_SHOTS, "Screenshots on request only (INTERACTION_SHOTS=1).");

/** Lets the scene run for `seconds` of page time, a fifth of a second per step, drawing between steps. */
async function advance(page: Page, seconds: number) {
  for (let t = 0; t < seconds; t += 0.2) {
    await page.clock.fastForward(170);
    await page.clock.runFor(34);
  }
}

async function intoStrategyCenter(page: Page) {
  await selectBuilding(page, "Atlas Command Center");
  await settle(page, 3);
  await page.getByRole("button", { name: "Enter building", exact: true }).click();
  await page.clock.runFor(1200); await settle(page, 4); await waitForScene(page);
  await page.getByRole("navigation", { name: "Choose Atlas Command Center floor" }).getByRole("button", { name: "Floor 2", exact: true }).click();
  await settle(page, 4); await waitForScene(page);
  await page.getByRole("button", { name: /Enter Atlas Strategy Center/ }).click();
  await settle(page, 6); await waitForScene(page); await settle(page, 4);
  await expect(page.getByRole("region", { name: "Atlas Strategy Center interior" })).toBeVisible();
}

for (const vp of [{ w: 1512, h: 945, tag: "1512" }, { w: 390, h: 844, tag: "390" }]) {
  test(`chair interaction lifecycle at ${vp.tag}`, async ({ page }) => {
    test.setTimeout(900_000);
    mkdirSync(out, { recursive: true });
    await page.setViewportSize({ width: vp.w, height: vp.h });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await openAtlas(page, { light: "day", storage: { labs: { strategyCenter: true }, graphicsPreset: "balanced" } });
    await waitForScene(page); await settle(page, 2);
    await intoStrategyCenter(page);
    await page.screenshot({ path: `${out}/${vp.tag}-0-room.png` });

    // 1. Select a chair: gold outline, the action ring and the chair panel with occupancy.
    // On the phone the far tags crowd together, so tap the near side chair itself, as a thumb would.
    if (vp.tag === "1512") await page.locator(".sc-tag").nth(11).click();
    else await page.mouse.click(28, 548); await settle(page, 3);
    await expect(page.getByRole("menu", { name: /Actions for Chair/ })).toBeVisible();
    await expect(page.locator(".ix-occ")).toContainText("Open");
    await page.screenshot({ path: `${out}/${vp.tag}-1-chair-menu.png` });

    // 2. Choose an agent and Sit Down.
    await page.getByRole("listbox", { name: "Choose an agent" }).getByRole("option").first().click(); await settle(page, 2);
    await page.screenshot({ path: `${out}/${vp.tag}-2-agent-chosen.png` });
    await page.getByRole("menuitem", { name: /Sit Down/ }).click(); await settle(page, 2);
    await advance(page, 3);
    await page.screenshot({ path: `${out}/${vp.tag}-3-walking.png` });
    await advance(page, 14); await settle(page, 2);
    await expect(page.locator(".ix-queue .ix-state")).toHaveText("Sitting");
    await page.screenshot({ path: `${out}/${vp.tag}-4-seated.png` });

    // 3. Occupancy: a second agent can't take the same chair.
    await page.locator(".ix-queue .sc-x").click(); await settle(page, 1);
    await page.locator(".ix-figure-tag").first().click(); await settle(page, 2);
    await page.getByRole("listbox", { name: "Choose an agent" }).getByRole("option").nth(1).click(); await settle(page, 2);
    await expect(page.getByRole("menuitem", { name: /Sit Down/ })).toHaveAttribute("aria-disabled", "true");
    await page.screenshot({ path: `${out}/${vp.tag}-5-occupied.png` });

    // 4. Work: the seated agent gets a real (queued) Task Center task and waits for it.
    await page.getByRole("listbox", { name: "Choose an agent" }).getByRole("option").first().click(); await settle(page, 2);
    await page.getByRole("menuitem", { name: "Work", exact: true }).click(); await settle(page, 2);
    await page.screenshot({ path: `${out}/${vp.tag}-6-work-form.png` });
    await page.getByRole("button", { name: "Create task and sit down" }).click(); await settle(page, 4);
    await advance(page, 2); await settle(page, 2);
    await expect(page.locator(".ix-queue .ix-state")).toHaveText("Waiting");
    await expect(page.locator(".ix-task")).toContainText("Queued");
    await page.screenshot({ path: `${out}/${vp.tag}-7-work-waiting.png` });

    // 5. Stand Up waits behind the work; cancelling the work lets it stand and free the seat.
    await page.locator(".ix-cancel").click(); await settle(page, 2);
    await expect(page.locator(".ix-queue .ix-state")).toHaveText("Sitting");
    await page.locator(".ix-figure-tag").first().click(); await settle(page, 2);
    await page.getByRole("listbox", { name: "Choose an agent" }).getByRole("option").first().click(); await settle(page, 1);
    await page.getByRole("menuitem", { name: /Stand Up/ }).click(); await settle(page, 2);
    await advance(page, 4); await settle(page, 2);
    await expect(page.locator(".ix-queue .ix-state")).toHaveText("Idle");
    await page.screenshot({ path: `${out}/${vp.tag}-8-after-cancel.png` });
    expect(errors).toEqual([]);
  });
}
