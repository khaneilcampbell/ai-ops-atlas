import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";
import { answer } from "./github";
import type { Db } from "../server/data/db";
import { rosterFromFiles } from "../server/executive/roster";
import { advance, createMission, missionDeliverables, missionEvents, missionHandoffs, missionView, overview, startMission, type Deps } from "../server/missions/engine";

// Mission Control > Organizational Missions as the hosted page shows it. Nothing is hand-written:
// the real mission engine runs on an in-memory PostgreSQL (PGlite). One ATLAS-001 dry run waits at
// the concept gate with simulated deliverables; one live competitor mission waits for approval
// (live with a test-only orchestrator that sends nothing). Screenshots go to
// visual/out/organizational-missions/ (not baselines).
// Run with: npx playwright test -c visual/organizational-missions.config.ts
const OUT = process.env.ORG_MISSIONS_SHOTS ?? join(import.meta.dirname, "out", "organizational-missions");
const OWNER = "khaneil@example.com";

function pgliteDb(p: Pick<PGlite, "query">, top?: PGlite): Db {
  const self: Db = {
    query: async <T,>(text: string, params: unknown[] = []) => (await p.query<T>(text, params)).rows,
    tx: async <T,>(fn: (d: Db) => Promise<T>) => (top ? top.transaction((t) => fn(pgliteDb(t))) : fn(self)),
  };
  return self;
}

async function engineData() {
  const pg = new PGlite();
  const mig = (f: string) => readFileSync(join(import.meta.dirname, "..", "db", "migrations", f), "utf8");
  for (const f of ["0001_atlas_core.sql", "0002_executive.sql", "0003_agent_memory.sql", "0004_engineering.sql", "0005_missions.sql", "0006_departments.sql"]) await pg.exec(mig(f));
  const dir = join(import.meta.dirname, "..", "catalog");
  const files = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith(".yaml")).map((f) => [f, readFileSync(join(dir, f), "utf8")]));
  const roster = rosterFromFiles(files);
  const db = pgliteDb(pg, pg);
  const d: Deps = {
    db,
    roster: async () => roster,
    stop: async () => null,
    now: () => Date.parse("2026-11-30T15:00:00Z"),
    live: true,
    adapter: { configured: true, dispatch: async () => ({ state: "accepted" as const }) } as unknown as Deps["adapter"],
  };
  const approve = () => db.query("UPDATE atlas.approvals SET status = 'approved', reviewer = $1, decided_at = now() WHERE status = 'pending'", [OWNER]);
  const dry = await createMission(d, { objective: "Research, design, validate and prepare to launch one Benjaire AI product.", template: "ATLAS-001", noGoalReason: "it is a sample mission for this check." }, OWNER);
  await approve();
  await advance(d, dry.id);
  await startMission(d, dry.id, OWNER);
  await createMission(d, { title: "Competitor research", objective: "Analyse competitors and alternatives to a reporting tool for small agencies.", mode: "live", budgetUsd: 1, noGoalReason: "it is a sample mission for this check." }, OWNER);
  const names = new Map(roster.map((a) => [a.id, a.name]));
  const o = await overview(d, names);
  const details: Record<string, unknown> = {};
  for (const m of o.missions)
    details[m.id] = { mission: await missionView(db, m.id, names), events: await missionEvents(db, m.id), handoffs: await missionHandoffs(db, m.id), deliverables: await missionDeliverables(db, m.id) };
  await pg.close();
  return { o, details };
}

// Organizational Learning's server answer (GET /api/missions/learning). A screenshot fixture, labelled
// "Fixture:" on screen: production has no scored live mission yet (Dec 10).
const LEARNING_FIXTURE = {
  scoresKept: true,
  scores: [
    { agentId: "benjaire-product-lab", work: "research.competitors", steps: 2, avgScore: 82, lastAt: "2026-12-10T15:00:00.000Z" },
    { agentId: "agent-operations-lead", work: "mission.report", steps: 1, avgScore: 70, lastAt: "2026-12-10T15:00:00.000Z" },
  ],
  lessons: [
    { id: "00000000-0000-4000-8000-000000000001", agentId: "benjaire-product-lab", title: "Lessons from Compare listings (ATLAS-003)", content: "Lesson: Fixture: pricing pages change often, so cite the date checked.\nImprovement: Fixture: compare against the free tier first.", missionCode: "ATLAS-003", createdAt: "2026-12-10T15:00:00.000Z" },
  ],
  memory: { total: 10, verified: 0, unverified: 10, lessons: 1, byCategory: { operational: 9, project_knowledge: 1 } },
};

async function open(page: Page, data: Awaited<ReturnType<typeof engineData>>) {
  await page.route("**/api/**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/api/missions/overview") return route.fulfill({ status: 200, json: data.o });
    if (u.pathname === "/api/missions/learning") return route.fulfill({ status: 200, json: LEARNING_FIXTURE });
    const id = u.pathname.match(/^\/api\/missions\/([0-9a-f-]{36})$/)?.[1];
    if (id && data.details[id]) return route.fulfill({ status: 200, json: data.details[id] });
    if (u.pathname.startsWith("/api/github")) {
      const body = answer(u.pathname.slice("/api/github".length) + u.search);
      return route.fulfill({ status: body == null ? 404 : 200, json: body ?? { message: "Not Found" } });
    }
    return route.fulfill({ status: 404, json: { message: "Not in this check." } });
  });
  await openAtlas(page);
  await goTo(page, "Mission");
  const card = page.locator('section[aria-label="Organizational Missions"]');
  await card.evaluate((e) => e.scrollIntoView({ block: "start" }));
  await settle(page, 1);
  return card;
}

test.use({ deviceScaleFactor: 2 });

for (const width of [1512, 390]) {
  test(`Organizational Missions ${width}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height: 2600 });
    const data = await engineData();
    const card = await open(page, data);
    await expect(card).toContainText("Live missions are on");
    await expect(card).toContainText("Competitor research");
    // The first open mission (newest: the live one) opens with its approval waiting.
    await expect(card).toContainText("Approve the mission (live, up to $1.00)");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await card.screenshot({ path: join(OUT, `overview-${width}.png`) });
    // Waiting for you: how the mission will run, right above Approve (design 1A).
    const approvals = card.locator(".org-approvals").first();
    if (await approvals.locator('[data-testid="how-it-runs"]').count()) {
      await expect(approvals).toContainText("How it will run:");
      await expect(approvals).toContainText("Mission limits:");
    }
    await approvals.screenshot({ path: join(OUT, `approval-${width}.png`) });
    // AI and cost above Approve (ATLAS-CTRL-001 Phase 4, design B): each agent's AI from the code ceiling.
    await expect(approvals.locator('[data-testid="ai-cost"]')).toContainText("Most this mission's AI can cost");
    // Related strip (mockup D): what the open mission connects to; each chip opens its record.
    const strip = card.locator(".related-strip").first();
    await expect(strip).toContainText("Agents ·");
    await expect(strip).toContainText("Tasks ·");
    await strip.screenshot({ path: join(OUT, `related-${width}.png`) });
    // New mission: ready-made missions as gold chips; tapping one fills the form and shows its plan.
    const form = card.locator("form.exec-form");
    await form.screenshot({ path: join(OUT, `form-${width}.png`) });
    const ready = form.getByRole("button", { name: "Benjaire · Path to First Revenue" });
    if (await ready.count()) {
      await ready.click();
      await expect(form.locator("textarea")).toHaveValue(/digital-first products under a \$50 ceiling/);
      await expect(form).toContainText("You decide: Confirm the shortlist is copyright-safe before any numbers");
      await expect(form).toContainText("4 departments · 16 steps · you decide 4 times");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await form.screenshot({ path: join(OUT, `form-ready-${width}.png`) });
    }
    // Operation Cloud Independence (CLOUD-001): started from any device, Andre's review runs on the Oracle worker.
    const cloud = form.getByRole("button", { name: "Operation Cloud Independence" });
    await cloud.click();
    await expect(form).toContainText("2 departments · 3 steps · no decisions after you start it");
    await expect(form).toContainText("Review Atlas's operational readiness on the cloud worker");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await form.screenshot({ path: join(OUT, `form-cloud-${width}.png`) });
    await cloud.click();
    // The two CrewAI crews on the Oracle worker (Khaneil, 2026-12-21): Leila's six specialists, Andre + Connor.
    for (const [name, step, file] of [
      ["Operation Product Intelligence", "Leila's six specialists research a product niche", "form-product-intel"],
      ["Operation Crew Health", "Andre with Connor", "form-crew-health"],
    ] as const) {
      const chip = form.getByRole("button", { name });
      await chip.click();
      await expect(form).toContainText("no decisions after you start it");
      await expect(form).toContainText(step);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await form.screenshot({ path: join(OUT, `${file}-${width}.png`) });
      await chip.click();
    }
    // Samuel's repository health report (ENG-REPO-001, Khaneil's card 2026-12-21), also on the Oracle worker.
    const repo = form.getByRole("button", { name: "Repository health report" });
    await repo.click();
    await expect(form).toContainText("2 departments · 3 steps · no decisions after you start it");
    await expect(form).toContainText("Samuel reports on the repository's health from GitHub facts");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await form.screenshot({ path: join(OUT, `form-repo-${width}.png`) });
    await repo.click();
    // Every new mission names the goal it serves, or says why it serves none (cohesion P0, 2026-12-14).
    const plan = form.getByRole("button", { name: "Plan mission" });
    await expect(form).toContainText("Goal it serves");
    await expect(plan).toBeDisabled();
    await form.locator("select").first().selectOption("none");
    await form.getByPlaceholder("it keeps Atlas itself running").fill("it keeps Atlas itself running");
    if ((await form.locator("textarea").inputValue()).trim().length >= 12) await expect(plan).toBeEnabled();
    await form.screenshot({ path: join(OUT, `form-goal-${width}.png`) });
    await expect(card.locator(".exec-goal-top").first()).toContainText("No goal");
    await card.locator(".exec-goal-top", { hasText: "ATLAS-001" }).click();
    await settle(page, 1);
    const dry = card.locator(".exec-goal").filter({ hasText: "ATLAS-001" });
    await expect(dry).toContainText("Executive concept approval");
    await expect(dry).toContainText("Deliverables");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await dry.screenshot({ path: join(OUT, `dry-run-${width}.png`) });
    // ATLAS-001 has paid agents (Elijah, Daniel), so its AI and cost box offers "Free AI only for this mission".
    const ai = dry.locator('[data-testid="ai-cost"]').first();
    await expect(ai).toContainText("Free AI only for this mission");
    await expect(ai).toContainText("up to $");
    await ai.screenshot({ path: join(OUT, `ai-cost-${width}.png`) });
  });

  test(`Organizational Learning ${width}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height: 2600 });
    await open(page, await engineData());
    await page.evaluate(() => import(/* @vite-ignore */ "/src/intelligenceCore/runtime.tsx").then((m: { openCore: () => void }) => m.openCore()));
    const learn = page.getByRole("region", { name: "Organizational Learning" });
    await learn.waitFor();
    await learn.evaluate((e) => e.scrollIntoView({ block: "start" }));
    await settle(page, 1);
    if (await learn.locator(".icore-learn-answers").count()) {
      await expect(learn).toContainText("3 scored steps, average 78");
      await expect(learn).toContainText("1 lesson to check");
      await expect(learn.getByRole("button", { name: "Verify" })).toBeVisible();
      await expect(learn).toContainText("Operational 9");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await learn.screenshot({ path: join(OUT, `learning-${width}.png`) });
  });

  test(`Organizational Missions not set up ${width}`, async ({ page }) => {
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/api/**", (r) =>
      new URL(r.request().url()).pathname === "/api/missions/overview"
        ? r.fulfill({ status: 503, json: { message: "The mission tables aren't in the database yet (apply db/migrations/0005_missions.sql)." } })
        : r.fulfill({ status: 404, json: { message: "Not in this check." } }),
    );
    await openAtlas(page);
    await goTo(page, "Mission");
    const card = page.locator('section[aria-label="Organizational Missions"]');
    await expect(card).toContainText("apply db/migrations/0005_missions.sql");
    await card.screenshot({ path: join(OUT, `not-set-up-${width}.png`) });
  });
}

// Thread 61: a failed crew step says why it failed and what to do next, with Fix with Claude beside
// Retry. The error strings are the real ones from ATLAS-021 (atlas.runtime_jobs, 2026-12-31); the
// mission around them is the engine's sample, marked blocked for this check.
const FAILED_STEPS = [
  "Stopped before the crew finished: refused: Atlas did not answer: failed Claude refused: benjaire-ops-monitor already ran 25 times today (limit 24). Then Gemini: Gemini didn't answer usably (timeout): UNAVAILABLE: This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later..",
  "The crew finished but 7 check(s) failed, so nothing is offered as a result.",
];
for (const width of [1512, 390]) {
  test(`Failed mission steps ${width}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height: 2600 });
    const data = await engineData();
    type Shown = { id: string; state: string; tasks?: Record<string, unknown>[] };
    const first = (data.o as { missions: Shown[] }).missions[0];
    const fail = (m: Shown) => {
      m.state = "BLOCKED";
      m.tasks?.slice(0, FAILED_STEPS.length).forEach((t, i) => Object.assign(t, { state: "failed", attempts: 3, error: FAILED_STEPS[i], agentId: "benjaire-ops-monitor", agentName: "Andre Thompson" }));
    };
    fail(first);
    fail((data.details[first.id] as { mission: Shown }).mission);
    const card = await open(page, data);
    const graph = card.locator(".org-graph").first();
    await graph.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await expect(graph).toContainText("The limit is now 48 a day");
    await expect(graph).toContainText("failed Atlas's quality checks");
    await expect(graph.getByRole("link", { name: /Fix with Claude/ })).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await settle(page, 1);
    await graph.screenshot({ path: join(OUT, `failed-steps-${width}.png`) });
  });
}
