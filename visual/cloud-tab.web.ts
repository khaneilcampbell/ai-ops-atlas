import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";
import { answer, NOW } from "./github";

// Intel → Cloud (Khaneil, 2026-12-21) on the hosted page with GET /api/data/runtime stubbed: a running worker
// with its history, the same before migration 0026 (no history yet), and the site unreachable. Desktop and
// phone. Screenshots go to visual/out/cloud-tab/ (not baselines).
// Run with: npx playwright test -c visual/cloud-tab.config.ts
const OUT = process.env.CLOUD_SHOTS ?? join(import.meta.dirname, "out", "cloud-tab");
const ago = (m: number) => new Date(NOW - m * 60_000).toISOString();
const metrics = { cpu_pct: 0.4, load_1m: 0.02, uptime_s: 17_640, mem_used_mb: 331, mem_total_mb: 952, disk_used_gb: 11.4, disk_total_gb: 50.9, crew_runtime: 1, completed_jobs: 0 };
const top = Math.floor(NOW / 3_600_000) * 3_600_000;
const history = Array.from({ length: 24 }, (_, i) => {
  const cpu = i === 9 ? null : 0.3 + ((i * 7) % 5) / 10 + (i === 20 ? 6 : 0);
  return { hour: new Date(top - (23 - i) * 3_600_000).toISOString(), beats: cpu == null ? 0 : 12, cpuAvg: cpu, cpuMax: cpu == null ? null : cpu * 2, memPct: cpu == null ? null : 34.8 };
});
const job = (state: string, mission: string, agent: string, work: string, finishedMin: number, mem: number | null, error: string | null = null, ai: { calls: number; models: string[]; configRev: number | null } | null = { calls: 0, models: [], configRev: null }) => ({
  id: `${mission}-${state}`, state, agentId: agent, work, missionCode: mission, title: null, workerId: "atlas-cloud-runtime-01",
  createdAt: ago(finishedMin + 1), claimedAt: new Date(Date.parse(ago(finishedMin + 1)) + 28_000).toISOString(), finishedAt: ago(finishedMin), error, memUsedMb: mem, ai,
});
const status = (withHistory: boolean) => ({
  configured: true,
  workers: [{ workerId: "atlas-cloud-runtime-01", state: "running", version: "atlas-runtime-worker/1", concurrency: 1, lastHeartbeatAt: ago(2), online: true, metrics }],
  jobs: { queued: 0, running: 0, reported24h: 1, failed24h: 1, expired24h: 0 },
  lastReportedAt: ago(30),
  lastReport: { missionCode: "ATLAS-016", title: "Repository health report", agentId: "repo-intelligence", at: ago(30) },
  detail: {
    history: withHistory ? history : null,
    idle: withHistory ? { days: 1, cpuP95: 1.4, memP95: 35.2 } : null,
    jobs: [
      job("reported", "ATLAS-016", "repo-intelligence", "engineering.repo_health", 30, 338, null, { calls: 1, models: ["claude-haiku-4-5"], configRev: null }),
      // A crew job that failed its checks: the site counts its 7 per-call log rows (<run>.c1..c7) as its AI use (Jan 2).
      job("failed", "ATLAS-021", "benjaire-ops-monitor", "operations.crew_health", 60, 315, "The crew finished but 8 check(s) failed, so nothing is offered as a result.", { calls: 7, models: ["claude-haiku-5-5"], configRev: 0 }),
      job("reported", "ATLAS-011", "benjaire-ops-monitor", "operations.cloud_review", 2_200, 316),
    ],
    agents: [
      { agentId: "repo-intelligence", at: ago(30), state: "reported" },
      { agentId: "benjaire-ops-monitor", at: ago(2_200), state: "reported" },
    ],
    spend: { monthUsd: 0.0061, byAgent: { "repo-intelligence": 0.0061 } },
    stop: { active: false },
  },
});

// The Configure drawer (ATLAS-CTRL-001, layout A): /api/ops/agent-config answered by a small in-memory record.
const FREE = ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];
function configServer() {
  let revision = 0;
  let config: Record<string, unknown> = {};
  const history: unknown[] = [];
  const view = () => ({
    agent: "benjaire-ops-monitor", configurable: true, note: "Changes apply to this agent's next model call.",
    choices: [
      { policy: "no_ai", available: true, reason: "Only model-free work runs." },
      { policy: "free_only", available: true, reason: "Gemini free tier only; never moves to a paid provider." },
      { policy: "balanced", available: false, reason: "This agent has no paid provider on record; adding one is a code review." },
      { policy: "performance", available: false, reason: "This agent has no paid provider on record; adding one is a code review." },
      { policy: "manual", available: true, reason: "One provider and model for every call." },
    ],
    freeSlots: ["light", "advanced"], freeModels: FREE, defaults: { light: "gemini-3.5-flash-lite", advanced: "gemini-3.8-flash" },
    providers: [{ id: "anthropic", label: "Anthropic (Claude)", configured: true, enabled: true, allowed: false }, { id: "openai", label: "OpenAI (GPT)", configured: false, enabled: true, allowed: false }, { id: "gemini", label: "Google (Gemini, free tier)", configured: true, enabled: true, allowed: true }],
    saved: { revision, config, at: revision ? ago(1) : null, by: revision ? "Khaneil" : null, reason: "" },
    effective: { light: { ok: true, provider: "gemini", model: "gemini-3.5-flash-lite", source: "default" }, advanced: { ok: true, provider: "gemini", model: ((config.models as Record<string, string> | undefined)?.advanced) ?? "gemini-3.8-flash", source: revision ? "saved" : "default" } },
    limits: { requestsPerDay: 10, usedToday: 3, maxClass: "aggregate" },
    lastCall: { id: "int_8f2a01c9d3e4b5a6f7c8", at: ago(2_200), model: "gemini-3.5-flash-lite", state: "done", configRev: 0, reason: "" },
    verified: null,
    history: [...history].reverse(),
  });
  return async (route: import("@playwright/test").Route) => {
    if (route.request().method() === "GET") return route.fulfill({ status: 200, json: view() });
    const b = JSON.parse(route.request().postData() ?? "{}") as { action: string; config: Record<string, unknown> };
    const changes = [{ field: "advanced model", before: "default", after: (b.config.models as Record<string, string>)?.advanced ?? "default" }];
    if (b.action === "validate") return route.fulfill({ status: 200, json: { valid: true, revision, changes, effective: view().effective } });
    revision += 1;
    config = b.config;
    history.push({ revision, kind: "set", at: ago(0), by: "Khaneil", reason: "", changes });
    return route.fulfill({ status: 200, json: { saved: true, revision, changes, view: view() } });
  };
}

async function open(page: Page, runtime: { status: number; json: unknown }) {
  const cfg = configServer();
  await page.route("**/api/**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/api/data/runtime") return route.fulfill(runtime);
    if (u.pathname === "/api/ops/agent-config") return cfg(route);
    if (u.pathname.startsWith("/api/github")) {
      const body = answer(u.pathname.slice("/api/github".length) + u.search);
      return route.fulfill({ status: body == null ? 404 : 200, json: body ?? { message: "Not Found" } });
    }
    return route.fulfill({ status: 404, json: { message: "Not in this check." } });
  });
  await openAtlas(page);
  await goTo(page, "Cloud");
  await settle(page, 2);
}

for (const [name, viewport] of [["desktop", { width: 1512, height: 900 }], ["phone", { width: 393, height: 852 }]] as const) {
  test.describe(name, () => {
    test.use({ viewport });

    test("running, with history, jobs, agents and safety", async ({ page }) => {
      mkdirSync(OUT, { recursive: true });
      await open(page, { status: 200, json: status(true) });
      const main = page.locator(".cloud-page");
      await expect(main).toContainText("Is it running?");
      await expect(main).toContainText("331 of 952 MB");
      await expect(main).toContainText("AI spend on cloud jobs");
      await expect(main).toContainText("$0.0061");
      await expect(main.locator(".cloud-chart > span")).toHaveCount(24);
      await expect(main).toContainText("Memory is above it");
      await expect(main.getByRole("table").nth(0)).toContainText("Repository health report");
      await expect(main).toContainText("inside Andre's job");
      await expect(main.locator(".cloud-dispatcher")).toContainText("Dispatched by Yusuf");
      await expect(main.locator(".cloud-dispatcher")).toContainText("no model calls");
      await expect(main.getByRole("button", { name: "Open in Library" })).toHaveCount(2);
      await expect(main).toContainText("Falls back to your Macs");
      await expect(main).toContainText("1 done, 1 failed in 24 h");
      await expect(main.getByRole("table").nth(1)).toContainText("claude-haiku-5-5 · 7 calls");
      await page.screenshot({ path: `${OUT}/${name}-cloud-top.png` });
      // The page scrolls inside the app frame: a tall window shows all of it in one picture.
      await page.setViewportSize({ width: viewport.width, height: name === "phone" ? 4600 : 1700 });
      await settle(page, 1);
      await page.screenshot({ path: `${OUT}/${name}-cloud.png` });
    });

    test("Configure drawer: check on the server, confirm, read back", async ({ page }) => {
      mkdirSync(OUT, { recursive: true });
      await open(page, { status: 200, json: status(true) });
      await page.getByRole("button", { name: /Configure Andre/ }).click();
      const drawer = page.getByRole("dialog", { name: /Configure Andre/ });
      await expect(drawer).toContainText("How it chooses AI");
      await expect(drawer.getByRole("radio", { name: /Balanced/ })).toBeDisabled();
      await expect(drawer.getByRole("button", { name: "Review changes" })).toBeDisabled();
      await page.screenshot({ path: `${OUT}/${name}-configure-open.png` });
      await drawer.getByLabel("Advanced steps").selectOption("gemini-3.6-flash");
      await drawer.getByRole("button", { name: "Review changes" }).click();
      await expect(drawer).toContainText("checked this on the server: allowed");
      await expect(drawer).toContainText("+ advanced model: gemini-3.6-flash");
      await drawer.getByRole("button", { name: "Review changes" }).or(drawer.getByRole("button", { name: "Confirm" })).last().scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${OUT}/${name}-configure-review.png` });
      await drawer.getByRole("button", { name: "Confirm" }).click();
      await expect(drawer).toContainText("Saved as revision 1");
      await expect(drawer).toContainText("Waiting for the next call");
      await expect(drawer.locator(".acfg-hist li")).toHaveCount(1);
      await page.screenshot({ path: `${OUT}/${name}-configure-saved.png` });
    });

    test("before 0026: says the history isn't kept yet", async ({ page }) => {
      await open(page, { status: 200, json: status(false) });
      await expect(page.locator(".cloud-page")).toContainText("doesn't keep heartbeat history yet");
      await page.screenshot({ path: `${OUT}/${name}-no-history.png` });
    });

    test("site not reachable", async ({ page }) => {
      await open(page, { status: 503, json: { message: "The Atlas database isn't set up on the site yet." } });
      await expect(page.locator(".cloud-page")).toContainText("database isn't set up");
      await page.screenshot({ path: `${OUT}/${name}-off.png` });
    });
  });
}
