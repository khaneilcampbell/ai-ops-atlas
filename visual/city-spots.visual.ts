import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { openAtlas, settle, waitForScene } from "./atlas";

// City spots (Living City step 4, cityObjects.ts): pick a bench, pick an agent, choose Relax, and the agent walks to
// that bench. Map picture only: nothing is run. Review shots, not baselines:
// SPOTS_SHOTS=<dir> npx playwright test -c visual/local-chromium.config.ts visual/city-spots.visual.ts
const out = process.env.SPOTS_SHOTS ?? "";
test.skip(!out, "Set SPOTS_SHOTS to a folder to take these review shots");

const AT = Date.parse("2026-10-28T14:05:00Z"); // 10:05 in New York: most agents are in their free time

async function open(page: Page, width: number) {
  await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
  await openAtlas(page, { time: AT, storage: { mapInside: false } });
  await waitForScene(page);
  await settle(page, 4);
}

for (const width of process.env.SPOTS_WIDTH ? [Number(process.env.SPOTS_WIDTH)] : [1512, 390]) {
  test(`City spots ${width}`, async ({ page }) => {
    test.setTimeout(900_000);
    mkdirSync(out, { recursive: true });
    await open(page, width);
    await page.getByRole("button", { name: /^Agents, \d+ active$/ }).click();
    await settle(page, 3);
    const panel = page.getByRole("dialog", { name: "City agents" });
    await panel.getByRole("button", { name: "City spots" }).click();
    const spots = panel.getByRole("group", { name: "City spots" });
    await spots.getByLabel("1. Pick a spot").selectOption("park:commons:2");
    const agent = spots.getByLabel("2. Pick an agent");
    const first = agent.locator("option").nth(1);
    const name = (await first.textContent())!.trim();
    await agent.selectOption({ index: 1 });
    await expect(spots).toContainText("A bench on the Commons terrace");
    await page.screenshot({ path: join(out, `${width}-1-picker.png`) });
    await spots.getByRole("button", { name: "Relax" }).click();
    await settle(page, 2);
    await expect(panel).toContainText(`${name} is off to Commons bench 3`);
    await page.screenshot({ path: join(out, `${width}-2-sent.png`) });

    // Follow the agent to the bench.
    await panel.getByRole("searchbox").fill(name);
    await panel.locator("button.ca-row").first().click();
    await settle(page, 2);
    await panel.getByRole("button", { name: "Follow" }).click();
    let there = false;
    for (let i = 0; i < 60 && !there; i++) {
      await page.clock.fastForward(5_000);
      await settle(page, 1);
      there = /Relaxing on Commons bench 3/.test((await panel.locator(".ca-detail").textContent()) ?? "");
    }
    expect(there).toBe(true);
    await settle(page, 3);
    await page.screenshot({ path: join(out, `${width}-3-on-the-bench.png`) });
  });
}
