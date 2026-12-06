import { expect, test, type Locator, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { goTo, openAtlas, settle } from "./atlas";

// The Amazon FBA pilot on Business > Products: enter three candidates by hand, see which one is ready
// for sample review, record a decision, and check it all survives a reload (device-local storage).
// Screenshots at desktop and phone width go to FBA_PILOT_OUT when FBA_PILOT_SHOTS=1.

const shots = !!process.env.FBA_PILOT_SHOTS;
const out = process.env.FBA_PILOT_OUT ?? "artifacts/fba-pilot";
// The visual clock is frozen at 2026-10-28, so "current" evidence is dated a few days before.
const RECENT = "2026-10-20";
const OLD = "2021-10-04";

async function openProducts(page: Page) {
  await goTo(page, "Business");
  await page.getByRole("tab", { name: "Products" }).click();
  await settle(page, 1);
}

async function shot(page: Page, name: string, target?: Locator) {
  if (!shots) return;
  mkdirSync(out, { recursive: true });
  if (target) await target.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${out}/${name}.png`, fullPage: !target });
}

async function addCandidate(pilot: Locator, name: string, niche: string, diff: string) {
  const form = pilot.locator(".fba-new");
  await form.getByLabel("Candidate").fill(name);
  await form.getByLabel("Niche").fill(niche);
  await form.getByLabel("Proposed differentiation").fill(diff);
  await form.getByRole("button", { name: "Add to shortlist" }).click();
}

async function fillCandidate(card: Locator, evidenceOn: string, costs: Record<string, string>, question: string) {
  if (!(await card.evaluate((d) => (d as HTMLDetailsElement).open))) await card.locator("summary").click();
  for (const kind of ["Demand", "Competition"]) {
    await card.getByLabel("Kind").selectOption({ label: kind });
    await card.getByLabel("Observed on").fill(evidenceOn);
    await card.getByLabel("What it shows").fill(`${kind} observed by hand`);
    await card.getByLabel(/^Source/).fill("Amazon search results");
    await card.getByRole("button", { name: "Add evidence" }).click();
  }
  for (const [label, v] of Object.entries(costs)) await card.getByRole("textbox", { name: label, exact: true }).fill(v);
  await card.getByLabel("Ad cost assumption").fill("$0.90 per click, 1 sale per 10 clicks");
  await card.getByRole("button", { name: "Save costs" }).click();
  await card.getByLabel("New open question").fill(question);
  await card.getByRole("button", { name: "Add", exact: true }).click();
}

const PRICED = { "Estimated selling price": "24.99", "Estimated landed cost per unit": "6.00", "Amazon fees per unit": "7.80", "Ad cost per unit": "3.00" };

for (const [label, size] of [["desktop", { width: 1512, height: 1100 }], ["phone", { width: 390, height: 844 }]] as const) {
  test(`FBA pilot: three candidates, a ready one, a recorded decision (${label})`, async ({ page }) => {
    test.setTimeout(600_000);
    await page.setViewportSize(size);
    page.setDefaultTimeout(30_000);
    await openAtlas(page, { storage: { businessTab: "products", mapMode: "2d" } });
    await openProducts(page);
    const pilot = page.locator(".fba-pilot");
    await expect(pilot).toContainText("Compare three new product candidates");
    await expect(pilot).toContainText("Khaneil");
    await expect(pilot).toContainText("The shortlist is empty");
    await shot(page, `1-empty-${label}`, pilot);

    await addCandidate(pilot, "Magnetic cable organiser", "Desk accessories", "Travel-size, holds 6 cables");
    await addCandidate(pilot, "Silicone sink caddy", "Kitchen organisation", "Drains and folds flat");
    await addCandidate(pilot, "Pet hair roller", "Pet care", "Reusable, no refills");
    await expect(pilot.locator(".fba-new")).toHaveCount(0);

    const cards = pilot.locator(".fba-candidate");
    await fillCandidate(cards.nth(0), RECENT, PRICED, "Can the supplier do custom packaging?");
    await fillCandidate(cards.nth(1), OLD, PRICED, "Is there demand now, not in 2021?");
    await fillCandidate(cards.nth(2), RECENT, { "Estimated selling price": "19.99" }, "What are the Amazon fees?");

    // Ready for sample review is refused while evidence is stale or numbers are unknown.
    await cards.nth(1).getByRole("button", { name: "Ready for sample review" }).click();
    await expect(cards.nth(1)).toContainText("older than 90 days");
    await cards.nth(2).getByRole("button", { name: "Ready for sample review" }).click();
    await expect(cards.nth(2)).toContainText("Amazon fees are unknown");
    await cards.nth(0).getByRole("button", { name: "Ready for sample review" }).click();
    await expect(pilot.locator(".fba-answers")).toContainText("Magnetic cable organiser");
    await shot(page, `2-candidate-${label}`, cards.nth(0));

    const decide = pilot.locator(".fba-decide");
    await decide.getByRole("combobox", { name: /^Candidate/ }).selectOption({ index: 1 });
    await decide.getByRole("combobox", { name: /^Decision/ }).selectOption({ label: "Sample" });
    await decide.getByRole("textbox", { name: /^Why/ }).fill("Only candidate with current demand evidence and $8.19 estimated contribution per unit.");
    await decide.getByRole("button", { name: "Record decision" }).click();
    await expect(pilot.locator(".fba-answers")).toContainText("Sample");
    await pilot.locator(".fba-candidate").evaluateAll((ds) => ds.forEach((d) => ((d as HTMLDetailsElement).open = false)));
    await shot(page, `3-brief-${label}`, pilot.locator(".fba-brief"));
    await shot(page, `4-pilot-${label}`);

    // Device-local storage: everything is still there after a reload.
    await page.reload();
    await settle(page);
    await openProducts(page);
    await expect(pilot.locator(".fba-candidate")).toHaveCount(3);
    await expect(pilot.locator(".fba-answers")).toContainText("Sample");
    await expect(pilot.locator(".fba-brief")).toContainText("$8.19 per unit, estimate");
    await expect(pilot.locator(".fba-brief")).toContainText("Unknown (missing landed cost, Amazon fees, ad cost)");
  });
}
