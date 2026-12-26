// One attention model (ATLAS-UX-002, Dec 24): in the Mac app's build, every global count (the Needs
// you button, the Mission Control badge on the switch, the iPhone tabs), the drawer and Mission
// Control's Today list show the same number, from the same records, at desktop and iPhone width.
// Cases: nothing waits, several wait, the same approval reached through two sources, a source that
// can't be reached, and an approval made in place.
//   npx playwright test -c visual/attention-model.config.ts
// Screenshots go to visual/out/attention-model/ (ATTENTION_SHOTS overrides).
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { goTo, settle } from "./atlas";
import { openMacAtlas } from "./macBridge";
import { NOW } from "./github";

const OUT = process.env.ATTENTION_SHOTS ?? join(import.meta.dirname, "out", "attention-model");
const iso = (ms: number) => new Date(ms).toISOString();
const HOUR = 3_600_000;

const base = {
  objective: "", desiredOutcome: null, sponsor: "khaneil", stateReason: null, priority: "normal", autonomy: "L1", spentUsd: 0, deadline: null, constraints: [], partial: false,
  plan: null, planProblems: [], goalId: "g1", tasks: [], completedAt: null,
};
const plan = {
  ...base, id: "m-atlas-009", code: "ATLAS-009", title: "Etsy listing refresh", coordinator: "benjaire-ops-monitor", state: "AWAITING_APPROVAL", mode: "live", budgetUsd: 3,
  approvalId: "ap-plan", progress: { done: 0, total: 4, blocked: 0, awaitingApproval: 0 }, createdAt: iso(NOW - 2 * HOUR), updatedAt: iso(NOW - 2 * HOUR),
};
const review = {
  ...base, id: "m-atlas-008", code: "ATLAS-008", title: "Competitor price scan", coordinator: "agent-operations-lead", state: "REVIEW", mode: "live", budgetUsd: 1,
  approvalId: null, progress: { done: 3, total: 3, blocked: 0, awaitingApproval: 0 }, createdAt: iso(NOW - 30 * HOUR), updatedAt: iso(NOW - 24 * HOUR),
};
const decision = {
  id: "d-004", code: "DEC-004", kind: "proposal", state: "awaiting_approval", stateLabel: "Awaiting approval", stateReason: null, title: "Launch price: $7 or $9?", area: "business",
  goalId: "g1", missionId: null, objective: null, decisionOwner: "khaneil", proposingAgent: "benjaire-ops-monitor", reviewers: [], problem: null, recommendation: null, alternatives: [], evidence: [],
  assumptions: [], benefits: null, costs: [], risks: [], dependencies: [], actionPlan: [], maxCostUsd: 0, approvalId: "ap-dec", expiresAt: null, createdAt: iso(NOW - 5 * HOUR), updatedAt: iso(NOW - 5 * HOUR),
};
const approval = (id: string, kind: string, action: string, context: string, hours: number) => ({
  id, kind, proposed_action: action, context, area: "business", requested_by: "benjaire-ops-monitor", goal_code: "BJR-001", created_at: iso(NOW - hours * HOUR), expires_at: null,
});
// ap-plan and ap-dec are the atlas.approvals rows behind the mission plan and the decision: the
// same two things, reached a second way. ap-email leaves Atlas; ap-note stays inside it.
const SEVERAL = {
  missions: { missions: [plan, review], live: true, orchestrator: true, emergencyStop: null },
  decisions: { decisions: [decision] },
  approvals: [
    approval("ap-plan", "other", "Approve the ATLAS-009 plan", "Mission plan row", 2),
    approval("ap-dec", "other", "Approve DEC-004 launch price", "Decision row", 5),
    approval("ap-email", "external_message", "Send follow-up email to 12 buyers", "Real customers will receive it.", 26),
    approval("ap-note", "other", "Save the weekly summary to the Library", "Writes one note inside Atlas; nothing leaves Atlas.", 3),
  ],
};
const NONE = { missions: { missions: [], live: true, orchestrator: true, emergencyStop: null }, decisions: { decisions: [] }, approvals: [] };
type Fixture = { missions: unknown; decisions: unknown; approvals: unknown[] | null };

async function open(page: Page, fixture: Fixture) {
  await page.addInitScript((f) => {
    type Shell = { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
    const w = window as unknown as { __fixture: Fixture; __TAURI_INTERNALS__?: Shell };
    w.__fixture = f;
    let inner: Shell | undefined;
    Object.defineProperty(window, "__TAURI_INTERNALS__", {
      configurable: true,
      get: () => inner,
      set: (v: Shell) => {
        const invoke = v.invoke;
        v.invoke = async (cmd, args = {}) => {
          const fx = w.__fixture;
          if (cmd === "live_owner_read" && args.kind === "missions") return fx.missions;
          if (cmd === "live_owner_read" && args.kind === "missions/decisions") return fx.decisions;
          if (cmd === "live_owner_read" && String(args.kind).startsWith("missions/decisions/")) return null;
          if (cmd === "live_data_overview") return fx.approvals == null ? null : { strategy: { goals: [], measurements: [], approvals: fx.approvals, decisions: [] } };
          if (cmd === "live_owner_act") {
            const m = /^approvals\/([^/]+)\/decision$/.exec(String(args.path));
            if (m && fx.approvals) fx.approvals = fx.approvals.filter((a) => (a as { id: string }).id !== m[1]);
            return { status: 200, body: { message: "Done." } };
          }
          return invoke(cmd, args);
        };
        inner = v;
      },
    });
  }, fixture);
  await openMacAtlas(page, {});
  await goTo(page, "Mission");
  for (let i = 0; i < 4; i++) await settle(page, 1);
}

/** Every global count on screen, as text. */
async function counts(page: Page, phone: boolean) {
  const button = phone ? page.locator(".phone-tabs .nav-item", { hasText: "Needs you" }) : page.locator(".header .needs-open .needs-count");
  const badge = phone ? page.locator(".phone-tabs .nav-item", { hasText: "Mission" }).locator(".badge") : page.locator(".view-switch .badge");
  return {
    needs: phone ? ((await button.locator(".badge").count()) ? (await button.locator(".badge").innerText()).trim() : "none") : (await button.innerText()).trim(),
    switchBadge: (await badge.count()) ? (await badge.innerText()).trim() : "none",
    // "Needs your decision" in Today's briefing (design B, UX-005A) is the same list.
    today: await page.locator(".today .brief-decide .brief-list > li").count(),
  };
}

async function drawer(page: Page, phone: boolean) {
  const opener = phone ? page.locator(".phone-tabs .nav-item", { hasText: "Needs you" }) : page.locator(".header .needs-open");
  await opener.click();
  await settle(page, 1);
  return page.locator(".needs-panel");
}

for (const [label, width, height] of [["desktop", 1512, 945], ["iphone", 390, 844]] as const) {
  const phone = label === "iphone";
  const shot = (page: Page, name: string) => page.screenshot({ path: join(OUT, `${label}-${name}.png`) });

  test(`${label}: several waiting, one count everywhere, each thing once`, async ({ page }) => {
    test.setTimeout(240_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    await open(page, SEVERAL);
    const c = await counts(page, phone);
    await shot(page, "several-header");
    const panel = await drawer(page, phone);
    const cards = await panel.locator(".needs-card").count();
    await shot(page, "several-drawer");
    console.log(`${label} several`, JSON.stringify({ ...c, drawer: cards }));
    // The mission plan and the decision show once, on their own record, not again as bare approvals.
    await expect(panel.locator(".needs-card", { hasText: "ATLAS-009" })).toHaveCount(1);
    await expect(panel.locator(".needs-card", { hasText: "DEC-004" })).toHaveCount(1);
    await expect(panel.locator(".needs-card", { hasText: "Approve the ATLAS-009 plan" })).toHaveCount(0);
    await expect(panel.locator(".needs-card", { hasText: "Approve DEC-004 launch price" })).toHaveCount(0);
    // Gates unchanged: the email still opens first; only the plan and the inside-Atlas note approve in place.
    await expect(panel.locator(".needs-card", { hasText: "12 buyers" }).getByRole("button", { name: /Open to approve/ })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Approve", exact: true })).toHaveCount(2);
    expect(c.needs).toBe(String(cards));
    if (!phone) expect(c.switchBadge).toBe(String(cards));
    expect(c.today).toBe(cards);

    // Approve the inside-Atlas note in place: every count drops by one together.
    await panel.locator(".needs-card", { hasText: "weekly summary" }).getByRole("button", { name: "Approve", exact: true }).click();
    for (let i = 0; i < 4; i++) await settle(page, 1);
    await expect(panel.locator(".needs-card", { hasText: "weekly summary" })).toHaveCount(0);
    await shot(page, "after-approve-drawer");
    await page.keyboard.press("Escape");
    await settle(page, 1);
    const after = await counts(page, phone);
    console.log(`${label} after approve`, JSON.stringify(after));
    expect(after.needs).toBe(String(cards - 1));
    if (!phone) expect(after.switchBadge).toBe(String(cards - 1));
    expect(after.today).toBe(cards - 1);
    await shot(page, "after-approve-header");
  });

  test(`${label}: nothing waiting`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    await open(page, NONE);
    const c = await counts(page, phone);
    await shot(page, "none-header");
    const panel = await drawer(page, phone);
    const cards = await panel.locator(".needs-card").count();
    await shot(page, "none-drawer");
    console.log(`${label} none`, JSON.stringify({ ...c, drawer: cards }));
    expect(c.today).toBe(cards);
    if (cards === 0) await expect(panel).toContainText("Nothing waits for you");
  });

  test(`${label}: a source that can't be reached is never a zero`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    // Missions and decisions answer; Compass approvals can't be read on this Mac.
    await open(page, { ...NONE, approvals: null });
    const c = await counts(page, phone);
    await shot(page, "unreached-header");
    const panel = await drawer(page, phone);
    const cards = await panel.locator(".needs-card").count();
    await shot(page, "unreached-drawer");
    console.log(`${label} unreached`, JSON.stringify({ ...c, drawer: cards }));
    if (!phone) expect(c.needs).not.toBe("0");
    await expect(panel).toContainText(/approvals/i);
  });
}
