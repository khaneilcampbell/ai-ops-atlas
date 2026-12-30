import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";
import { answer } from "./github";
import type { Db } from "../server/data/db";
import { rosterFromFiles } from "../server/executive/roster";
import { advance, createMission, missionDeliverables, missionEvents, missionHandoffs, missionReceiptOf, missionView, overview, startMission, acceptMission, type Deps } from "../server/missions/engine";

// Mission Outcome (ATLAS-UX-DEL-001, design A, Khaneil picked 2026-12-26), in Mission Control and in Workflow
// Intelligence. Nothing is hand-written: the real engine runs on an in-memory PostgreSQL (PGlite) with every
// migration. The mission is shaped like ATLAS-017 (a planning objective run as a dry run, then accepted), so
// the card must say no plan exists and never pass the simulated placeholders off as the finished product.
// Screenshots go to visual/out/mission-outcome/ (not baselines).
// Run with: npx playwright test -c visual/mission-outcome.config.ts
// OUTCOME_BEFORE=1 takes the same screens without checking for the card (for a before picture).
const OUT = process.env.OUTCOME_SHOTS ?? join(import.meta.dirname, "out", "mission-outcome");
const BEFORE = process.env.OUTCOME_BEFORE === "1";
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
  const dirM = join(import.meta.dirname, "..", "db", "migrations");
  for (const f of readdirSync(dirM).filter((f) => /^\d{4}_.*(?<!\.down)\.sql$/.test(f)).sort()) await pg.exec(readFileSync(join(dirM, f), "utf8"));
  const dir = join(import.meta.dirname, "..", "catalog");
  const files = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith(".yaml")).map((f) => [f, readFileSync(join(dir, f), "utf8")]));
  const roster = rosterFromFiles(files);
  const db = pgliteDb(pg, pg);
  const d: Deps = {
    db,
    roster: async () => roster,
    stop: async () => null,
    now: () => Date.parse("2026-12-24T23:17:00Z"),
    live: true,
    adapter: { configured: true, dispatch: async () => ({ state: "accepted" as const }) } as unknown as Deps["adapter"],
  };
  const approve = () => db.query("UPDATE atlas.approvals SET status = 'approved', reviewer = $1, decided_at = now() WHERE status = 'pending'", [OWNER]);
  const m = await createMission(d, { objective: "Make a plan to make me more competitive as an Applied AI Engineer", mode: "dry_run", noGoalReason: "it is a sample mission for this check." }, OWNER);
  await approve();
  await advance(d, m.id);
  await startMission(d, m.id, OWNER);
  for (let i = 0; i < 12; i++) {
    await approve();
    await advance(d, m.id);
    const [{ state }] = await db.query<{ state: string }>("SELECT state FROM atlas.missions WHERE id = $1", [m.id]);
    if (state === "REVIEW") break;
  }
  await acceptMission(d, m.id, OWNER);
  const names = new Map(roster.map((a) => [a.id, a.name]));
  const o = await overview(d, names);
  const details: Record<string, unknown> = {};
  const receipts: Record<string, unknown> = {};
  for (const x of o.missions) {
    details[x.id] = { mission: await missionView(db, x.id, names), events: await missionEvents(db, x.id), handoffs: await missionHandoffs(db, x.id), deliverables: await missionDeliverables(db, x.id) };
    receipts[x.id] = await missionReceiptOf(db, x.id, names);
  }
  await pg.close();
  return { o, details, receipts, code: o.missions[0]!.code };
}

type Data = Awaited<ReturnType<typeof engineData>>;

async function serve(page: Page, data: Data) {
  await page.route("**/api/**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/api/missions/overview") return route.fulfill({ status: 200, json: data.o });
    const id = u.pathname.match(/^\/api\/missions\/([0-9a-f-]{36})$/)?.[1];
    if (id && data.details[id]) return route.fulfill({ status: 200, json: data.details[id] });
    const rid = u.pathname.match(/^\/api\/missions\/([0-9a-f-]{36})\/receipt$/)?.[1];
    if (rid && data.receipts[rid]) return route.fulfill({ status: 200, json: data.receipts[rid] });
    if (u.pathname.startsWith("/api/github")) {
      const body = answer(u.pathname.slice("/api/github".length) + u.search);
      return route.fulfill({ status: body == null ? 404 : 200, json: body ?? { message: "Not Found" } });
    }
    return route.fulfill({ status: 404, json: { message: "Not in this check." } });
  });
  await openAtlas(page);
  await goTo(page, "Mission");
}

async function expectOutcome(card: Locator) {
  await expect(card).toContainText("1 · Requested");
  await expect(card).toContainText("Make a plan to make me more competitive as an Applied AI Engineer");
  await expect(card).toContainText("Nothing real");
  await expect(card).toContainText("The finished plan");
  await expect(card).toContainText("Missing");
  await expect(card).toContainText("Simulated (dry run)");
  await expect(card).toContainText("No file to open");
  await expect(card).toContainText("will not rerun this mission");
  await expect(card).not.toContainText("Verified by Atlas");
  await expect(card.locator("a")).toHaveCount(0);
}

test.use({ deviceScaleFactor: 2 });

let data: Data;
test.beforeAll(async () => {
  data = await engineData();
});

for (const width of [1512, 390]) {
  test(`Mission outcome in Mission Control ${width}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height: 2600 });
    await serve(page, data);
    const list = page.locator('section[aria-label="Organizational Missions"]');
    await list.evaluate((e) => e.scrollIntoView({ block: "start" }));
    await list.getByRole("button", { name: /^Show \d+ closed mission/ }).click();
    await settle(page, 1);
    const mission = list.locator(".exec-goal").filter({ hasText: data.code });
    if (!(await mission.locator(".exec-goal-body").count())) await mission.locator(".exec-goal-top").click();
    await settle(page, 1);
    if (!BEFORE) {
      // Accepted, but nothing real ran: the list says so instead of "Completed".
      await expect(mission.locator(".exec-goal-top")).toContainText("Dry run finished");
      await expect(mission.locator(".exec-goal-top")).not.toContainText("Completed");
      const card = mission.locator('section[aria-label="Mission outcome"]');
      await expectOutcome(card);
      await card.locator("summary", { hasText: "Proof and verification" }).click();
      await expect(card.locator('section[aria-label="Mission receipt"]')).toContainText("Unverified");
      await card.locator("summary", { hasText: "Proof and verification" }).click();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await mission.screenshot({ path: join(OUT, `${BEFORE ? "before" : "after"}-mission-control-${width}.png`) });
  });

  test(`Mission outcome in Workflow Intelligence ${width}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height: 1800 });
    await serve(page, data);
    await page.getByRole("button", { name: "Workflow Intelligence" }).first().click();
    await settle(page, 1);
    const select = page.locator(".wf-goal-pick select").first();
    if (!BEFORE) {
      const option = select.locator("option", { hasText: `${data.code} ·` });
      await expect(option).toContainText("(Dry run finished)");
      const value = await option.getAttribute("value");
      await select.selectOption(value!);
      await settle(page, 1);
      const panel = page.locator('section[aria-label="Mission"]');
      await expectOutcome(panel.locator('section[aria-label="Mission outcome"]'));
      await expect(panel).toContainText("Open the full mission in Mission Control");
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: join(OUT, `${BEFORE ? "before" : "after"}-workflow-intelligence-${width}.png`), fullPage: true });
  });
}
