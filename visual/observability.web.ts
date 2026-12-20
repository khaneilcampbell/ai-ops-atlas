import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { openAtlas, selectBuilding, settle } from "./atlas";

// Observability Center Journey (layout A, OBS-001) in the Air Traffic tower's panel, with /api/observability
// answered by a stub shaped like production on Dec 18. Screenshots go to visual/out/observability/ (not baselines).
const OUT = join(import.meta.dirname, "out", "observability");
const BUILDING = process.env.OBS_BUILDING ?? "Atlas Airport Control Tower";

const rate = (numerator: number, denominator: number) => ({ numerator, denominator, value: denominator ? numerator / denominator : null, sampleOk: denominator >= 10, definition: "" });
const tm = (assigned: number, completed: number, failed: number, cost: number) => ({ assigned, completed, failed, completion: rate(completed, completed + failed), firstAttempt: rate(completed, completed), retried: rate(0, completed), queueWaitMs: null, activeMs: null, costUsd: cost });
const summary = {
  at: "2026-12-18T13:00:00.000Z",
  windowDays: 90,
  metrics: {
    window: { from: "2026-09-19T13:00:00.000Z", to: "2026-12-18T13:00:00.001Z" },
    missions: { total: 3, open: 1, completed: 1, failed: 0, cancelled: 1, blocked: 1 },
    verifiedSuccess: rate(0, 1),
    pendingVerification: 1,
    tasks: { ...tm(27, 12, 1, 1.79), firstAttempt: rate(11, 12), retried: rate(1, 7), queueWaitMs: { p50: 9_544_983, p90: 55_848_008, n: 7 } },
    departments: { business_operations: tm(11, 4, 1, 0.8), agent_operations: tm(10, 5, 0, 0), product_growth: tm(4, 2, 0, 0.44), financial_intelligence: tm(2, 1, 0, 0.54) },
    agents: { "agent-operations-lead": tm(6, 3, 0, 0), "benjaire-ops-monitor": tm(4, 1, 1, 0.52), "benjaire-product-lab": tm(5, 3, 0, 0.68), "benjaire-inquiry-manager": tm(4, 2, 0, 0.04), owner: tm(4, 2, 0, 0), "trade-desk": tm(2, 1, 0, 0.54) },
    unavailable: ["Approval waiting time: x", "Time to first token: x", "Live retrieval recall: x"],
  },
  attention: [{ code: "ATLAS-008", state: "BLOCKED", failedTasks: [{ agent: "benjaire-ops-monitor", attempts: 3, at: "2026-12-18T12:33:54Z" }] }],
  runtimeReady: false,
  telemetry: { state: "unknown", detail: "Off: no copy goes to Langfuse (ATLAS_TELEMETRY isn't on). Atlas's own records are unaffected.", monthSent: 0, cap: 1500 },
  gateway: [{ provider: "anthropic", state: "denied", n: 3, last: "2026-12-09T08:39:49Z" }],
};

async function open(page: Page) {
  await page.route("**/api/observability", (route) => route.fulfill({ status: 200, json: summary }));
  await openAtlas(page);
  // The tower is one of the Airport's buildings: select the Airport, then the tower in its panel.
  await selectBuilding(page, "Atlas Airport");
  await page.locator(".panel-body").getByText(BUILDING).first().click();
  await settle(page, 3);
  return page.getByRole("region", { name: "Is Atlas working?" });
}

for (const [name, size] of [["desktop", { width: 1512, height: 982 }], ["iphone", { width: 390, height: 844 }]] as const) {
  test(`Observability Journey, ${name}`, async ({ page }) => {
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize(size);
    const card = await open(page);
    await card.scrollIntoViewIfNeeded();
    await expect(card.getByText("0 of 1 mission")).toBeVisible();
    await expect(card.getByText("1 blocked mission")).toBeVisible();
    // On a phone the panel is a bottom sheet whose header stays on top, so take what the screen shows.
    const shot = (file: string) => name === "iphone" ? page.screenshot({ path: join(OUT, file) }) : card.screenshot({ path: join(OUT, file) });
    await shot(`journey-${name}.png`);
    await card.locator("summary").click();
    await card.locator("details table").scrollIntoViewIfNeeded();
    await shot(`journey-details-${name}.png`);
  });
}
