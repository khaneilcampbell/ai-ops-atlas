import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../data/db";
import { rosterFromFiles } from "../executive/roster";
import {
  acceptMission,
  advance,
  cancelMission,
  closePartial,
  createMission,
  missionHandoffs,
  missionView,
  pauseMission,
  receiveMessage,
  resumeMission,
  retryTask,
  startMission,
  tickAll,
  type Deps,
  type DryRunScript,
} from "./engine";
import { SCHEMA_VERSION } from "../../src/missions/protocol";
import { forOwner } from "./api";

// The mission engine against a real PostgreSQL (PGlite running migrations 0001-0005 for real).
// Every mission here is a dry run: nothing calls n8n, a model or the network.

const MIG = (f: string) =>
  readFileSync(new URL(`../../db/migrations/${f}`, import.meta.url), "utf8");
let pg: PGlite;
let db: Db;

function pgliteDb(p: Pick<PGlite, "query">, top?: PGlite): Db {
  const self: Db = {
    query: async <T>(text: string, params: unknown[] = []) =>
      (await p.query<T>(text, params)).rows,
    tx: async <T>(fn: (d: Db) => Promise<T>) =>
      top ? top.transaction((t) => fn(pgliteDb(t))) : fn(self),
  };
  return self;
}

const catalogDir = new URL("../../catalog/", import.meta.url).pathname;
const files = Object.fromEntries(
  readdirSync(catalogDir)
    .filter((f) => f.endsWith(".yaml"))
    .map((f) => [f, readFileSync(join(catalogDir, f), "utf8")]),
);
const ROSTER = rosterFromFiles(files);

beforeAll(async () => {
  pg = new PGlite();
  db = pgliteDb(pg, pg);
});
afterAll(async () => {
  await pg.close();
});

let clock = Date.parse("2026-11-29T12:00:00Z");
let stopReason: string | null;
let script: DryRunScript | undefined;
const deps = (over: Partial<Deps> = {}): Deps => ({
  db,
  roster: async () => ROSTER,
  stop: async () => stopReason,
  now: () => clock,
  dryRun: script,
  ...over,
});

beforeEach(async () => {
  await db.query("DROP SCHEMA IF EXISTS atlas CASCADE");
  for (const f of [
    "0001_atlas_core.sql",
    "0002_executive.sql",
    "0003_agent_memory.sql",
    "0004_engineering.sql",
    "0005_missions.sql",
  ])
    await pg.exec(MIG(f));
  clock = Date.parse("2026-11-29T12:00:00Z");
  stopReason = null;
  script = undefined;
});

const OWNER = "khaneil@example.com";
const ATLAS001 = {
  objective:
    "Research, design, validate and prepare to launch one Benjaire AI product.",
  template: "ATLAS-001",
};

async function approvePending(reviewer = OWNER) {
  const rows = await db.query<{ id: string }>(
    "UPDATE atlas.approvals SET status = 'approved', reviewer = $1, decided_at = now() WHERE status = 'pending' RETURNING id",
    [reviewer],
  );
  return rows.length;
}
const view = (id: string) => missionView(db, id);
const task = async (id: string, key: string) =>
  (await view(id)).tasks.find((t) => t.key === key)!;

async function runningMission() {
  const m = await createMission(deps(), ATLAS001, OWNER);
  await approvePending();
  await advance(deps(), m.id);
  await startMission(deps(), m.id, OWNER);
  return m;
}

describe("ATLAS-001 dry run", () => {
  it("plans across all six departments and waits for Khaneil's approval", async () => {
    const m = await createMission(deps(), ATLAS001, OWNER);
    expect(m.code).toBe("ATLAS-001");
    expect(m.state).toBe("AWAITING_APPROVAL");
    expect(m.mode).toBe("dry_run");
    expect(m.plan?.departments).toHaveLength(6);
    expect(m.tasks).toHaveLength(16);
    expect(m.tasks.every((t) => t.state === "pending")).toBe(true);
    const [a] = await db.query<{ requested_by: string; status: string }>(
      "SELECT requested_by, status FROM atlas.approvals",
    );
    expect(a).toMatchObject({
      requested_by: "agent-operations-lead",
      status: "pending",
    });
    // Nothing runs before approval, however often Atlas reconciles.
    await tickAll(deps(), "test");
    await expect(startMission(deps(), m.id, OWNER)).rejects.toThrow(
      /Approve the mission/,
    );
  });

  it("runs end to end through both approval gates, with handoffs between departments", async () => {
    const m = await runningMission();
    let v = await view(m.id);
    expect(v.state).toBe("RUNNING"); // waiting on the concept gate, which only Khaneil can open
    expect(v.progress.awaitingApproval).toBe(1);
    expect((await task(m.id, "market-research")).state).toBe("completed");
    expect((await task(m.id, "competitor-analysis")).state).toBe("completed");
    expect((await task(m.id, "customer-requirements")).state).toBe("completed");
    expect((await task(m.id, "concept-approval")).state).toBe(
      "awaiting_approval",
    );
    expect((await task(m.id, "technical-feasibility")).state).toBe("pending");

    expect(await approvePending()).toBe(1);
    await advance(deps(), m.id);
    expect((await task(m.id, "prototype")).state).toBe("completed");
    expect((await task(m.id, "release-approval")).state).toBe(
      "awaiting_approval",
    );
    expect((await task(m.id, "pricing")).state).toBe("pending");

    expect(await approvePending()).toBe(1);
    await advance(deps(), m.id);
    v = await view(m.id);
    expect(v.state).toBe("REVIEW");
    expect(v.tasks.every((t) => t.state === "completed")).toBe(true);
    expect(v.spentUsd).toBe(0);

    const deliverables = await db.query<{
      deliverable_key: string;
      dry_run: boolean;
      verified: boolean;
    }>(
      "SELECT deliverable_key, dry_run, verified FROM atlas.mission_deliverables WHERE mission_id = $1",
      [m.id],
    );
    expect(deliverables.map((d) => d.deliverable_key)).toEqual(
      expect.arrayContaining([
        "market-research-pdf",
        "competitor-analysis-xlsx",
        "executive-report",
      ]),
    );
    expect(deliverables.every((d) => d.dry_run && !d.verified)).toBe(true);
    const handoffs = await missionHandoffs(db, m.id);
    expect(
      handoffs.some(
        (h) =>
          h.messageType === "task_handoff" &&
          h.sourceDepartment === "ai_engineering" &&
          h.targetDepartment === "security_infrastructure",
      ),
    ).toBe(true);
    // Dry runs never become organizational knowledge.
    expect(await db.query("SELECT 1 FROM atlas.memory_items")).toHaveLength(0);

    await acceptMission(deps(), m.id, OWNER);
    expect((await view(m.id)).state).toBe("COMPLETED");
  });

  it("refuses an approval decided by the requester, and cancels on rejection", async () => {
    const m = await createMission(deps(), ATLAS001, OWNER);
    await approvePending("agent-operations-lead");
    await advance(deps(), m.id);
    expect((await view(m.id)).state).toBe("CANCELLED");

    const m2 = await createMission(deps(), ATLAS001, OWNER);
    await db.query(
      "UPDATE atlas.approvals SET status = 'rejected', reviewer = $1, decided_at = now() WHERE status = 'pending'",
      [OWNER],
    );
    await advance(deps(), m2.id);
    expect((await view(m2.id)).state).toBe("CANCELLED");
  });

  it("refuses the approval if the plan changed after Khaneil approved it", async () => {
    const m = await createMission(deps(), ATLAS001, OWNER);
    await approvePending();
    await db.query("UPDATE atlas.missions SET budget_usd = 9 WHERE id = $1", [
      m.id,
    ]);
    await advance(deps(), m.id);
    expect((await view(m.id)).state).toBe("CANCELLED");
  });

  it("refuses live missions in Phase 1", async () => {
    await expect(
      createMission(deps(), { ...ATLAS001, mode: "live" }, OWNER),
    ).rejects.toThrow(/Phase 2/);
  });

  it("caps open missions at three", async () => {
    for (let i = 0; i < 3; i++) await createMission(deps(), ATLAS001, OWNER);
    await expect(createMission(deps(), ATLAS001, OWNER)).rejects.toThrow(
      /limit is 3/,
    );
  });
});

describe("failures, revisions and recovery", () => {
  it("retries a failed task up to three attempts, then blocks the mission", async () => {
    script = (t) =>
      t.key === "market-research"
        ? { kind: "fail", error: "search provider timed out" }
        : { kind: "complete" };
    const m = await runningMission();
    const t = await task(m.id, "market-research");
    expect(t.state).toBe("failed");
    expect(t.attempts).toBe(3);
    expect((await view(m.id)).state).toBe("BLOCKED");
    expect((await task(m.id, "concept-approval")).state).toBe("pending");

    script = undefined;
    await retryTask(deps(), m.id, t.id, OWNER, { note: "provider back" });
    expect((await task(m.id, "market-research")).state).toBe("completed");
    expect((await task(m.id, "concept-approval")).state).toBe(
      "awaiting_approval",
    );
  });

  it("sends the prototype back when a review requests changes, and resets the later work", async () => {
    let once = true;
    script = (t) => {
      if (t.key === "security-review" && once) {
        once = false;
        return {
          kind: "changes",
          findings: ["Secrets are logged in plain text."],
        };
      }
      return { kind: "complete" };
    };
    const m = await runningMission();
    await approvePending();
    await advance(deps(), m.id);
    const proto = await task(m.id, "prototype");
    expect(proto.revisions).toBe(1);
    expect(proto.state).toBe("completed");
    expect((await task(m.id, "security-review")).outcome).toBe("passed");
    const versions = await db.query<{ version: number }>(
      "SELECT version FROM atlas.mission_deliverables WHERE mission_id = $1 AND deliverable_key = 'prototype-evidence' ORDER BY version",
      [m.id],
    );
    expect(versions.map((v) => v.version)).toEqual([1, 2]);
    expect((await task(m.id, "release-approval")).state).toBe(
      "awaiting_approval",
    );
  });

  it("stops after two revisions and leaves the decision to Khaneil", async () => {
    script = (t) =>
      t.key === "quality-review"
        ? { kind: "changes", findings: ["Still no tests."] }
        : { kind: "complete" };
    const m = await runningMission();
    await approvePending();
    await advance(deps(), m.id);
    expect((await task(m.id, "prototype")).revisions).toBe(2);
    expect((await task(m.id, "quality-review")).outcome).toBe(
      "changes_requested",
    );
    const v = await view(m.id);
    expect(v.state).toBe("BLOCKED");
    await closePartial(deps(), m.id, OWNER);
    const after = await view(m.id);
    expect(after.state).toBe("REVIEW");
    expect(after.partial).toBe(true);
  });

  it("emergency stop pauses running missions; resume refuses while it is on", async () => {
    const m = await runningMission();
    stopReason = "Khaneil pressed stop";
    await advance(deps(), m.id);
    expect((await view(m.id)).state).toBe("PAUSED");
    await expect(resumeMission(deps(), m.id, OWNER)).rejects.toThrow(
      /emergency stop/,
    );
    stopReason = null;
    await resumeMission(deps(), m.id, OWNER);
    expect((await view(m.id)).state).toBe("RUNNING");
  });

  it("an unreadable emergency stop fails closed", async () => {
    const m = await runningMission();
    await advance(
      deps({ stop: async () => Promise.reject(new Error("down")) }),
      m.id,
    );
    expect((await view(m.id)).state).toBe("PAUSED");
  });

  it("restarting Atlas loses nothing: fresh deps continue from the database", async () => {
    script = (t) =>
      t.key === "technical-feasibility"
        ? { kind: "hold" }
        : { kind: "complete" };
    const m = await runningMission();
    await approvePending();
    await advance(deps(), m.id);
    expect((await task(m.id, "technical-feasibility")).state).toBe(
      "dispatching",
    );
    // A new process: the lease runs out with no report, and the attempt is retried.
    script = undefined;
    clock += 16 * 60_000;
    await tickAll(deps(), "restart");
    const t = await task(m.id, "technical-feasibility");
    expect(t.state).toBe("completed");
    expect(t.attempts).toBe(2);
  });

  it("pause and cancel stop work and cancel pending approvals", async () => {
    const m = await runningMission();
    await pauseMission(deps(), m.id, OWNER);
    expect((await view(m.id)).state).toBe("PAUSED");
    await cancelMission(deps(), m.id, OWNER);
    const v = await view(m.id);
    expect(v.state).toBe("CANCELLED");
    expect(
      v.tasks.filter((t) => t.state === "completed").length,
    ).toBeGreaterThan(0);
    const pending = await db.query(
      "SELECT 1 FROM atlas.approvals WHERE status = 'pending'",
    );
    expect(pending).toHaveLength(0);
  });

  it("missed deadline fails the mission", async () => {
    const m = await createMission(
      deps(),
      { ...ATLAS001, deadline: "2026-12-01T00:00:00Z" },
      OWNER,
    );
    await approvePending();
    await advance(deps(), m.id);
    await startMission(deps(), m.id, OWNER);
    clock = Date.parse("2026-12-02T00:00:00Z");
    await advance(deps(), m.id);
    expect((await view(m.id)).state).toBe("FAILED");
  });
});

describe("messages from outside", () => {
  async function held() {
    script = (t) =>
      t.key === "market-research" ? { kind: "hold" } : { kind: "complete" };
    const m = await runningMission();
    const [row] = await db.query<{
      id: string;
      idempotency_key: string;
      attempts: number;
      correlation_id: string;
    }>(
      "SELECT t.id, t.idempotency_key, t.attempts, m.correlation_id FROM atlas.mission_tasks t JOIN atlas.missions m ON m.id = t.mission_id WHERE t.mission_id = $1 AND t.plan_key = 'market-research'",
      [m.id],
    );
    return { m, row };
  }
  const message = (
    m: { id: string },
    row: {
      id: string;
      idempotency_key: string;
      attempts: number;
      correlation_id: string;
    },
    over: Record<string, unknown> = {},
  ) => ({
    schema_version: SCHEMA_VERSION,
    message_id: "external-1",
    mission_id: m.id,
    task_id: row.id,
    source_department: "business_operations",
    source_agent: "benjaire-product-lab",
    target_department: "executive",
    target_agent: "agent-operations-lead",
    message_type: "completion_report",
    objective: "Market research",
    status: "completed",
    summary: "Done.",
    findings: [],
    deliverable_ids: ["market-research-pdf"],
    evidence_refs: [{ kind: "task", ref: "x" }],
    dependencies: [],
    approval_required: false,
    correlation_id: row.correlation_id,
    attempt: row.attempts,
    idempotency_key: row.idempotency_key,
    nonce: "guessed-nonce",
    dry_run: true,
    sent_at: new Date(clock).toISOString(),
    ...over,
  });

  it("refuses a report without the attempt's one-time nonce", async () => {
    const { m, row } = await held();
    const r = await receiveMessage(deps(), message(m, row), { role: "agent" });
    expect(r.status).toBe(403);
    expect(r.body.message).toMatch(/nonce/);
    expect((await task(m.id, "market-research")).state).toBe("dispatching");
  });

  it("refuses a sender who isn't assigned the task", async () => {
    const { m, row } = await held();
    const r = await receiveMessage(
      deps(),
      message(m, row, {
        message_id: "external-2",
        source_agent: "soc-detection-lead",
        source_department: "security_infrastructure",
      }),
      { role: "agent" },
    );
    expect(r.status).toBe(403);
  });

  it("refuses a message for another mission's correlation id, and treats repeats as no-ops", async () => {
    const { m, row } = await held();
    const bad = await receiveMessage(
      deps(),
      message(m, row, {
        message_id: "external-3",
        correlation_id: "mission-other",
      }),
      { role: "agent" },
    );
    expect(bad.status).toBe(403);
    const again = await receiveMessage(
      deps(),
      message(m, row, {
        message_id: "external-3",
        correlation_id: "mission-other",
      }),
      { role: "agent" },
    );
    expect(again.body.duplicate).toBe(true);
  });

  it("an agent can't send an engine-only message type", async () => {
    const { m, row } = await held();
    const r = await receiveMessage(
      deps(),
      message(m, row, {
        message_id: "external-4",
        message_type: "approval_request",
      }),
      { role: "agent" },
    );
    expect(r.status).toBeGreaterThanOrEqual(400);
  });

  it("a risk escalation blocks the task for Khaneil", async () => {
    const { m, row } = await held();
    const r = await receiveMessage(
      deps(),
      message(m, row, {
        message_id: "external-5",
        message_type: "risk_escalation",
        status: "open",
        summary: "Source data may be licensed.",
      }),
      { role: "agent" },
    );
    expect(r.status).toBe(200);
    expect((await task(m.id, "market-research")).state).toBe("blocked");
    expect((await view(m.id)).state).toBe("BLOCKED");
  });
});

describe("owner routes", () => {
  const seams = () => ({
    db,
    roster: async () => ROSTER,
    stop: async () => stopReason,
    now: () => clock,
  });
  const post = (body: unknown) =>
    new Request("https://atlas.test/api/missions/x", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "cf-access-authenticated-user-email": OWNER },
    });
  it("creates a dry-run mission, lists it, and refuses unknown routes", async () => {
    const created = await forOwner(post(ATLAS001), {}, "missions", seams());
    expect(created.status).toBe(201);
    const { mission } = (await created.json()) as {
      mission: { id: string; state: string };
    };
    expect(mission.state).toBe("AWAITING_APPROVAL");
    const list = await forOwner(
      new Request("https://atlas.test/api/missions/overview"),
      {},
      "overview",
      seams(),
    );
    expect(
      ((await list.json()) as { missions: unknown[] }).missions,
    ).toHaveLength(1);
    const one = await forOwner(
      new Request(`https://atlas.test/api/missions/${mission.id}`),
      {},
      mission.id,
      seams(),
    );
    expect(
      ((await one.json()) as { events: unknown[] }).events.length,
    ).toBeGreaterThan(0);
    expect(
      (await forOwner(post({}), {}, `${mission.id}/start`, seams())).status,
    ).toBe(409);
    expect(
      (await forOwner(post({}), {}, `${mission.id}/launch`, seams())).status,
    ).toBe(404);
    expect(
      (
        await forOwner(
          post({ ...ATLAS001, mode: "live" }),
          {},
          "missions",
          seams(),
        )
      ).status,
    ).toBe(400);
  });
  it("says plainly when the migration hasn't been applied", async () => {
    await db.query("DROP TABLE atlas.missions CASCADE");
    const r = await forOwner(
      new Request("https://atlas.test/api/missions/overview"),
      {},
      "overview",
      seams(),
    );
    expect(r.status).toBe(503);
  });
});
