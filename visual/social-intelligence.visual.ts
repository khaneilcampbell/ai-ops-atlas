import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, settle, waitForScene } from "./atlas";

// Social Intelligence, Phase 1: City intelligence settings inside City life, then the Social intelligence section in
// Intel → Intelligence (after the map has worked out today's meetups). Review shots, not baselines:
// SI_SHOTS=<dir> npx playwright test -c visual/local-chromium.config.ts visual/social-intelligence.visual.ts
const out = process.env.SI_SHOTS ?? "";
test.skip(!out, "Set SI_SHOTS to a folder to take these review shots");

const AT = Date.parse("2026-12-04T22:40:00Z"); // Friday 5:40 PM in New York: the Friday social is on

async function open(page: Page, width: number) {
  await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
  await openAtlas(page, { time: AT, storage: { mapInside: false, timeZone: "America/New_York" } });
  await waitForScene(page);
  await settle(page, 4);
}

for (const width of process.env.SI_WIDTH ? [Number(process.env.SI_WIDTH)] : [1512, 390]) {
  test(`Social intelligence ${width}`, async ({ page }) => {
    test.setTimeout(300_000);
    page.setDefaultTimeout(30_000);
    mkdirSync(out, { recursive: true });
    await open(page, width);
    await page.getByRole("button", { name: /^Agents, \d+ active$/ }).click();
    await settle(page, 3);
    const panel = page.getByRole("dialog", { name: "City agents" });
    await panel.getByRole("button", { name: "City life" }).click();
    const ci = panel.getByRole("group", { name: "City intelligence settings" });
    await expect(ci).toContainText("When agents meet, they share");
    await ci.scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(out, `${width}-1-city-intelligence.png`) });
    await ci.locator("summary", { hasText: "Limits and quiet hours" }).click();
    await ci.scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(out, `${width}-1b-limits-open.png`) });
    await page.keyboard.press("Escape");

    await goTo(page, "Intelligence");
    const section = page.locator("section.si");
    await expect(section).toContainText("Social intelligence");
    const top = async (sel: ReturnType<Page["locator"]>) => {
      await sel.evaluate((el) => el.scrollIntoView({ block: "start" }));
      await settle(page, 1);
    };
    await top(section);
    await page.screenshot({ path: join(out, `${width}-2-section.png`) });
    for (const name of ["Conversation feed", "Opportunities"]) await section.locator("summary", { hasText: name }).click();
    await top(section.locator("summary", { hasText: "Conversation feed" }));
    await page.screenshot({ path: join(out, `${width}-3-feed.png`) });
    await top(section.locator("summary", { hasText: "Opportunities" }));
    await page.screenshot({ path: join(out, `${width}-3-opportunities.png`) });
    for (const name of ["Conversation feed", "Opportunities", "Knowledge network", "What Atlas learned"]) await section.locator("summary", { hasText: name }).click();
    await top(section.locator("summary", { hasText: "Knowledge network" }));
    await page.screenshot({ path: join(out, `${width}-4-network-learning.png`) });
  });
}
