import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";

// The Gemini Journey card (layout A) with /api/intelligence answered by a stub of today's real state: no key,
// nothing run. Also the switched-off and working states. Screenshots go to visual/out/gemini/ (not baselines).
const OUT = join(import.meta.dirname, "out", "gemini");

const status = (over: Record<string, unknown> = {}) => ({
  configured: { key: false, freeTierConfirmed: false, switchOn: false, enabledInAtlas: true, switchReason: "" },
  freeTierEvidence: { confirmedByOwner: false, seenFromGoogle: null, seenAt: null },
  models: [
    { slot: "light", model: "gemini-3.5-flash-lite", free: true, limits: { rpm: 5, tpm: 100000, rpd: 50, verified: false }, usedToday: 0, usedMinute: 0 },
    { slot: "advanced, code, frontier", model: "gemini-3.8-flash", free: true, limits: { rpm: 5, tpm: 100000, rpd: 50, verified: false }, usedToday: 0, usedMinute: 0 },
  ],
  pilot: [],
  today: { done: 0, failed: 0, denied: 0, deferred: 0, reserved: 0, inputTokens: 0, outputTokens: 0, avgLatencyMs: null },
  lastSuccess: null, lastHealth: null,
  costUsd: { estimated: 0, confirmed: null, note: "Free tier: Atlas records $0. Confirmed cost would come from Google Cloud billing, and the project has no billing account." },
  ...over,
});

async function stub(page: Page, gemini: unknown) {
  await page.route("**/api/intelligence", (route) => route.fulfill({ status: 200, json: { configured: true, gemini } }));
}

async function open(page: Page) {
  await openAtlas(page);
  await goTo(page, "API");
  // The API page links to Provider usage (the Usage view), where the Gemini card sits under Spend caps.
  await page.getByText(/^\s*Provider usage/).first().click();
  await settle(page);
  const card = page.getByRole("region", { name: "Gemini, free tier" });
  await card.scrollIntoViewIfNeeded();
  return card;
}

for (const [name, size] of [["desktop", { width: 1512, height: 982 }], ["iphone", { width: 390, height: 844 }]] as const) {
  test(`Gemini card, not set up, ${name}`, async ({ page }) => {
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize(size);
    await stub(page, status());
    const card = await open(page);
    await expect(card.getByText("Not yet")).toBeVisible();
    await expect(card.getByText("Not confirmed")).toBeVisible();
    await card.locator("summary").click();
    await expect(card.getByText("Default, unverified").first()).toBeVisible();
    await card.screenshot({ path: join(OUT, `not-set-up-${name}.png`) });
  });

  test(`Gemini card, working, ${name}`, async ({ page }) => {
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize(size);
    await stub(page, status({
      configured: { key: true, freeTierConfirmed: true, switchOn: true, enabledInAtlas: true, switchReason: "" },
      freeTierEvidence: { confirmedByOwner: true, seenFromGoogle: null, seenAt: null },
      lastHealth: { at: "2026-12-18T12:00:00Z", note: "gemini-3.5-flash-lite ok; gemini-3.8-flash ok" },
      lastSuccess: { at: "2026-12-18T12:05:00Z", note: "gemini-3.8-flash benjaire-ops-monitor" },
      today: { done: 1, failed: 0, denied: 0, deferred: 0, reserved: 0, inputTokens: 2100, outputTokens: 900, avgLatencyMs: 6400 },
    }));
    const card = await open(page);
    await expect(card.getByText("Working").first()).toBeVisible();
    await card.screenshot({ path: join(OUT, `working-${name}.png`) });
  });
}
