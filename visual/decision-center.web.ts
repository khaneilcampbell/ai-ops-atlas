import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";
import { openMacAtlas } from "./macBridge";
import type { Db } from "../server/data/db";
import { forOwner, type Seams } from "../server/missions/api";
import { createProposal, recordReview, submitProposal } from "../server/decisions/engine";
import { receiveActionResult, sha256Hex, type ActionEnvelope } from "../server/decisions/actions";
import { sampleProposal } from "../src/decisions/fixtures";

// Mission Control > Decisions (design A) as the hosted page shows it. Nothing is hand-written: the
// real decision engine runs on an in-memory PostgreSQL (PGlite, every migration) behind the page's
// /api/missions routes. n8n and GitHub are stand-ins that send nothing anywhere. Screenshots go to
// visual/out/decision-center/ (not baselines).
// Run with: npx playwright test -c visual/decision-center.config.ts
const OUT = process.env.DECISION_SHOTS ?? join(import.meta.dirname, "out", "decision-center");
const TIME = Date.parse("2026-12-11T15:00:00Z");
const PAGE = "<h1>Atlas mission engine</h1><p>How approvals bind to exact actions.</p>";
const HEAD = "a".repeat(40);

function pgliteDb(p: Pick<PGlite, "query">, top?: PGlite): Db {
  const self: Db = {
    query: async <T,>(text: string, params: unknown[] = []) => (await p.query<T>(text, params)).rows,
    tx: async <T,>(fn: (d: Db) => Promise<T>) => (top ? top.transaction((t) => fn(pgliteDb(t))) : fn(self)),
  };
  return self;
}

async function setup() {
  const pg = new PGlite();
  const dir = join(import.meta.dirname, "..", "db", "migrations");
  for (const f of readdirSync(dir).filter((f) => /^\d{4}_.*\.sql$/.test(f) && !f.endsWith(".down.sql")).sort()) await pg.exec(readFileSync(join(dir, f), "utf8"));
  const db = pgliteDb(pg, pg);
  const plan = structuredClone(sampleProposal().actionPlan) as { params: Record<string, unknown> }[];
  plan[0].params.content_sha256 = await sha256Hex(PAGE);
  const d = await createProposal(db, sampleProposal({ actionPlan: plan as never }), "agent-operations-lead", TIME);
  await submitProposal(db, d.id, "agent-operations-lead", TIME);
  await recordReview(db, d.id, "atlas-health-monitor", "passed", "Only merged pull requests are cited.", TIME);
  const sent: ActionEnvelope[] = [];
  const github = (async (url: string) => {
    const path = url.replace("https://api.github.com/repos/khaneilcampbell/khaneilcampbell.com", "");
    const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
    if (path === "/pulls/61") return ok({ number: 61, state: "open", draft: true, merged: false, head: { ref: plan[0].params.branch, sha: HEAD }, base: { ref: "main" }, html_url: "https://github.com/khaneilcampbell/khaneilcampbell.com/pull/61" });
    if (path.startsWith("/pulls/61/files")) return ok([{ filename: plan[0].params.path, status: "added" }]);
    if (path.startsWith("/contents/")) return ok({ encoding: "base64", content: btoa(PAGE) });
    if (path.startsWith(`/commits/${HEAD}/check-runs`)) return ok({ check_runs: [{ name: "Site CI", status: "completed", conclusion: "success" }, { name: "Site Checks", status: "completed", conclusion: "success" }] });
    return new Response("{}", { status: 404 });
  }) as unknown as typeof fetch;
  const seams: Seams = { db, now: () => TIME, stop: async () => null, roster: async () => [], actionAdapter: { configured: true, send: async (e) => (sent.push(e), { state: "accepted" }) }, githubFetch: github };
  /** The stand-in n8n: reports the draft PR it was asked to open. */
  const report = async () => {
    for (const e of sent.splice(0))
      await receiveActionResult(db, { contract: "ATLAS_ACTION_RESULT", version: 1, actionId: e.actionId, idempotencyKey: e.idempotencyKey, nonce: e.nonce, executionId: "3105", kind: "succeeded",
        artifact: { repo: "khaneilcampbell/khaneilcampbell.com", prNumber: 61, prUrl: "https://github.com/khaneilcampbell/khaneilcampbell.com/pull/61", branch: plan[0].params.branch, headSha: HEAD } }, TIME);
  };
  return { pg, seams, report };
}

async function open(page: Page, s: Awaited<ReturnType<typeof setup>>) {
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    if (p.startsWith("/api/missions/decisions")) {
      const r = await forOwner(new Request(req.url(), { method: req.method(), headers: { "content-type": "application/json", "cf-access-authenticated-user-email": "Khaneil" }, body: req.method() === "POST" ? (req.postData() ?? "{}") : undefined }), {}, p.replace("/api/missions/", ""), s.seams);
      return route.fulfill({ status: r.status, json: await r.json() });
    }
    return route.fulfill({ status: 404, json: { message: "Not in this check." } });
  });
  await openAtlas(page, { time: TIME });
  await goTo(page, "Mission");
  await settle(page, 2);
}

test.use({ deviceScaleFactor: 2 });

for (const [width, height] of [[1512, 1100], [390, 844]] as const) {
  test(`Decision Center ${width}`, async ({ page }) => {
    test.setTimeout(240_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    const s = await setup();
    await open(page, s);
    const card = page.getByRole("region", { name: "Decisions" });
    await expect(card).toContainText("DEC-001");
    const shot = async (name: string) => {
      await settle(page, 2);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      // Tall enough that the whole card fits without scrolling (same width), then back.
      const box = await card.boundingBox();
      await page.setViewportSize({ width, height: Math.max(height, Math.ceil((box?.y ?? 0) + (box?.height ?? 0) + 200)) });
      await settle(page, 1);
      await page.addStyleTag({ content: "header.header, nav.phone-tabs { display: none !important; }" }).catch(() => {});
      await card.screenshot({ path: join(OUT, `${width}-${name}.png`) });
      await page.setViewportSize({ width, height });
    };
    await expect(card).toContainText("Awaiting your approval");
    // Related strip (mockup D): goal, mission, agents, actions and evidence for the decision.
    await expect(card.locator(".related-strip").first()).toContainText("Agents ·");
    await shot("1-awaiting");

    await card.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(card).toContainText("approved. Its action is ready to send");
    await card.getByRole("textbox", { name: "The page you approved (paste it)" }).fill(PAGE);
    await expect(card).toContainText("matches what you approved");
    await shot("2-approved-send");

    await card.getByRole("button", { name: "Send once" }).click();
    await expect(card).toContainText("Sent once");
    await s.report();
    await card.getByRole("button", { name: "Check GitHub now" }).click();
    await expect(card).toContainText("exactly what you approved");
    await shot("3-checked");
    await s.pg.close();
  });
}

// The same decision in the Mac app: it reads the list and history with its website sync key
// (live_owner_read missions/decisions[/<id>]) and decides through live_owner_act after Touch ID.
for (const [width, height] of [[1512, 1100], [390, 844]] as const) {
  test(`Decision Center in the Mac app ${width}`, async ({ page }) => {
    test.setTimeout(240_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    const s = await setup();
    const read = async (path: string) => (await forOwner(new Request(`https://atlas.test/api/missions/${path}`, { headers: { "cf-access-authenticated-user-email": "Khaneil" } }), {}, path, s.seams)).json();
    const list = (await read("decisions")) as { decisions: { id: string }[] };
    const reads: Record<string, unknown> = { "missions/decisions": list };
    for (const d of list.decisions) reads[`missions/decisions/${d.id}`] = await read(`decisions/${d.id}`);
    await openMacAtlas(page, reads);
    await goTo(page, "Mission");
    await settle(page, 2);
    const card = page.getByRole("region", { name: "Decisions" });
    await expect(card).toContainText("DEC-001");
    await expect(card).toContainText("Awaiting your approval");
    await expect(card.getByRole("button", { name: "Approve", exact: true })).toBeVisible();
    await expect(card.getByRole("button", { name: "Check GitHub now" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await card.scrollIntoViewIfNeeded();
    await settle(page, 1);
    await card.screenshot({ path: join(OUT, `${width}-mac.png`) });
    await s.pg.close();
  });
}
