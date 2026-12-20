import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";
import { NOW } from "./github";

// The ChatGPT advisor card (Journey layout, mockup C) with /api/context-bridge answered by a stub:
// connected, two questions today (one refused), Mac device linked. Checks the three answers, the
// switches, the log, the two-click disconnect and the error state. Screenshots go to
// visual/out/advisor/ (not baselines). Run with: npx playwright test -c visual/advisor.config.ts
const OUT = join(import.meta.dirname, "out", "advisor");
const at = (m: number) => new Date(NOW - m * 60_000).toISOString();

function status(revoked: boolean) {
  return {
    state: revoked ? "revoked" : "connected",
    domains: [
      { id: "agents", label: "Agents", description: "Agent profiles, owners, declared capabilities", enabled: true },
      { id: "missions", label: "Missions", description: "Mission status, steps, approvals and evidence", enabled: true },
      { id: "commerce", label: "Business metrics", description: "Stripe-verified totals only, no buyer details", enabled: true },
      { id: "academy", label: "Academy", description: "Agent competencies and graded assessments", enabled: true },
      { id: "memory", label: "Agent memory", description: "Reviewed agent memory, secrets refused", enabled: false },
    ],
    lastSuccess: at(12),
    recent: [
      { at: at(12), method: "tools/call", tool: "get_mission_status", ok: 1, code: null },
      { at: at(20), method: "tools/call", tool: "get_strategic_goals", ok: 0, code: "domain_disabled" },
      { at: at(21), method: "tools/list", tool: null, ok: 1, code: null },
    ],
    mac: { devices: [{ id: "d1", label: "Mac", createdAt: at(600), revokedAt: null, lastSeenAt: at(4) }], categories: [{ id: "app_build", label: "App version", description: "The installed Atlas version, build and when it last updated.", enabled: true }] },
    blockers: [],
    revokedAt: revoked ? at(0) : null,
  };
}

async function stub(page: Page, fail = false) {
  let revoked = false;
  await page.route("**/api/context-bridge", async (route) => {
    if (fail) return route.fulfill({ status: 503, json: { message: "No D1 binding, so settings can't be saved." } });
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON() as { revoke?: boolean; restore?: boolean };
      if (body.revoke) revoked = true;
      if (body.restore) revoked = false;
    }
    return route.fulfill({ status: 200, json: status(revoked) });
  });
}

for (const [name, size] of [["desktop", { width: 1512, height: 982 }], ["iphone", { width: 390, height: 844 }]] as const) {
  test(`ChatGPT advisor card, ${name}`, async ({ page }) => {
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize(size);
    await stub(page);
    await openAtlas(page);
    await goTo(page, "Connections");
    const card = page.getByRole("region", { name: "ChatGPT advisor" });
    await card.scrollIntoViewIfNeeded();
    await expect(card.getByText("Yes, read-only, signed in as you")).toBeVisible();
    await expect(card.getByText("Agents, Missions, Business metrics, Academy")).toBeVisible();
    await expect(card.getByText("2 questions today, 1 refused")).toBeVisible();
    await settle(page, 1);
    await card.screenshot({ path: join(OUT, `card-${name}.png`) });

    await card.getByRole("button", { name: "Edit" }).click();
    await expect(card.getByRole("checkbox", { name: "Agent memory" })).not.toBeChecked();
    await card.getByRole("button", { name: "Log" }).click();
    await expect(card.getByText("Refused: domain disabled")).toBeVisible();
    await settle(page, 1);
    await card.screenshot({ path: join(OUT, `card-open-${name}.png`) });

    await card.getByRole("button", { name: "Disconnect" }).click();
    await card.getByRole("button", { name: "Confirm disconnect" }).click();
    await expect(card.getByText("No, you disconnected it. Every call is refused.")).toBeVisible();
    await expect(card.getByRole("button", { name: "Reconnect" })).toBeVisible();
  });
}

test("ChatGPT advisor card, site error", async ({ page }) => {
  await stub(page, true);
  await openAtlas(page);
  await goTo(page, "Connections");
  const card = page.getByRole("region", { name: "ChatGPT advisor" });
  await expect(card.getByRole("alert")).toContainText("No D1 binding");
  await expect(card.getByText("Status unknown")).toBeVisible();
});
