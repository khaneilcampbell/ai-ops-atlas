import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";
import { answer } from "./github";
import type { Db } from "../server/data/db";
import { rosterFromFiles } from "../server/executive/roster";
import { advance, createMission, missionDeliverables, missionEvents, missionHandoffs, missionReceiptOf, missionView, overview, startMission, type Deps } from "../server/missions/engine";

// Mission Receipt at the top of a mission (design A, Khaneil picked 2026-12-22). Nothing is hand-written: the
// real engine runs on an in-memory PostgreSQL (PGlite) with every migration, and the receipt is the one the
// site would serve for that mission. ATLAS-001 runs as a dry run and waits at its concept gate, so its receipt reads "Not finished yet", never successful.
// Screenshots go to visual/out/mission-receipt/ (not baselines).
// Run with: npx playwright test -c visual/mission-receipt.config.ts
// RECEIPT_BEFORE=1 takes the same shots without checking for the card (for a before picture).
const OUT = process.env.RECEIPT_SHOTS ?? join(import.meta.dirname, "out", "mission-receipt");
const BEFORE = process.env.RECEIPT_BEFORE === "1";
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
    now: () => Date.parse("2026-11-30T15:00:00Z"),
    live: true,
    adapter: { configured: true, dispatch: async () => ({ state: "accepted" as const }) } as unknown as Deps["adapter"],
  };
  const approve = () => db.query("UPDATE atlas.approvals SET status = 'approved', reviewer = $1, decided_at = now() WHERE status = 'pending'", [OWNER]);
  const dry = await createMission(d, { objective: "Research, design, validate and prepare to launch one Benjaire AI product.", template: "ATLAS-001", noGoalReason: "it is a sample mission for this check." }, OWNER);
  await approve();
  await advance(d, dry.id);
  await startMission(d, dry.id, OWNER);
  const names = new Map(roster.map((a) => [a.id, a.name]));
  const o = await overview(d, names);
  const details: Record<string, unknown> = {};
  const receipts: Record<string, unknown> = {};
  for (const m of o.missions) {
    details[m.id] = { mission: await missionView(db, m.id, names), events: await missionEvents(db, m.id), handoffs: await missionHandoffs(db, m.id), deliverables: await missionDeliverables(db, m.id) };
    receipts[m.id] = await missionReceiptOf(db, m.id, names);
  }
  await pg.close();
  return { o, details, receipts };
}

async function open(page: Page, data: Awaited<ReturnType<typeof engineData>>) {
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
  const card = page.locator('section[aria-label="Organizational Missions"]');
  await card.evaluate((e) => e.scrollIntoView({ block: "start" }));
  await settle(page, 1);
  return card;
}

test.use({ deviceScaleFactor: 2 });

for (const width of [1512, 390]) {
  test(`Mission receipt ${width}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height: 2600 });
    const card = await open(page, await engineData());
    const mission = card.locator(".exec-goal").filter({ hasText: "ATLAS-001" });
    await expect(mission).toContainText("Executive concept approval");
    if (!BEFORE) {
      // Since ATLAS-UX-DEL-001 the receipt sits folded inside the Mission Outcome card as its proof.
      await mission.locator("summary", { hasText: "Proof and verification" }).click();
      const receipt = mission.locator('section[aria-label="Mission receipt"]');
      await expect(receipt).toContainText("Outcome");
      await expect(receipt).toContainText("Not finished yet");
      await expect(receipt).toContainText("Dry run · nothing ran for real");
      await expect(receipt).toContainText("0 of 3");
      await expect(receipt).toContainText("Where it stands");
      await expect(receipt).not.toContainText("Successful");
      await expect(receipt).toContainText("Who did what");
      await receipt.locator("summary", { hasText: "Who did what" }).click();
      await settle(page, 1);
      await receipt.screenshot({ path: join(OUT, `receipt-${width}.png`) });
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await mission.screenshot({ path: join(OUT, `${BEFORE ? "before" : "after"}-mission-${width}.png`) });
  });
}
