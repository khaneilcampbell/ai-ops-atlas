import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";
import { answer } from "./github";
import type { Db } from "../server/data/db";
import { rosterFromFiles } from "../server/executive/roster";
import { acceptMission, advance, createMission, missionDeliverables, missionEvents, missionHandoffs, missionReceiptOf, missionView, overview, receiveMessage, startMission, type Deps } from "../server/missions/engine";
import { fileMissionReport } from "../server/missions/libraryFiling";
import { SCHEMA_VERSION } from "../src/missions/protocol";
import type { IngestBody } from "../src/library/model";

// Mission report in the Library (Dec 26 follow-up to ATLAS-UX-DEL-001). The real engine on PGlite runs a LIVE
// mission to acceptance from n8n-shaped completion reports (no n8n, no network), then files its report through
// the real filing code with the Library write replaced, so the Mission Outcome must show "Mission report" with
// Open in Library. OUTCOME_BEFORE=1 skips the filing, for the before picture.
// Run with: npx playwright test -c visual/mission-outcome.config.ts mission-report
const OUT = process.env.OUTCOME_SHOTS ?? join(import.meta.dirname, "out", "mission-outcome");
const BEFORE = process.env.OUTCOME_BEFORE === "1";
const OWNER = "khaneil@example.com";
const NOW = Date.parse("2026-12-26T09:00:00Z");
const OUTPUT_ID = "out_0123456789abcdef0123";

function pgliteDb(p: Pick<PGlite, "query">, top?: PGlite): Db {
  const self: Db = {
    query: async <T,>(text: string, params: unknown[] = []) => (await p.query<T>(text, params)).rows,
    tx: async <T,>(fn: (d: Db) => Promise<T>) => (top ? top.transaction((t) => fn(pgliteDb(t))) : fn(self)),
  };
  return self;
}

type Sent = { task_key: string; department: string; nonce: string; idempotency_key: string; attempt: number; task_id: string; agent_id: string; mission_id: string; correlation_id: string };

async function engineData() {
  const pg = new PGlite();
  const dirM = join(import.meta.dirname, "..", "db", "migrations");
  for (const f of readdirSync(dirM).filter((f) => /^\d{4}_.*(?<!\.down)\.sql$/.test(f)).sort()) await pg.exec(readFileSync(join(dirM, f), "utf8"));
  const dir = join(import.meta.dirname, "..", "catalog");
  const roster = rosterFromFiles(Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith(".yaml")).map((f) => [f, readFileSync(join(dir, f), "utf8")])));
  const db = pgliteDb(pg, pg);
  const sent: Sent[] = [];
  const d: Deps = {
    db,
    roster: async () => roster,
    stop: async () => null,
    now: () => NOW,
    live: true,
    adapter: { configured: true, dispatch: async (e: Sent) => (sent.push(e), { state: "accepted" as const }) } as unknown as Deps["adapter"],
  };
  const approve = () => db.query("UPDATE atlas.approvals SET status = 'approved', reviewer = $1, decided_at = now() WHERE status = 'pending'", [OWNER]);
  const m = await createMission(d, { objective: "Research the market and competitors for a reporting tool for small agencies", mode: "live", budgetUsd: 1.5, noGoalReason: "it is a sample mission for this check." }, OWNER);
  await approve();
  await advance(d, m.id);
  await startMission(d, m.id, OWNER);
  for (let i = 0; i < 12; i++) {
    await approve();
    await advance(d, m.id);
    const v = await missionView(db, m.id);
    if (v.state === "REVIEW") break;
    for (const e of sent.splice(0)) {
      const want = v.plan!.tasks.find((x) => x.key === e.task_key)!.deliverables;
      await receiveMessage(
        d,
        {
          schema_version: SCHEMA_VERSION,
          message_id: `n8n-${e.task_key}-${e.attempt}`,
          mission_id: e.mission_id,
          task_id: e.task_id,
          source_department: e.department,
          source_agent: e.agent_id,
          target_department: "agent_operations",
          target_agent: "agent-operations-lead",
          message_type: "completion_report",
          objective: e.task_key,
          status: "completed",
          summary: `Sourced ${e.task_key.replace(/-/g, " ")} for a reporting tool for small agencies.`,
          findings: ["Three established competitors price per client seat.", "Agencies ask for white-label PDF reports."],
          deliverable_ids: want,
          evidence_refs: [{ kind: "url", ref: "https://example.com/agency-reporting-market", title: "Agency reporting market" }],
          dependencies: [],
          approval_required: false,
          correlation_id: e.correlation_id,
          attempt: e.attempt,
          idempotency_key: e.idempotency_key,
          nonce: e.nonce,
          execution_id: `12${e.attempt}0`,
          cost_usd: 0.14,
          fact_check: { checked: 2, supported: 2, unsupported: [], unclear: 0 },
          dry_run: false,
          sent_at: new Date(NOW).toISOString(),
        },
        { role: "agent" },
      );
    }
  }
  await acceptMission(d, m.id, OWNER);
  const names = new Map(roster.map((a) => [a.id, a.name]));
  let filed: IngestBody | null = null;
  if (!BEFORE)
    await fileMissionReport({ LIVE: {} as never }, db, m.id, names, {
      ingest: async (_env, body) => ((filed = body), [{ artifact: body.artifacts[0]!.id, outputId: OUTPUT_ID, version: 1, storage: "saved" as const }]),
    });
  const o = await overview(d, names);
  const details: Record<string, unknown> = {};
  const receipts: Record<string, unknown> = {};
  for (const x of o.missions) {
    details[x.id] = { mission: await missionView(db, x.id, names), events: await missionEvents(db, x.id), handoffs: await missionHandoffs(db, x.id), deliverables: await missionDeliverables(db, x.id) };
    receipts[x.id] = await missionReceiptOf(db, x.id, names);
  }
  await pg.close();
  return { o, details, receipts, code: o.missions[0]!.code, state: (await Promise.resolve(o.missions[0]!.state)) as string, filed: filed as IngestBody | null };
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

test.use({ deviceScaleFactor: 2 });

let data: Data;
test.beforeAll(async () => {
  data = await engineData();
});

for (const width of [1512, 390]) {
  test(`Mission report in the Library ${width}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    expect(data.state).toBe("COMPLETED");
    if (!BEFORE) expect(data.filed?.source.mission).toBe(data.code);
    await page.setViewportSize({ width, height: 2600 });
    await serve(page, data);
    const list = page.locator('section[aria-label="Organizational Missions"]');
    await list.evaluate((e) => e.scrollIntoView({ block: "start" }));
    const more = list.getByRole("button", { name: /^Show \d+ closed mission/ });
    if (await more.count()) await more.click();
    await settle(page, 1);
    const mission = list.locator(".exec-goal").filter({ hasText: data.code });
    if (!(await mission.locator(".exec-goal-body").count())) await mission.locator(".exec-goal-top").click();
    await settle(page, 1);
    const card = mission.locator('section[aria-label="Mission outcome"]');
    await expect(card).toContainText("1 · Requested");
    if (!BEFORE) {
      const row = card.locator(".outcome-product.filed");
      await expect(row).toContainText("Mission report");
      await expect(row).toContainText("In the Library");
      await expect(row.getByRole("button", { name: "Open in Library" })).toBeVisible();
    } else await expect(card.locator(".outcome-product.filed")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await mission.screenshot({ path: join(OUT, `${BEFORE ? "before" : "after"}-mission-report-${width}.png`) });
  });
}
