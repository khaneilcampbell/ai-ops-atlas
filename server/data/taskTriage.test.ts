import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { forAgent, forOwner, type DataEnv } from "./api";
import type { Db } from "./db";
import { closeReplacedTasks, readTaskTriage, TRIAGE_ACTOR } from "./taskTriage";

// Task triage against a real PostgreSQL in PGlite: reading changes nothing, and the only task ever
// closed is a queued, agent-filed, unconfirmed periodic task with a newer open one of the same kind.

const MIG = (f: string) => readFileSync(new URL(`../../db/migrations/${f}`, import.meta.url), "utf8");
const NOW = Date.parse("2026-12-15T13:40:00Z");
let pg: PGlite;
let db: Db;

async function add(title: string, over: { status?: string; origin?: string; createdBy?: string; createdAt?: string; confirmed?: boolean; dedupeKey?: string } = {}): Promise<string> {
  const { rows } = await pg.query<{ id: string }>(
    `INSERT INTO atlas.tasks (title, description, area, status, priority, source, origin, created_by, updated_by, created_at, owner_confirmed_at, dedupe_key)
     VALUES ($1, 'Filed by a workflow.', 'business', $2, 'medium', 'n8n', $3, $4, $4, $5, $6, $7) RETURNING id`,
    [title, over.status ?? "queued", over.origin ?? "agent", over.createdBy ?? "task-writer", over.createdAt ?? "2026-12-14T13:00:00Z", over.confirmed ? "2026-12-14T14:00:00Z" : null, over.dedupeKey ?? null],
  );
  return rows[0].id;
}
const task = async (id: string) => (await pg.query<{ status: string; description: string; updated_by: string }>("SELECT status, description, updated_by FROM atlas.tasks WHERE id = $1", [id])).rows[0];
const W50 = "Accessory prices moved: 111 changes, 0 new (2026-W50)";
const W51 = "Accessory prices moved: 36 changes, 498 new (2026-W51)";

beforeAll(async () => {
  pg = new PGlite();
  await pg.exec(MIG("0001_atlas_core.sql"));
  await pg.exec(MIG("0003_agent_memory.sql"));
  await pg.exec("INSERT INTO atlas.schema_migrations (version, name) VALUES (1, 'atlas_core'), (3, 'agent_memory')");
  db = { query: async <T,>(t: string, p: unknown[] = []) => (await pg.query<T>(t, p)).rows, tx: async (fn) => pg.transaction((t) => fn({ query: async <T,>(q: string, ps: unknown[] = []) => (await t.query<T>(q, ps)).rows, tx: async (f) => f(db) })) };
});
afterAll(async () => pg.close());

describe("task triage on the server", () => {
  it("reads every open task with its lane and changes nothing", async () => {
    const old = await add(W50, { createdAt: "2026-12-07T13:00:00Z" });
    await add(W51);
    await add("Decide on Agent Factory proposal: Governance Audit Log");
    await add("Finished long ago", { status: "completed" });
    const t = await readTaskTriage(db, NOW);
    expect(t.counts).toEqual({ needs_owner: 1, agent: 0, superseded: 1, aging: 0, unowned: 1 });
    expect(t.tasks.find((x) => x.taskId === old)).toMatchObject({ lane: "superseded", title: W50, createdBy: "task-writer" });
    expect((await task(old)).status).toBe("queued");
  });

  it("closes the replaced task, says what replaced it, and does nothing the second time", async () => {
    const [{ id: old }] = (await pg.query<{ id: string }>("SELECT id FROM atlas.tasks WHERE title = $1", [W50])).rows;
    expect(await closeReplacedTasks(db, NOW)).toEqual([old]);
    const row = await task(old);
    expect(row).toMatchObject({ status: "cancelled", updated_by: TRIAGE_ACTOR });
    expect(row.description).toContain("Filed by a workflow.");
    expect(row.description).toContain(`Closed by Atlas on 2026-12-15: replaced by "${W51}"`);
    expect(await closeReplacedTasks(db, NOW)).toEqual([]);
    const open = (await pg.query<{ title: string }>("SELECT title FROM atlas.tasks WHERE status = 'queued' ORDER BY title")).rows.map((r) => r.title);
    expect(open).toEqual([W51, "Decide on Agent Factory proposal: Governance Audit Log"].sort());
  });

  it("leaves a replaced task alone when Khaneil filed or confirmed it, or work on it has started", async () => {
    const mine = await add("Rent report: 2 changes (2026-W50)", { origin: "owner", createdBy: "rent", createdAt: "2026-12-07T13:00:00Z" });
    await add("Rent report: 1 change (2026-W51)", { origin: "owner", createdBy: "rent" });
    const confirmed = await add("Stock report: 4 low (2026-W50)", { createdBy: "stock", createdAt: "2026-12-07T13:00:00Z", confirmed: true });
    await add("Stock report: 1 low (2026-W51)", { createdBy: "stock" });
    const running = await add("Lead report: 3 new (2026-W50)", { createdBy: "leads", createdAt: "2026-12-07T13:00:00Z", status: "running" });
    await add("Lead report: 5 new (2026-W51)", { createdBy: "leads" });
    expect(await closeReplacedTasks(db, NOW)).toEqual([]);
    for (const id of [mine, confirmed]) expect((await task(id)).status).toBe("queued");
    expect((await task(running)).status).toBe("running");
  });

  it("never closes a handoff, a decision for Khaneil or an old task", async () => {
    const ids = [
      await add("Prepare an application pack (handed over by career-research)", { dedupeKey: "handoff:career-studio-lead.application-pack", createdAt: "2026-11-01T00:00:00Z" }),
      await add("Needs Khaneil: Unit tests failure (93650f5)", { createdAt: "2026-11-01T00:00:00Z" }),
      await add("Review workflows by agent (2026-11-20)", { createdAt: "2026-11-20T00:00:00Z" }),
    ];
    expect(await closeReplacedTasks(db, NOW)).toEqual([]);
    for (const id of ids) expect((await task(id)).status).toBe("queued");
  });

  it("closes last week's task the moment a workflow files this week's, and shows Khaneil the sorted list", async () => {
    const KEY = "t".repeat(40);
    const ENV: DataEnv = { ATLAS_DATA_KEYS: `task-writer:${KEY}` };
    const old = await add("Shop traffic: 40 visits (2026-W50)", { createdAt: "2026-12-07T13:00:00Z" });
    const filed = await forAgent(
      new Request("https://atlas.test/api/hooks/data/records/tasks", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${KEY}`, "idempotency-key": "triage-test-1" }, body: JSON.stringify({ fields: { title: "Shop traffic: 55 visits (2026-W51)", area: "business" } }) }),
      ENV,
      "records/tasks",
      { db, sink: () => {} },
    );
    expect(filed.status).toBe(201);
    expect(((await filed.json()) as { replacedClosed?: string[] }).replacedClosed).toEqual([old]);
    expect((await task(old)).status).toBe("cancelled");

    const seen = await forOwner(new Request("https://atlas.test/api/data/overview", { headers: { "cf-access-authenticated-user-email": "khaneil@example.com" } }), ENV, "overview", { db, sink: () => {} });
    expect(seen.status).toBe(200);
    const { waiting } = (await seen.json()) as { waiting: { tasks: { title: string; lane: string }[]; counts: Record<string, number> } };
    // The three still counted are the protected ones from the test above (Khaneil's, confirmed, running).
    expect(waiting.counts.superseded).toBe(3);
    expect(waiting.tasks.filter((t) => t.title.startsWith("Shop traffic"))).toMatchObject([{ title: "Shop traffic: 55 visits (2026-W51)", lane: "unowned" }]);
  });
});
