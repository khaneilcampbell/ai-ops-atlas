import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, selectBuilding, settle, waitForScene } from "./atlas";
import { answer, NOW } from "./github";

// The Atlas database card at the bottom of the Task Center, as the hosted page shows it with the
// site's /api/data answers stubbed: connected (runs, approvals, records), not set up, and an
// approval being approved. Screenshots go to visual/out/data-foundation/ (not baselines).
// Run with: npx playwright test -c visual/data-foundation.config.ts
const OUT = process.env.DATA_SHOTS ?? join(import.meta.dirname, "out", "data-foundation");
const ago = (m: number) => new Date(NOW - m * 60_000).toISOString();
const G = "0b6a1d2e-3f40-4a51-8b62-7c83d9e4f5a1";
const P = "1c7b2e3f-4051-4b62-9c73-8d94e0f5a6b2";
const T1 = "2d8c3f40-5162-4c73-8d84-9ea5f1a6b7c3";
const T2 = "3e9d4051-6273-4d84-9e95-afb6a2b7c8d4";

const overview = (approvals = true) => ({
  status: { state: "ok", schemaVersion: 1, agentKeys: 1 },
  counts: { runs24h: 3, runsFailed24h: 1, approvalsPending: approvals ? 2 : 0, tasksOpen: 2 },
  runs: [
    { id: "r1", agent_id: "task-writer", workflow_id: "Atlas task writer", status: "succeeded", result_summary: "Filed 1 task from the project brief.", error: null, goal_id: G, project_id: P, task_id: T1, cost_usd: "0.0081", started_at: ago(12), finished_at: ago(11) },
    { id: "r2", agent_id: "task-writer", workflow_id: "Atlas task writer", status: "failed", result_summary: null, error: "The model's answer had no title, so nothing was saved.", goal_id: null, project_id: P, task_id: null, cost_usd: "0.0040", started_at: ago(95), finished_at: ago(94) },
    { id: "r3", agent_id: "task-writer", workflow_id: "Atlas task writer", status: "running", result_summary: null, error: null, goal_id: null, project_id: P, task_id: null, cost_usd: null, started_at: ago(1), finished_at: null },
  ],
  approvals: approvals
    ? [
        { id: "a1", kind: "fact_change", proposed_action: 'Change task "Pick a payment provider": status, priority', context: "Task writer (n8n) proposed this change to a record you own. It is applied only if you approve it.", area: "business", status: "pending", requested_by: "task-writer", target_table: "tasks", target_id: T2, payload: { fields: { status: "blocked", priority: "high" }, baseVersion: 2 }, run_id: "r1", task_id: T2, project_id: null, goal_id: null, created_at: ago(10), expires_at: null },
        { id: "a2", kind: "external_message", proposed_action: "Email the packaging supplier to reorder 200 boxes", context: "Stock of shipping boxes is below two weeks of orders.", area: "business", status: "pending", requested_by: "task-writer", target_table: null, target_id: null, payload: null, run_id: null, task_id: null, project_id: P, goal_id: null, created_at: ago(40), expires_at: new Date(NOW + 20 * 3_600_000).toISOString() },
      ]
    : [],
  records: [
    { id: G, table: "goals", label: "Grow Benjaire revenue", status: "active", area: "business", updated_at: ago(3000) },
    { id: P, table: "projects", label: "Launch the commerce pipeline", status: "active", area: "business", updated_at: ago(600) },
    { id: T1, table: "tasks", label: "Draft the Stripe product list", status: "queued", area: "business", updated_at: ago(11) },
    { id: T2, table: "tasks", label: "Pick a payment provider", status: "queued", area: "business", updated_at: ago(200) },
  ],
});

async function open(page: Page, data: (u: URL, method: string) => { status: number; json: unknown }) {
  await page.route("**/api/**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname.startsWith("/api/data/")) {
      const r = data(u, route.request().method());
      return route.fulfill({ status: r.status, json: r.json });
    }
    if (u.pathname.startsWith("/api/github")) {
      const body = answer(u.pathname.slice("/api/github".length) + u.search);
      return route.fulfill({ status: body == null ? 404 : 200, json: body ?? { message: "Not Found" } });
    }
    return route.fulfill({ status: 404, json: { message: "Not in this check." } });
  });
  await openAtlas(page);
  await goTo(page, "Task Center");
  const card = page.locator(".db-card");
  await card.scrollIntoViewIfNeeded();
  await settle(page, 1);
  return card;
}

const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

for (const width of [1512, 390]) {
  test(`connected, with runs and approvals ${width}`, async ({ page }) => {
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height: 900 });
    let decided = false;
    const card = await open(page, (u, method) => {
      if (method === "POST" && u.pathname === "/api/data/approvals/a1/decision") {
        decided = true;
        return { status: 200, json: { result: "approved" } };
      }
      return { status: 200, json: overview(!decided) };
    });
    await expect(card.getByRole("status").first()).toContainText("Connected · schema v1 · 1 agent key");
    await expect(card).toContainText("The model's answer had no title");
    await expect(card).toContainText("status → blocked");
    await card.screenshot({ path: join(OUT, `connected-${width}.png`) });
    await card.locator(".section-title").first().evaluate((e) => e.scrollIntoView({ block: "start" }));
    await settle(page, 1);
    await page.screenshot({ path: join(OUT, `task-center-${width}.png`) });
    expect(await noHorizontalScroll(page)).toBe(true);

    await card.getByRole("button", { name: /Task: Draft the Stripe product list/ }).first().click();
    await expect(card.locator(".db-focus")).toContainText("Draft the Stripe product list");
    await card.getByRole("button", { name: "Approve" }).first().click();
    await expect(card).toContainText("Nothing is waiting for you.");
    await card.screenshot({ path: join(OUT, `approved-${width}.png`) });
  });

  test(`not set up ${width}`, async ({ page }) => {
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height: 900 });
    const card = await open(page, () => ({ status: 503, json: { message: "The Atlas database isn't set up on the site yet (ATLAS_DB Hyperdrive binding missing)." } }));
    await expect(card.getByRole("status").first()).toContainText("Not set up");
    await card.screenshot({ path: join(OUT, `not-set-up-${width}.png`) });
    expect(await noHorizontalScroll(page)).toBe(true);
  });
}

test("unreachable database shows the error", async ({ page }) => {
  mkdirSync(OUT, { recursive: true });
  const card = await open(page, () => ({ status: 503, json: { message: "Atlas couldn't reach the database." } }));
  await expect(card.getByRole("alert")).toContainText("couldn't reach the database");
  await card.screenshot({ path: join(OUT, "unreachable-1512.png") });
});

// The Mac app: the same card through the desktop bridge (a stand-in window.__TAURI_INTERNALS__ that
// answers live_data_overview like the Rust shell does after asking the site with the sync key).
async function openMac(page: Page, overviewAnswer: unknown) {
  await page.exposeFunction("__atlasGithub", (path: string) => answer(path) ?? null);
  await page.addInitScript(
    ({ overviewAnswer }) => {
      let id = 1;
      const answers: Record<string, unknown> = { vault_status: { state: "unlocked" }, vault_unlock: { state: "unlocked" }, live_data_overview: overviewAnswer };
      (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: "main" }, currentWebview: { windowLabel: "main", label: "main" } },
        transformCallback: () => id++,
        unregisterCallback: () => undefined,
        convertFileSrc: (p: string) => p,
        invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
          if (cmd === "github_get") {
            const body = await (window as unknown as { __atlasGithub: (p: string) => Promise<unknown> }).__atlasGithub(String(args.path));
            return { status: body == null ? 404 : 200, etag: null, authed: true, rate: null, body };
          }
          if (cmd.startsWith("plugin:event|")) return id++;
          return cmd in answers ? answers[cmd] : null;
        },
      };
    },
    { overviewAnswer },
  );
  await page.addInitScript(() => {
    localStorage.clear();
    for (const [k, v] of Object.entries({ mapMode: "2d", installHintDismissed: true, timeZone: "UTC" })) localStorage.setItem(`atlas:${k}`, JSON.stringify(v));
  });
  // The Mac app waits a moment before asking for Touch ID (VaultGate), so let that timer run.
  await page.clock.install({ time: NOW });
  await page.goto("/");
  await page.clock.fastForward(1000);
  await expect(page.locator(".nav-item").first()).toBeVisible();
  await settle(page);
  await goTo(page, "Task Center");
  const card = page.locator(".db-card");
  await card.scrollIntoViewIfNeeded();
  await settle(page, 1);
  return card;
}

for (const width of [1512, 390]) {
  test(`Mac app reads the database ${width}`, async ({ page }) => {
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height: 900 });
    const card = await openMac(page, overview());
    await expect(card.getByRole("status").first()).toContainText("Connected · schema v1 · 1 agent key");
    await expect(card).toContainText("Approve or reject this on the Atlas web page.");
    await expect(card.getByRole("button", { name: "Approve" })).toHaveCount(0);
    await card.screenshot({ path: join(OUT, `mac-connected-${width}.png`) });
    expect(await noHorizontalScroll(page)).toBe(true);
  });

  test(`Mac app without website sync ${width}`, async ({ page }) => {
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height: 900 });
    const card = await openMac(page, null);
    await expect(card.getByRole("status").first()).toContainText("Not connected");
    await expect(card).toContainText("Settings → Website sync");
    await card.screenshot({ path: join(OUT, `mac-sync-off-${width}.png`) });
  });
}

// Data health (Data Operations) inside the card: closed by default, opened it reads /api/data/health.
// Synthetic answer shaped like the live baseline of 4 Dec 2026 (one agent with runs, no cost reported).
const health = () => ({
  checkedAt: new Date(NOW).toISOString(),
  latencyMs: 11.4,
  postgresVersion: "17.12",
  schema: { applied: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], expected: 10, missing: [], ahead: [] },
  tables: [
    { table: "agent_runs", present: true, rows: 5, lastWriteAt: ago(90) },
    { table: "run_feedback", present: true, rows: 0, lastWriteAt: null },
    { table: "memory_items", present: true, rows: 9, lastWriteAt: ago(240) },
    { table: "memory_events", present: true, rows: 31, lastWriteAt: ago(60) },
    { table: "tasks", present: true, rows: 6, lastWriteAt: ago(5000) },
    { table: "goals", present: true, rows: 1, lastWriteAt: ago(900) },
    { table: "approvals", present: true, rows: 1, lastWriteAt: ago(7000) },
    { table: "missions", present: true, rows: 1, lastWriteAt: ago(1200) },
  ],
  runs: {
    windowHours: 168,
    total: 3,
    succeeded: 2,
    failed: 1,
    live: 0,
    timedOut: 0,
    agents: [{ catalogId: "atlas-task-writer", runs: 3, succeeded: 2, failed: 1, live: 0, timedOut: 0, firstRunAt: ago(5000), lastRunAt: ago(90), costReportedRuns: 0, costUsd: null, tokensReportedRuns: 0, externalIdRuns: 3 }],
    firstEverAt: "2026-11-20T13:34:36.000Z",
    lastEverAt: ago(90),
  },
  memory: { pendingReview: 9, held: 0, verified: 0, disputed: 0, superseded: 0, archived: 0, trustedProcedures: 0, lessons: 4 },
  vector: { available: "0.8.2", installed: null },
  // As it would read after migration 0008 and a first mirror from the self-reports workflow (synthetic).
  sources: [{ source: "n8n", coveredFrom: "2026-12-04T14:00:00.000Z", lastRunAt: ago(90), lastSyncedAt: ago(30), runsSeen: 14, workflows: 6 }],
});

for (const width of [1512, 390]) {
  test(`data health ${width}`, async ({ page }) => {
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height: 900 });
    let asked = 0;
    const card = await open(page, (u) => {
      if (u.pathname === "/api/data/health") {
        asked++;
        return { status: 200, json: health() };
      }
      return { status: 200, json: overview(false) };
    });
    const section = card.locator(".db-health");
    await expect(section).toContainText("Data health");
    expect(asked).toBe(0);
    await section.locator("summary").click();
    await expect(section).toContainText("agents with runs (7 days)");
    await expect(section).toContainText("0 of 3 runs reported a cost; the rest are unknown, not free.");
    await expect(section).toContainText("Available (0.8.2), not installed");
    await expect(section).toContainText("n8n runs are in Atlas from 12/4/2026; anything earlier is not recorded.");
    await expect(section).toContainText("n8n: from 12/4/2026 · 14 runs · 6 workflows");
    expect(asked).toBe(1);
    await section.scrollIntoViewIfNeeded();
    await settle(page, 1);
    await section.screenshot({ path: join(OUT, `data-health-${width}.png`) });
    expect(await noHorizontalScroll(page)).toBe(true);
  });
}

// Data Intelligence Center panels in the Atlas Command Center building panel (slice 9), with the
// site's answers stubbed by synthetic data shaped like the live database after a first week of runs.
const metrics = () => ({
  checkedAt: new Date(NOW).toISOString(),
  windowDays: 30,
  agents: [
    { catalogId: "atlas-task-writer", runs: 5, succeeded: 4, failed: 1, timedOut: 0, cancelled: 0, live: 0, successRate: 0.8, timedRuns: 5, medianSeconds: 14, p90Seconds: 40, costReportedRuns: 0, costUsd: null, costPerSuccessUsd: null, tokensReportedRuns: 0, feedback: { total: 0, passed: 0, partial: 0, failed: 0 }, approvals: { requested: 1, approved: 1, rejected: 0, pending: 0 }, firstRunAt: ago(9000), lastRunAt: ago(90) },
    { catalogId: "dataset-census", runs: 7, succeeded: 7, failed: 0, timedOut: 0, cancelled: 0, live: 0, successRate: 1, timedRuns: 7, medianSeconds: 220, p90Seconds: 300, costReportedRuns: 7, costUsd: 0.21, costPerSuccessUsd: 0.03, tokensReportedRuns: 7, feedback: { total: 7, passed: 6, partial: 1, failed: 0 }, approvals: { requested: 0, approved: 0, rejected: 0, pending: 0 }, firstRunAt: ago(9500), lastRunAt: ago(400) },
  ],
});
const learning = () => ({
  outcomes: [
    { memoryId: "m1", title: "Wait 60 s after an n8n rate limit", kind: "lesson", verification: "unverified", agentId: "dataset-census", given: 6, judged: 5, passed: 5, partial: 0, failed: 0, lastUsedAt: ago(400) },
    { memoryId: "m2", title: "Old sheet column order", kind: "procedure", verification: "verified", agentId: "atlas-task-writer", given: 4, judged: 3, passed: 1, partial: 0, failed: 2, lastUsedAt: ago(90) },
  ],
  evidence: { feedback: 9, feedbackWithMemory: 8 },
});
const knowledge = () => ({
  departments: ["agent_operations", "command_center", "business_operations", "ai_engineering", "product_growth", "security_infrastructure", "personal_career", "financial_intelligence"].map((d, i) => ({ department: d, shared: i === 3 ? 2 : i === 0 ? 1 : 0, dueForReview: 0, notVerified: 0, possibleConflicts: i === 3 ? 1 : 0, owned: 0, lastSharedAt: i === 3 ? ago(300) : null })),
});

for (const width of [1512, 390]) {
  test(`data intelligence panels ${width}`, async ({ page }) => {
    test.setTimeout(300_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/api/**", async (route) => {
      const u = new URL(route.request().url());
      const json = u.pathname === "/api/data/metrics/agents" ? metrics() : u.pathname === "/api/data/memory/learning" ? learning() : u.pathname === "/api/data/knowledge/departments" ? knowledge() : null;
      if (json) return route.fulfill({ status: 200, json });
      if (u.pathname.startsWith("/api/github")) {
        const body = answer(u.pathname.slice("/api/github".length) + u.search);
        return route.fulfill({ status: body == null ? 404 : 200, json: body ?? { message: "Not Found" } });
      }
      return route.fulfill({ status: 404, json: { message: "Not in this check." } });
    });
    await openAtlas(page, { light: "day" });
    await waitForScene(page);
    await selectBuilding(page, "Atlas Command Center");
    for (const [label, text] of [
      ["Agent metrics", "80% succeeded"],
      ["Learning loop", "Suggest verifying."],
      ["Department knowledge", "1 possible conflict"],
    ] as const) {
      const d = page.getByRole("group", { name: label });
      await d.locator("summary").click();
      await expect(d).toContainText(text);
    }
    const first = page.getByRole("group", { name: "Agent metrics" });
    await first.scrollIntoViewIfNeeded();
    await settle(page, 1);
    await page.screenshot({ path: join(OUT, `data-intelligence-panels-${width}.png`) });
    expect(await noHorizontalScroll(page)).toBe(true);
  });
}
