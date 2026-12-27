import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";
import { answer, NOW } from "./github";

// Mission Control Overview with the Today block (design A, Dec 14) and the production line (design A,
// Dec 17) on the hosted page. The site's answers are stubbed with records shaped like production:
// ATLAS-008 running (Dec 17), plus from Dec 14 one mission in review and one
// decision waiting, neither linked to a goal, one active Compass goal, no measurements. Folds start
// closed here (openAtlas opens them for every other spec). Screenshots go to visual/out/today/.
// Run with: npx playwright test -c visual/today.config.ts
const OUT = process.env.TODAY_SHOTS ?? join(import.meta.dirname, "out", "today");
const iso = (ms: number) => new Date(ms).toISOString();
const DAY = 86_400_000;

const mission = {
  id: "m-atlas-002", code: "ATLAS-002", title: "Atlas health review", objective: "Review Atlas health and report", desiredOutcome: null, sponsor: "khaneil", coordinator: "agent-operations-lead",
  state: "REVIEW", stateReason: null, priority: "normal", autonomy: "L1", mode: "live", budgetUsd: 1, spentUsd: 0.24, deadline: null, constraints: [], partial: false, plan: null, planProblems: [],
  approvalId: null, goalId: null, tasks: [], progress: { done: 3, total: 3, blocked: 0, awaitingApproval: 0 }, createdAt: iso(NOW - 10 * DAY), updatedAt: iso(NOW - 10 * DAY), completedAt: null,
};
const decision = {
  id: "d-001", code: "DEC-001", kind: "proposal", state: "awaiting_approval", stateLabel: "Awaiting approval", stateReason: null, title: "Career case-study page", area: "career",
  goalId: null, missionId: null, objective: null, decisionOwner: "khaneil", proposingAgent: "site-builder", reviewers: [], problem: null, recommendation: null, alternatives: [], evidence: [],
  assumptions: [], benefits: null, costs: [], risks: [], dependencies: [], actionPlan: [], maxCostUsd: 0, expiresAt: null, createdAt: iso(NOW - 3 * DAY), updatedAt: iso(NOW - 3 * DAY),
};
// ATLAS-008 as it ran on Dec 17: 8 of 12 steps done, the finance review retrying over its cap.
const step = (key: string, title: string, state: string, o: Record<string, unknown> = {}) => ({
  id: `t-${key}`, key, title, kind: "work", department: "business_operations", work: key, agentId: "benjaire-ops-monitor", agentName: "Andre", state, dependsOn: [], reviews: null, runIf: null, outcome: null,
  attempts: state === "completed" ? 1 : 0, revisions: 0, maxCostUsd: 0.3, costUsd: state === "completed" ? 0.1 : 0, approvalId: null, externalExecutionId: null, blockedReason: null, error: null, findings: [], deliverables: [],
  startedAt: null, finishedAt: state === "completed" ? iso(NOW - DAY / 2) : null, ...o,
});
const running = {
  ...mission, id: "m-atlas-008", code: "ATLAS-008", title: "Benjaire · Path to First Revenue", state: "RUNNING", budgetUsd: 3, spentUsd: 1.34, goalId: "g1", updatedAt: iso(NOW - 600_000),
  progress: { done: 8, total: 12, blocked: 0, awaitingApproval: 0 },
  tasks: [
    step("plan", "Create the mission execution plan", "completed"),
    step("requirements", "Confirm the business requirements", "completed", { kind: "approval_gate", maxCostUsd: 0, costUsd: 0 }),
    step("market", "Shortlist product opportunities", "completed", { deliverables: ["market-research-pdf"] }),
    step("competitors", "Compare existing listings", "completed", { deliverables: ["competitor-analysis-xlsx"] }),
    step("customer", "Turn inquiries into requirements", "completed", { deliverables: ["product-requirements"] }),
    step("shortlist", "Confirm the shortlist is copyright-safe", "completed", { kind: "approval_gate", maxCostUsd: 0, costUsd: 0 }),
    step("fulfillment", "Recommend a platform and fulfillment plan", "completed", { deliverables: ["platform-fulfillment-strategy"] }),
    step("economics", "Model startup costs and unit economics", "completed", { attempts: 2, costUsd: 0.52, maxCostUsd: 0.2, deliverables: ["unit-economics", "break-even-analysis"] }),
    step("finance-review", "Review the money assumptions (read-only)", "pending", { kind: "review", attempts: 4, costUsd: 0.33, maxCostUsd: 0.2, startedAt: iso(NOW - 540_000) }),
    step("viability", "Assess commercial viability", "pending"),
    step("consolidate", "Consolidate the recommendation", "pending", { maxCostUsd: 0.5 }),
    step("report", "Structured executive decision brief", "pending", { kind: "report", maxCostUsd: 0 }),
  ],
};
const goal = { id: "g1", code: "LS-002", title: "Career goal (example wording)", description: null, status: "active", target_date: null, target_value: null, baseline_value: null, budget_limit_usd: null, owner_confirmed_at: iso(NOW - 9 * DAY), archived_at: null, version: 1 };

// The site's daily brief (server/missions/brief.ts) as production answered it on Dec 25: nothing
// accepted, 8 deliverables not yet checked, runs healthy, worker online.
const brief = {
  window: { from: iso(NOW - DAY), to: iso(NOW), hours: 24 },
  rule: "Results count only accepted live missions ...",
  results: {
    missionsCompleted: { value: [], source: "x" },
    deliverables: { value: { verified: 0, unverified: 8 }, source: "x" },
    reviews: { value: { passed: 0, failed: 0 }, source: "x" },
    cloud: { value: { jobs: {}, workers: [{ id: "atlas-cloud-runtime-01", online: true }] }, source: "x" },
    academy: { value: [], source: "x" },
    knowledge: { value: { acceptedCandidates: 0, pendingCandidates: 0, newlyVerifiedMemory: 0 }, source: "x" },
    revenue: { value: { payments: 0, netUsd: 0 }, source: "x" },
  },
  activity: { runs: { value: { total: 90, failed: 0, recordedCostUsd: 0.4 }, source: "x" }, missionStates: { value: [], source: "x" }, proposed: { value: [], source: "x" } },
  attention: { approvals: { value: [], source: "x" }, failed: { value: [], source: "x" }, risks: [] },
};

async function open(page: Page, firstOpen = false) {
  await page.route("**/api/**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/api/missions/overview") return route.fulfill({ status: 200, json: { missions: [running, mission], live: true, orchestrator: true, emergencyStop: null } });
    if (u.pathname === "/api/missions/brief") return route.fulfill({ status: 200, json: brief });
    if (u.pathname === "/api/missions/decisions") return route.fulfill({ status: 200, json: { decisions: [decision] } });
    if (u.pathname === "/api/data/strategy") return route.fulfill({ status: 200, json: { goals: [goal], measurements: [], approvals: [], decisions: [] } });
    if (u.pathname.startsWith("/api/github")) {
      const b = answer(u.pathname.slice("/api/github".length) + u.search);
      return route.fulfill({ status: b == null ? 404 : 200, json: b ?? { message: "Not Found" } });
    }
    return route.fulfill({ status: 404, json: { message: "Not in this check." } });
  });
  // firstOpen: no saved settings, so Atlas opens where a new person lands, without a click.
  await openAtlas(page, { storage: { overviewOpen: [], ...(firstOpen ? { settings: {} } : {}) } });
  if (!firstOpen) await goTo(page, "Mission");
  await settle(page, 2);
}

for (const [label, width, height] of [["desktop", 1512, 945], ["iphone", 390, 844]] as const) {
  test(`today ${label}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    await open(page);
    const today = page.locator(".today");
    // The stand-in's failing CI run shows once, on the agent that runs it (ATLAS-UX-002), and the
    // header's Needs you count is the same number.
    // Executive briefing, design B (ATLAS-UX-005A): Act and Read columns under one headline.
    await expect(today.locator(".brief-headline")).toHaveText("3 things need you · 0 verified results");
    await expect(today.locator(".brief-col")).toHaveCount(2);
    await expect(today.locator(".brief-decide .brief-list > li")).toHaveCount(3);
    await expect(today.locator(".brief-done")).toContainText("8 not yet checked");
    await expect(today.locator(".brief-done .brief-truth").first()).toHaveText("Not finished");
    await expect(today.locator(".brief-next .brief-truth")).toHaveText("Suggested");
    if (label === "desktop") await expect(page.locator(".header .needs-open .needs-count")).toHaveText("3");
    await expect(today).toContainText("DEC-001 · Career case-study page");
    await expect(today).toContainText("ATLAS-002 · Atlas health review");
    await expect(today).toContainText("Never measured");
    // The production line (design A, Dec 17): seven stages, the running mission and what looks off.
    await expect(page.locator(".pl-stage")).toHaveCount(7);
    // Approve, Run and Review are live: DEC-001 waits on Khaneil, as in "What needs you".
    await expect(page.locator(".pl-stage.live")).toHaveCount(3);
    await expect(page.locator(".pl-stage").nth(2)).toContainText("1 decision");
    await expect(page.locator(".pl-run")).toContainText("ATLAS-008");
    await expect(page.locator(".pl-run")).toContainText("8 done · 1 running · 3 to go");
    await expect(today).toContainText("ATLAS-008: 2 steps went over their cost caps");
    await expect(page.locator(".mc-fold")).toHaveCount(3);
    await expect(page.locator(".mc-fold-body")).toHaveCount(0);
    await page.screenshot({ path: join(OUT, `${label}-today.png`) });
    await page.locator(".brief-cols").evaluate((e) => e.scrollIntoView({ block: "start" }));
    await settle(page, 1);
    await page.screenshot({ path: join(OUT, `${label}-running.png`) });
    await page.locator(".mc-else-head").evaluate((e) => e.scrollIntoView({ block: "start" }));
    await settle(page, 1);
    await page.screenshot({ path: join(OUT, `${label}-folds.png`) });

    // "Open" on the decision unfolds its group and scrolls to Decisions.
    await today.locator(".today-line", { hasText: "DEC-001" }).getByRole("button", { name: "Open" }).click();
    await expect(page.locator('[data-fold="goals"] .mc-fold-body')).toBeVisible();
    // The scroll waits for the group to mount; the clock is paused, so step it.
    await settle(page, 2);
    await expect(page.locator("#mc-decisions")).toBeInViewport();
    await page.screenshot({ path: join(OUT, `${label}-opened-decisions.png`) });
  });
}

// The Ask box (design v2, Dec 21): words go to Mission Control's planner in Execute mode; a ready-made
// chip opens New mission filled in. Nothing is sent: the plan still needs Send, then approval.
for (const [label, width, height] of [["desktop", 1512, 945], ["iphone", 390, 844]] as const) {
  test(`ask box ${label}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    await open(page);
    const box = page.locator(".ask-box");
    await expect(box).toBeVisible();
    await expect(box.locator(".ask-starter")).toHaveCount(4);
    await page.screenshot({ path: join(OUT, `${label}-ask-box.png`) });
    await box.getByRole("textbox").fill("Research three competitors for night-scene prints this week");
    await box.getByRole("button", { name: /Plan mission/ }).click();
    await settle(page, 3);
    const palette = page.getByRole("dialog", { name: "Atlas Mission Control" });
    await expect(palette).toBeVisible();
    await expect(palette).toContainText("Research three competitors for night-scene prints this week");
    // The modes sit behind More options (one simple Ask box, Dec 21).
    await palette.getByRole("button", { name: /More options/ }).click();
    await expect(palette.getByRole("tab", { name: "Execute" })).toHaveAttribute("aria-selected", "true");
    await page.screenshot({ path: join(OUT, `${label}-ask-planned.png`) });
    await page.keyboard.press("Escape");
    await settle(page, 1);
    await expect(palette).toHaveCount(0);
    const first = box.locator(".ask-starter").first();
    const name = (await first.textContent())!.trim();
    await first.click();
    await expect(page.locator('[data-fold="work"] .mc-fold-body')).toBeVisible();
    await settle(page, 3);
    await expect(page.locator(".chip.ready-made.on")).toHaveText(name);
    await page.screenshot({ path: join(OUT, `${label}-ask-ready-made.png`) });
  });
}

// Start here and the glossary (design v2, Dec 21): steps 2-4 come from the missions (here ATLAS-008
// running, so Create and Approve are done and Review is next); the tour is remembered on the device.
for (const [label, width, height] of [["desktop", 1512, 945], ["iphone", 390, 844]] as const) {
  test(`start here ${label}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    await open(page);
    const strip = page.locator(".start-here");
    await strip.scrollIntoViewIfNeeded();
    await expect(strip.locator(".start-step.done")).toHaveCount(2);
    await expect(strip.locator(".start-step.next")).toContainText("Take the tutorial");
    await page.screenshot({ path: join(OUT, `${label}-start-here.png`) });
    await strip.getByRole("button", { name: "What the words mean" }).click();
    await settle(page, 1);
    const g = page.getByRole("dialog", { name: "What the words mean" });
    await expect(g).toContainText("Dry run");
    await page.screenshot({ path: join(OUT, `${label}-glossary.png`) });
    await page.keyboard.press("Escape");
    await strip.getByRole("button", { name: "Hide" }).click();
    await expect(page.locator(".start-here")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Show Start here" })).toBeVisible();
  });
}

// Five status words (design v2, Dec 21): mission chips say Working, Needs you, Blocked, Idle or
// Done; the exact state stays in the tooltip.
for (const [label, width, height] of [["desktop", 1512, 945], ["iphone", 390, 844]] as const) {
  test(`status words ${label}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    await open(page);
    // The Production line card uses the same truth words as the Missions rows (UX-003).
    const run = page.locator(".pl-run .status");
    await expect(run).toHaveText("Running");
    await expect(run).toHaveAttribute("title", "Exact state: Running");
    await page.locator('[data-fold="work"] .mc-fold-head, [data-fold="work"] button').first().click();
    await settle(page, 3);
    const review = page.locator("#mission-m-atlas-002 .exec-goal-meta .status");
    await expect(review).toBeAttached({ timeout: 30_000 });
    // Mission rows use the truth words with a reason (UX-003, design A): a mission in review awaits approval.
    await expect(review).toHaveText("Awaiting approval");
    await expect(page.locator("#mission-m-atlas-002 .exec-goal-meta .truth-why")).toHaveText("Review the result");
    await expect(review).toHaveAttribute("title", "Exact state: Ready for your review");
    await page.locator("#mc-missions").evaluate((e) => e.scrollIntoView({ block: "start" }));
    await settle(page, 1);
    await page.screenshot({ path: join(OUT, `${label}-status-words.png`) });
    // Catalog chips (agents, automations, projects) use the same words.
    await goTo(page, "Projects");
    await settle(page, 2);
    const words = await page.locator("main .status").allTextContents();
    expect(words.length).toBeGreaterThan(0);
    for (const w of words) expect(["Working", "Needs you", "Blocked", "Idle", "Done"]).toContain(w.trim());
    await page.screenshot({ path: join(OUT, `${label}-projects-words.png`) });
  });
}

// One briefing (design v2, Dec 21): the Command brief's quick answers fold into Today's briefing; the
// Goals and decisions group no longer carries a second brief.
for (const [label, width, height] of [["desktop", 1512, 945], ["iphone", 390, 844]] as const) {
  test(`one briefing ${label}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    await open(page);
    await expect(page.getByRole("heading", { name: "Today's briefing" })).toBeVisible();
    await page.screenshot({ path: join(OUT, `${label}-briefing.png`) });
    const brief = page.locator("#mc-brief");
    await brief.locator("summary").click();
    await settle(page, 1);
    await expect(brief.locator(".command-brief .brief-row").first()).toBeVisible();
    await brief.evaluate((e) => e.scrollIntoView({ block: "start" }));
    await settle(page, 1);
    await page.screenshot({ path: join(OUT, `${label}-briefing-quick-answers.png`) });
    await page.locator('[data-fold="goals"] .mc-fold-head').click();
    await settle(page, 3);
    await expect(page.locator("#mc-decisions")).toBeAttached({ timeout: 30_000 });
    await expect(page.locator(".command-brief")).toHaveCount(1);
  });
}

// Mission Control is one page (Khaneil, Dec 21): no Command Center or Career Studio tab.
test("mission control is one page", async ({ page }) => {
  test.setTimeout(180_000);
  mkdirSync(OUT, { recursive: true });
  await page.setViewportSize({ width: 1512, height: 945 });
  await open(page);
  await expect(page.getByRole("heading", { name: "Today's briefing" })).toBeVisible({ timeout: 30_000 });
  await settle(page, 2);
  await expect(page.locator(".section-tabs button", { hasText: "Command Center" })).toHaveCount(0);
  await expect(page.locator(".section-tabs button", { hasText: "Career Studio" })).toHaveCount(0);
  await page.screenshot({ path: join(OUT, "desktop-one-page.png") });
});

// Tutorial (Khaneil, Dec 21): the left pane's Tutorial walks the real screens; it changes nothing.
for (const [label, width, height] of [["desktop", 1512, 945], ["iphone", 390, 844]] as const) {
  test(`tutorial ${label}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    await open(page);
    if (label === "desktop") await page.getByRole("button", { name: "Tutorial: how to use Atlas" }).click();
    else {
      await page.getByRole("button", { name: "More sections" }).click();
      await page.locator(".more-list button", { hasText: "Tutorial" }).first().click();
    }
    const dialog = page.getByRole("dialog").filter({ hasText: "Tutorial ·" });
    await expect(dialog).toContainText("Welcome to Atlas");
    await page.keyboard.press("ArrowRight");
    await settle(page, 2);
    await expect(dialog).toContainText("Say what you want done");
    await page.screenshot({ path: join(OUT, `${label}-tutorial-ask.png`) });
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });
}

// Atlas opens on Mission Control (Khaneil, Dec 21): no click needed, and Settings can switch it to the map.
for (const [label, width, height] of [["desktop", 1512, 945], ["iphone", 390, 844]] as const) {
  test(`opens on mission control ${label}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    await open(page, true);
    await expect(page.getByRole("heading", { name: "Today's briefing" })).toBeVisible({ timeout: 30_000 });
    await settle(page, 2);
    await page.screenshot({ path: join(OUT, `${label}-opens-on-mission.png`) });
  });
}

// One simple Ask box (Khaneil, Dec 21): the box first, settings behind More options, nothing changed.
for (const [label, width, height] of [["desktop", 1512, 945], ["iphone", 390, 844]] as const) {
  test(`simple ask ${label}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    await open(page);
    await page.keyboard.press("Control+Shift+K");
    await settle(page, 2);
    const palette = page.getByRole("dialog", { name: "Atlas Mission Control" });
    await expect(palette.getByRole("heading", { name: "What do you want done?" })).toBeVisible();
    await expect(palette.getByRole("textbox", { name: "Tell Atlas what you want" })).toBeFocused();
    await expect(palette.getByRole("tablist", { name: "Mode" })).toHaveCount(0);
    await expect(palette.getByRole("button", { name: "Plan it →" })).toBeVisible();
    await page.screenshot({ path: join(OUT, `${label}-ask-simple.png`) });
    await palette.getByRole("button", { name: /More options/ }).click();
    await settle(page, 1);
    await expect(palette.getByRole("tab", { name: "Execute" })).toHaveAttribute("aria-selected", "true");
    await expect(palette.getByRole("radiogroup", { name: "Autonomy level" })).toBeVisible();
    await page.screenshot({ path: join(OUT, `${label}-ask-more-options.png`) });
  });
}

// A tidy header (Khaneil, Dec 21): switch, search, Ask, Needs you and one status menu.
for (const [label, width, height] of [["desktop", 1512, 945], ["iphone", 390, 844]] as const) {
  test(`tidy header ${label}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    await open(page);
    const header = page.locator(".header");
    await expect(header.getByRole("button", { name: "Refresh GitHub data" })).toHaveCount(0);
    const status = header.getByRole("button", { name: /^Status: / });
    await expect(status).toBeVisible();
    const box = await status.boundingBox();
    expect(box && box.x + box.width).toBeLessThanOrEqual(width);
    await page.screenshot({ path: join(OUT, `${label}-header.png`), clip: { x: 0, y: 0, width, height: 80 } });
    await status.click();
    const menu = page.getByRole("dialog", { name: "Atlas status" });
    await expect(menu).toContainText("CI");
    await expect(menu.getByRole("button", { name: "Refresh GitHub data" })).toBeVisible();
    await expect(menu.getByRole("button", { name: "Open the Atlas Showcase" })).toBeVisible();
    await page.screenshot({ path: join(OUT, `${label}-status-menu.png`) });
    await menu.getByRole("button", { name: "Start" }).click();
    await expect(page.getByRole("dialog").filter({ hasText: "Tutorial ·" })).toBeVisible();
    await page.keyboard.press("Escape");
    if (label === "iphone") {
      await header.getByRole("button", { name: "Search" }).click();
      await expect(header.getByRole("textbox", { name: "Search" })).toBeFocused();
      await page.screenshot({ path: join(OUT, `${label}-header-search.png`), clip: { x: 0, y: 0, width, height: 80 } });
    }
  });
}

// One calm banner (Khaneil, Dec 21): when the sources can't be read, the page says so once.
for (const [label, width, height] of [["desktop", 1512, 945], ["iphone", 390, 844]] as const) {
  test(`one calm banner ${label}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname.startsWith("/api/github")) {
        const b = answer(u.pathname.slice("/api/github".length) + u.search);
        return route.fulfill({ status: b == null ? 404 : 200, json: b ?? { message: "Not Found" } });
      }
      return route.fulfill({ status: 404, json: { message: "Not in this check." } });
    });
    await openAtlas(page, { storage: { overviewOpen: [], settings: {} } });
    await settle(page, 3);
    const today = page.locator(".card.today");
    const banner = today.locator(".unread-banner");
    await expect(banner).toContainText("This page can't reach 5 sources: goals, missions, decisions, approvals and daily brief.");
    await expect(today).not.toContainText("can't be read here");
    await expect(today).not.toContainText("Nothing waits for you");
    await today.evaluate((e) => e.scrollIntoView({ block: "start" }));
    await settle(page, 1);
    await page.screenshot({ path: join(OUT, `${label}-unread-banner.png`) });
    await banner.getByRole("button", { name: "Why?" }).click();
    await expect(banner).toContainText("Not in this check.");
    await page.screenshot({ path: join(OUT, `${label}-unread-why.png`) });
  });
}
