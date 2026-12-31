import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";
import { answer } from "./github";
import type { Db } from "../server/data/db";
import { rosterFromFiles } from "../server/executive/roster";
import { advance, createMission, missionDeliverables, missionEvents, missionHandoffs, missionReceiptOf, missionView, overview, startMission, acceptMission, type Deps } from "../server/missions/engine";

// Atlas's free rules check on a live result (RELIABILITY-001 Phase 3, Khaneil picked "labels only" 2026-12-31).
// Starts from the same real-engine records as mission-outcome.web.ts, then marks its report as a live result and
// adds the atlas-rules verdict the check records (a controlled fixture, never production evidence).
// CHECK_BEFORE=1 leaves the verdict out (what the card showed before the check ran on arrival).
// Run with: npx playwright test -c visual/mission-outcome.config.ts rules-check
// (Copied set-up below.) Mission Outcome (ATLAS-UX-DEL-001, design A, Khaneil picked 2026-12-26), in Mission Control and in Workflow
// Intelligence. Nothing is hand-written: the real engine runs on an in-memory PostgreSQL (PGlite) with every
// migration. The mission is shaped like ATLAS-017 (a planning objective run as a dry run, then accepted), so
// the card must say no plan exists and never pass the simulated placeholders off as the finished product.
// Screenshots go to visual/out/mission-outcome/ (not baselines).
// Run with: npx playwright test -c visual/mission-outcome.config.ts
// OUTCOME_BEFORE=1 takes the same screens without checking for the card (for a before picture).
const OUT = process.env.OUTCOME_SHOTS ?? join(import.meta.dirname, "out", "rules-check");
const BEFORE = process.env.CHECK_BEFORE === "1";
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

/** The report as a live, unchecked result; with the check, its atlas-rules failure on the receipt. */
function asLive(data: Data): Data {
  type Row = Record<string, unknown> & { key: string; version: number; at: string };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a screenshot fixture edits the served JSON in place
  const d = structuredClone(data) as any;
  const id = d.o.missions[0].id;
  for (const m of d.o.missions) m.mode = "live";
  d.details[id].mission.mode = "live";
  for (const x of d.details[id].deliverables) x.dryRun = false;
  const r = d.receipts[id];
  r.mode = "live";
  const report = d.details[id].deliverables.find((x: Row) => x.key === "executive-report") as Row;
  if (!BEFORE)
    r.verification.reviews.latest.push({
      deliverableKey: report.key, version: report.version, lens: "commercial", reviewer: "atlas-rules", verdict: "verification_failed", method: "rules", at: report.at,
      findings: ["Sources: no https source is cited for an outside figure", "Confidence: confidence and limits are not stated"],
    });
  return d;
}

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

test.use({ deviceScaleFactor: 2 });

let data: Data;
test.beforeAll(async () => {
  data = asLive(await engineData());
});

for (const width of [1512, 390]) {
  test(`Rules check on a live result in Mission Control ${width}`, async ({ page }) => {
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
    const card = mission.locator('section[aria-label="Mission outcome"]');
    if (!BEFORE) {
      await expect(card.locator(".outcome-pill.failed")).toHaveText("Failed Atlas checks");
      await expect(card).toContainText("Failed Atlas's rules check: Sources: no https source");
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await card.screenshot({ path: join(OUT, `${BEFORE ? "before" : "after"}-mission-control-${width}.png`) });
  });
}
