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
  const dry = await createMission(d, { objective: "Research, design, validate and prepare to launch one Benjaire AI product.", template: "ATLAS-001" }, OWNER);
  await approve();
  await advance(d, dry.id);
  await startMission(d, dry.id, OWNER);
  await createMission(d, { title: "Competitor research", objective: "Analyse competitors and alternatives to a reporting tool for small agencies.", mode: "live", budgetUsd: 1 }, OWNER);
  const names = new Map(roster.map((a) => [a.id, a.name]));
  const o = await overview(d, names);
  const details: Record<string, unknown> = {};
  for (const m of o.missions)
    details[m.id] = { mission: await missionView(db, m.id, names), events: await missionEvents(db, m.id), handoffs: await missionHandoffs(db, m.id), deliverables: await missionDeliverables(db, m.id) };
  await pg.close();
  return { o, details };
}

async function open(page: Page, data: Awaited<ReturnType<typeof engineData>>) {
  await page.route("**/api/**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/api/missions/overview") return route.fulfill({ status: 200, json: data.o });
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
    // New mission: ready-made missions as gold chips; tapping one fills the form and shows its plan.
    const form = card.locator("form.exec-form");
    await form.screenshot({ path: join(OUT, `form-${width}.png`) });
    const ready = form.getByRole("button", { name: "Passion Product 001 (Etsy)" });
    if (await ready.count()) {
      await ready.click();
      await expect(form.locator("textarea")).toHaveValue(/digital-first Etsy product/);
      await expect(form).toContainText("You decide: Pick the product and confirm it's copyright-safe");
      await expect(form).toContainText("4 departments · 9 steps · you decide once");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await form.screenshot({ path: join(OUT, `form-ready-${width}.png`) });
    }
    await card.locator(".exec-goal-top", { hasText: "ATLAS-001" }).click();
    await settle(page, 1);
    const dry = card.locator(".exec-goal").filter({ hasText: "ATLAS-001" });
    await expect(dry).toContainText("Executive concept approval");
    await expect(dry).toContainText("Deliverables");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await dry.screenshot({ path: join(OUT, `dry-run-${width}.png`) });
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
