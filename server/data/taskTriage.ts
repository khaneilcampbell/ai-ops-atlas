// Task triage on the server: reads the open tasks in atlas.tasks, sorts them with the shared rules
// (src/tasks/triage.ts), and closes the one kind Khaneil allowed Atlas to close on its own
// (2026-12-15): a periodic task that a newer task of the same kind has replaced.
//
// Closing is narrow on purpose. Only a task that is still queued, that an agent or workflow filed,
// and that Khaneil never confirmed is closed. It is set to cancelled with a line in its description
// saying what replaced it, so setting the status back to queued undoes it. Nothing is deleted, no
// workflow is started, and no model is called.

import { triageCounts, triageTasks, type OpenTask, type Triage, type TriageLane } from "../../src/tasks/triage";
import type { Db } from "./db";

/** Who the rules write as, in updated_by. */
export const TRIAGE_ACTOR = "atlas-rules";
/** Open tasks read per pass. The queue holds tens of tasks; this is a ceiling, not a page size. */
export const MAX_OPEN_TASKS = 500;

export interface WaitingTask extends Triage {
  title: string;
  status: string;
  createdBy: string;
  createdAt: string;
}

export interface TaskTriage {
  tasks: WaitingTask[];
  counts: Record<TriageLane, number>;
}

interface Row {
  id: string;
  title: string;
  status: string;
  priority: string;
  source: string;
  created_by: string;
  dedupe_key: string | null;
  created_at: string | Date;
}

async function openTasks(db: Db): Promise<OpenTask[]> {
  const rows = await db.query<Row>(
    `SELECT id, title, status, priority, source, created_by, dedupe_key, created_at
       FROM atlas.tasks WHERE status IN ('queued', 'running', 'blocked', 'awaiting_approval')
      ORDER BY created_at LIMIT ${MAX_OPEN_TASKS}`,
  );
  return rows.map((r) => ({ id: r.id, title: r.title, status: r.status, priority: r.priority, source: r.source, createdBy: r.created_by, dedupeKey: r.dedupe_key, createdAt: new Date(r.created_at).toISOString() }));
}

/** Every open task with its lane, owner and reason. Reads only. */
export async function readTaskTriage(db: Db, nowMs: number = Date.now()): Promise<TaskTriage> {
  const open = await openTasks(db);
  const byId = new Map(open.map((t) => [t.id, t]));
  const rows = triageTasks(open, nowMs);
  return {
    tasks: rows.map((r) => {
      const t = byId.get(r.taskId)!;
      return { ...r, title: t.title, status: t.status, createdBy: t.createdBy, createdAt: t.createdAt };
    }),
    counts: triageCounts(rows),
  };
}

const closingNote = (title: string, day: string) => `Closed by Atlas on ${day}: replaced by "${title}". Set the status back to queued to reopen.`;

/**
 * Closes each queued periodic task that a newer one replaced. Returns the ids it closed.
 * Safe to call again: a closed task is no longer open, so the next pass finds nothing.
 */
export async function closeReplacedTasks(db: Db, nowMs: number = Date.now()): Promise<string[]> {
  const replaced = triageTasks(await openTasks(db), nowMs).filter((t) => t.lane === "superseded" && t.replacedBy);
  const day = new Date(nowMs).toISOString().slice(0, 10);
  const closed: string[] = [];
  for (const t of replaced) {
    // The WHERE repeats every condition, so a task Khaneil touched or an agent picked up in the
    // meantime is left alone, and the newer task must still be open.
    const done = await db.query<{ id: string }>(
      `UPDATE atlas.tasks SET status = 'cancelled', updated_by = $3,
              description = left(concat_ws(E'\\n\\n', NULLIF(description, ''), $4::text), 4000)
        WHERE id = $1 AND status = 'queued' AND origin = 'agent' AND owner_confirmed_at IS NULL
          AND EXISTS (SELECT 1 FROM atlas.tasks n WHERE n.id = $2 AND n.status IN ('queued', 'running', 'blocked', 'awaiting_approval'))
        RETURNING id`,
      [t.taskId, t.replacedBy!.id, TRIAGE_ACTOR, closingNote(t.replacedBy!.title, day)],
    );
    if (done.length) closed.push(done[0].id);
  }
  return closed;
}
