import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { expect, test, type Page } from "@playwright/test";
import { goTo, openAtlas, settle } from "./atlas";
import { answer } from "./github";
import type { Db } from "../server/data/db";
import { rosterFromFiles } from "../server/executive/roster";
import { acceptMission, advance, createMission, missionDeliverables, missionEvents, missionHandoffs, missionView, overview, receiveMessage, startMission, type Deps } from "../server/missions/engine";
import { SCHEMA_VERSION } from "../src/missions/protocol";

// Natural language Mission Control, the whole first mission as the hosted page shows it. Nothing is
// hand-written: the real missions engine runs on an in-memory PostgreSQL (PGlite) behind the page's
// /api routes, and a test-only orchestrator stands in for n8n (it sends nothing anywhere), answering
// with reports shaped like the real orchestrator's (n8n execution 1203). Screenshots go to
// visual/out/mission-control/ (not baselines).
// Run with: npx playwright test -c visual/mission-control.config.ts
const OUT = process.env.MISSION_CONTROL_SHOTS ?? join(import.meta.dirname, "out", "mission-control");
const OWNER = "khaneil@example.com";
const TIME = Date.parse("2026-11-30T21:00:00Z");

function pgliteDb(p: Pick<PGlite, "query">, top?: PGlite): Db {
  const self: Db = {
    query: async <T,>(text: string, params: unknown[] = []) => (await p.query<T>(text, params)).rows,
    tx: async <T,>(fn: (d: Db) => Promise<T>) => (top ? top.transaction((t) => fn(pgliteDb(t))) : fn(self)),
  };
  return self;
}

type Sent = { task_key: string; nonce: string; idempotency_key: string; attempt: number; task_id: string; agent_id: string; mission_id: string; correlation_id: string };

async function engine() {
  const pg = new PGlite();
  const mig = (f: string) => readFileSync(join(import.meta.dirname, "..", "db", "migrations", f), "utf8");
  for (const f of ["0001_atlas_core.sql", "0002_executive.sql", "0003_agent_memory.sql", "0004_engineering.sql", "0005_missions.sql"]) await pg.exec(mig(f));
  const dir = join(import.meta.dirname, "..", "catalog");
  const roster = rosterFromFiles(Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith(".yaml")).map((f) => [f, readFileSync(join(dir, f), "utf8")])));
  const names = new Map(roster.map((a) => [a.id, a.name]));
  const db = pgliteDb(pg, pg);
  const sent: Sent[] = [];
  const d: Deps = {
    db,
    roster: async () => roster,
    stop: async () => null,
    now: () => TIME,
    live: true,
    adapter: { configured: true, dispatch: async (e: Sent) => (sent.push(e), { state: "accepted" as const }) } as unknown as Deps["adapter"],
  };
  const detail = async (id: string) => ({ mission: await missionView(db, id, names), events: await missionEvents(db, id), handoffs: await missionHandoffs(db, id), deliverables: await missionDeliverables(db, id) });
  /** The stand-in orchestrator: answers each dispatched task like the real one does. */
  const reportAll = async (id: string) => {
    for (let round = 0; round < 4; round++) {
      await advance(d, id);
      const v = await missionView(db, id, names);
      for (const e of sent.splice(0)) {
        const want = v.plan!.tasks.find((t) => t.key === e.task_key)!.deliverables;
        await receiveMessage(d, {
          schema_version: SCHEMA_VERSION, message_id: `n8n-${e.task_key}-${e.attempt}`, mission_id: e.mission_id, task_id: e.task_id,
          source_department: "business_operations", source_agent: e.agent_id, target_department: "agent_operations", target_agent: "agent-operations-lead",
          message_type: "completion_report", objective: e.task_key, status: "completed",
          summary: e.task_key === "market" ? "Small agencies spend 4 to 6 hours a month assembling client reports; demand is for white-label, automated PDFs." : "Five established tools price per client seat; none bundles narrative summaries for agencies under 10 people.",
          findings: ["Agencies want white-label PDF reports.", "Per-seat pricing is the norm."], deliverable_ids: want,
          evidence_refs: [{ kind: "n8n_execution", ref: `130${round}` }, { kind: "url", ref: "https://example.com/agency-reporting-survey", title: "Agency reporting survey (fixture)" }],
          dependencies: [], approval_required: false, correlation_id: e.correlation_id, attempt: e.attempt, idempotency_key: e.idempotency_key, nonce: e.nonce,
          execution_id: `130${round}`, cost_usd: 0.14, dry_run: false, sent_at: new Date(TIME).toISOString(),
        }, { role: "agent" });
      }
    }
  };
  return { pg, db, d, names, detail, reportAll };
}

async function open(page: Page, e: Awaited<ReturnType<typeof engine>>) {
  // The site's autonomy ceiling (server/opsControl.ts), held in memory for this check.
  let ceiling: Record<string, unknown> = { level: 3, budgetCeilingUsd: 3, maxTasks: 10, maxDeadlineDays: 14 };
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const p = u.pathname;
    try {
      if (p === "/api/ops/autonomy") {
        if (req.method() === "POST") ceiling = { ...ceiling, ...req.postDataJSON() };
        return route.fulfill({ status: 200, json: { settings: ceiling, at: null, by: null } });
      }
      // Ask Atlas's AI fallback: a stand-in for Claude's reading (the real call goes through the gateway).
      if (p === "/api/missions/understand") return route.fulfill({ status: 200, json: /acting weird/i.test(req.postDataJSON()?.text ?? "") ? { state: "read", work: ["monitor.health"], rationale: "", costUsd: 0.001 } : { state: "unread", reason: "Not in this check." } });
      if (p === "/api/missions/overview") return route.fulfill({ status: 200, json: await overview(e.d, e.names) });
      if (p === "/api/missions/missions" && req.method() === "POST") return route.fulfill({ status: 200, json: { mission: await createMission(e.d, req.postDataJSON(), OWNER) } });
      const dec = p.match(/^\/api\/data\/approvals\/([^/]+)\/decision$/);
      if (dec) {
        const ok = req.postDataJSON().decision === "approve";
        await e.db.query("UPDATE atlas.approvals SET status = $2, reviewer = $3, decided_at = now() WHERE id = $1", [dec[1], ok ? "approved" : "rejected", OWNER]);
        for (const m of (await overview(e.d, e.names)).missions) await advance(e.d, m.id);
        return route.fulfill({ status: 200, json: { message: ok ? "Approved." : "Rejected." } });
      }
      const act = p.match(/^\/api\/missions\/([0-9a-f-]{36})\/(start|accept)$/);
      if (act) {
        if (act[2] === "start") {
          await startMission(e.d, act[1], OWNER);
          await e.reportAll(act[1]);
        } else await acceptMission(e.d, act[1], OWNER);
        return route.fulfill({ status: 200, json: { message: "Done." } });
      }
      const id = p.match(/^\/api\/missions\/([0-9a-f-]{36})$/)?.[1];
      if (id) return route.fulfill({ status: 200, json: await e.detail(id) });
      if (p.startsWith("/api/github")) {
        const body = answer(p.slice("/api/github".length) + u.search);
        return route.fulfill({ status: body == null ? 404 : 200, json: body ?? { message: "Not Found" } });
      }
    } catch (err) {
      return route.fulfill({ status: 400, json: { message: err instanceof Error ? err.message : String(err) } });
    }
    return route.fulfill({ status: 404, json: { message: "Not in this check." } });
  });
  await openAtlas(page, { time: TIME });
  await goTo(page, "Mission");
  await settle(page, 1);
}

test.use({ deviceScaleFactor: 2 });

for (const [width, height] of [[1512, 1100], [390, 844]] as const) {
  test(`Mission Control ${width}`, async ({ page }) => {
    test.setTimeout(300_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    const e = await engine();
    await open(page, e);
    const shot = async (name: string) => {
      await settle(page, 2);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: join(OUT, `${width}-${name}.png`) });
    };
    await page.keyboard.press("Control+Shift+K");
    await settle(page, 3);
    const mc = page.getByRole("dialog", { name: "Atlas Mission Control" });
    await expect(mc).toBeVisible();
    // One simple box first; the modes, autonomy and limits sit behind More options (Dec 21).
    await mc.getByRole("button", { name: /More options/ }).click();
    await mc.getByRole("tab", { name: "Research" }).click();
    await shot("1-open");

    // The live budget field saves to the site when Khaneil leaves it.
    const budget = mc.getByRole("textbox", { name: "Live budget" });
    await budget.fill("8");
    await budget.press("Enter");
    await expect(mc.getByRole("status")).toContainText("Saved to Atlas");
    await expect(budget).toHaveValue("8.00");
    await shot("1b-limits-saved");

    // A vague request gets one clarifying question.
    const box = mc.getByRole("textbox", { name: "Tell Atlas what you want" });
    await mc.getByRole("tab", { name: "Execute" }).click();
    await box.fill("Do something useful");
    await box.press("Enter");
    await settle(page, 3);
    await expect(mc).toContainText("Which part should agents work on?");
    await shot("2-clarify");

    // Everyday wording is understood without naming a department (Dec 22, Khaneil's example).
    await mc.getByRole("button", { name: "New" }).click();
    await mc.getByRole("tab", { name: "Execute" }).click();
    await box.fill("Test all agents connectivity");
    await box.press("Enter");
    await settle(page, 3);
    if (!process.env.ASK_BEFORE) await expect(mc).toContainText("I read that as a system health check");
    await shot("2b-everyday-words");

    // Words the rules can't read go to Claude (stand-in here), which names the work.
    await mc.getByRole("button", { name: "New" }).click();
    await mc.getByRole("tab", { name: "Execute" }).click();
    await box.fill("My agents are acting weird lately");
    await box.press("Enter");
    await settle(page, 3);
    await expect(mc).toContainText("Claude read that as system health check");
    await shot("2c-ai-reading");

    // A real objective in Research mode: plan, agents, live in n8n, cost.
    await mc.getByRole("button", { name: "New" }).click();
    await mc.getByRole("tab", { name: "Research" }).click();
    await box.fill("Research the market and competitors for a reporting tool for small agencies, under $1.50");
    await box.press("Enter");
    await settle(page, 3);
    await expect(mc.getByLabel("Execution graph").last()).toContainText("Live in n8n");
    await shot("3-plan");

    // Send stays off until Khaneil picks the goal it serves, or says why none (UX-003 picker, design A).
    const send = mc.getByRole("button", { name: /Send live mission/ });
    await expect(send).toBeDisabled();
    await expect(mc).toContainText("Pick the goal it serves, or say why it serves none, to send it.");
    await mc.getByRole("combobox", { name: "Goal it serves" }).selectOption("none");
    await mc.getByRole("textbox", { name: "No goal, because" }).fill("it is a market check for a product idea, not yet a goal");
    await expect(send).toBeEnabled();
    await shot("3b-goal-picker");

    // Follow-up in the same conversation, then send.
    await send.click();
    await settle(page, 3);
    await expect(mc).toContainText("Approve the mission (live, up to $1.50)");
    await shot("4-sent-awaiting-approval");

    await mc.getByRole("button", { name: "Approve", exact: true }).first().click();
    await settle(page, 3);
    await expect(mc.getByRole("button", { name: "Start", exact: true })).toBeVisible();
    await mc.getByRole("button", { name: "Start", exact: true }).click();
    await settle(page, 3);
    await expect(mc).toContainText("Result validated");
    await mc.locator(".mc-result").last().scrollIntoViewIfNeeded();
    await shot("5-validated-result");
    await e.pg.close();
  });
}
