import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, settle, waitForScene } from "./atlas";

// Living City steps 5 to 8: friends' meetups and city events ("Today in the city"), invitations in City spots, the City
// life settings, and the Lifestyle section in the Workday tab. Review shots, not baselines:
// SOCIAL_SHOTS=<dir> npx playwright test -c visual/local-chromium.config.ts visual/living-city-social.visual.ts
const out = process.env.SOCIAL_SHOTS ?? "";
test.skip(!out, "Set SOCIAL_SHOTS to a folder to take these review shots");

const AT = Date.parse("2026-12-04T22:40:00Z"); // Friday 5:40 PM in New York: the Friday social is on

async function open(page: Page, width: number) {
  await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
  await openAtlas(page, { time: AT, storage: { mapInside: false, timeZone: "America/New_York", "registry-prefs-agents": { view: "all" } } });
  await waitForScene(page);
  await settle(page, 4);
}

for (const width of process.env.SOCIAL_WIDTH ? [Number(process.env.SOCIAL_WIDTH)] : [1512, 390]) {
  test(`Living City social ${width}`, async ({ page }) => {
    test.setTimeout(300_000);
    page.setDefaultTimeout(30_000);
    mkdirSync(out, { recursive: true });
    await open(page, width);
    await page.getByRole("button", { name: /^Agents, \d+ active$/ }).click();
    await settle(page, 3);
    const panel = page.getByRole("dialog", { name: "City agents" });

    await panel.getByRole("button", { name: "Today in the city" }).click();
    const feed = panel.getByRole("group", { name: "Today in the city" });
    await expect(feed).toContainText("Friday social");
    await feed.scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(out, `${width}-1-today.png`) });
    await panel.getByRole("button", { name: "Today in the city" }).click();

    await panel.getByRole("button", { name: "City spots" }).click();
    const spots = panel.getByRole("group", { name: "City spots" });
    // The first spot with room and a free agent with a free friend to invite.
    const spot = spots.getByLabel("1. Pick a spot");
    const agent = spots.getByLabel("2. Pick an agent");
    const spotValues = await spot.locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
    let found = false;
    for (const v of spotValues.slice(0, 6)) {
      await spot.selectOption(v, { timeout: 15_000 });
      if (!(await agent.isEnabled())) continue;
      const count = await agent.locator("option").count();
      for (let i = 1; i < Math.min(count, 6) && !found; i++) {
        await agent.selectOption({ index: i }, { timeout: 15_000 });
        found = (await spots.locator(".ca-invite input[type=checkbox]:not([disabled])").count()) > 0;
      }
      if (found) break;
    }
    const boxes = spots.locator(".ca-invite input[type=checkbox]:not([disabled])");
    if ((await boxes.count()) > 0) await boxes.first().check();
    await spots.scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(out, `${width}-2-invite.png`) });
    await panel.getByRole("button", { name: "City spots" }).click();

    await panel.getByRole("button", { name: "City life" }).click();
    const life = panel.getByRole("group", { name: "City life settings" });
    await expect(life).toContainText("Pace of city life");
    await life.scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(out, `${width}-3-city-life.png`) });

    if (width >= 600) {
      // The Workday tab's Lifestyle section reads the day plan the map published.
      await goTo(page, "Agents");
      await page.getByRole("textbox", { name: "Search agents", exact: true }).fill("agent-operations-lead");
      await settle(page, 1);
      await page.locator('.reg-row[data-id="agent-operations-lead"]').click();
      await settle(page, 1);
      await page.getByRole("tab", { name: "Workday", exact: true }).click();
      await settle(page, 1);
      const section = page.getByRole("region", { name: "Lifestyle" });
      await expect(section).toContainText("Lifestyle · simulated");
      await section.getByRole("button", { name: "Today, likes and friends" }).click();
      await section.scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(out, `${width}-4-workday-lifestyle.png`) });
    }
  });
}
