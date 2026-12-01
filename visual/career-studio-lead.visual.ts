import { test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { goTo, openAtlas, settle } from "./atlas";

// Career Studio Lead (2026-11-29): the Agents directory, the career automations under their owner,
// and the new lead's inspector. Review shots only, into LEAD_SHOTS:
// LEAD_SHOTS=docs/career-studio-lead/after npx playwright test -c visual visual/career-studio-lead.visual.ts
// Runs on the parent commit too, for before shots: the lead's own inspector is skipped there.
test.use({ deviceScaleFactor: 2 });
test.skip(!process.env.LEAD_SHOTS, "Set LEAD_SHOTS to the output folder to take these review shots");
const out = process.env.LEAD_SHOTS ?? "";

for (const width of [1512, 390])
  test(`Career Studio Lead ${width}`, async ({ page }) => {
    test.setTimeout(240_000);
    mkdirSync(out, { recursive: true });
    await page.setViewportSize({ width, height: width > 600 ? 1000 : 844 });
    await openAtlas(page, { storage: { "registry-prefs-agents": { view: "all" } } });
    await goTo(page, "Agents");
    await settle(page, 2);
    await page.screenshot({ path: `${out}/agents-${width}.png` });
    // The two career automations, grouped under their owner.
    await page.getByText("Career Opportunity Researcher").first().scrollIntoViewIfNeeded();
    await settle(page, 1);
    await page.screenshot({ path: `${out}/career-rows-${width}.png` });

    for (const id of ["career-studio-lead"]) {
      const row = page.locator(`.reg-row[data-id="${id}"]`);
      if (!(await row.count())) continue;
      await row.first().scrollIntoViewIfNeeded();
      await row.first().click();
      await settle(page, 2);
      await page.screenshot({ path: `${out}/${id}-${width}.png` });
      await page.keyboard.press("Escape");
      await settle(page, 1);
    }
  });
