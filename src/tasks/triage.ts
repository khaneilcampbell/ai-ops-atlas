// Task triage: who should pick up each open task in the Atlas database, by plain rules.
//
// Agents and n8n workflows file tasks into atlas.tasks, and the table records who created a task
// but not who should do it. Nothing read the queue, so handoffs between agents stopped there. This
// module names an owner and a next step for every open task. It only sorts: it starts nothing and
// changes no task. The one thing done with its answer on its own is closing a replaced periodic task
// (server/data/taskTriage.ts, Khaneil's choice on 2026-12-15). No model call.

import { PLAY_INDEX } from "../missions/playIndex.data";

export interface OpenTask {
  id: string;
  title: string;
  status: string;
  priority: string;
  source: string;
  createdBy: string;
  dedupeKey: string | null;
  createdAt: string;
}

/** Where a task goes. Order here is the order they are shown. */
export const TRIAGE_LANES = ["needs_owner", "agent", "superseded", "aging", "unowned"] as const;
export type TriageLane = (typeof TRIAGE_LANES)[number];

export const LANE_LABEL: Record<TriageLane, string> = {
  needs_owner: "Needs Khaneil",
  agent: "With an agent",
  superseded: "Replaced by a newer task",
  aging: "May be out of date",
  unowned: "No owner yet",
};

export const OWNER = "khaneil";
/** An open task nobody was named for is flagged after this many days. */
export const AGING_DAYS = 14;

export interface Triage {
  taskId: string;
  lane: TriageLane;
  /** An agent id from the catalog, "khaneil", or null when no rule names anyone. */
  owner: string | null;
  /** The play a handoff asks for, "agent/play". */
  play: string | null;
  /** Catalog automations that run that play. Empty means the play has nothing to run it yet. */
  automations: readonly string[];
  /** One plain sentence: why it is in this lane and what happens next. */
  reason: string;
  /** Superseded only: the newer task that covers the same thing. */
  replacedBy?: { id: string; title: string };
}

const HANDOFF = /^handoff:([a-z0-9-]+)\.([a-z0-9-]+)$/;

/** agent/play -> the catalog automations that run it, from the generated play index. */
const AUTOMATIONS_BY_PLAY: ReadonlyMap<string, readonly string[]> = (() => {
  const out = new Map<string, string[]>();
  for (const [catalogId, a] of Object.entries(PLAY_INDEX)) {
    const key = `${a.agentId}/${a.play}`;
    out.set(key, [...(out.get(key) ?? []), catalogId].sort());
  }
  return out;
})();

export const automationsFor = (agentId: string, play: string): readonly string[] => AUTOMATIONS_BY_PLAY.get(`${agentId}/${play}`) ?? [];

/** Tasks that repeat with a period in the title ("… (2026-W50)") belong to one family. */
const familyOf = (t: OpenTask): string | null => {
  const m = /^(.*?)[:,(].*\((\d{4}-W\d{2}|\d{4}-\d{2}-\d{2})\)\s*$/.exec(t.title);
  return m ? `${t.createdBy}|${m[1].trim().toLowerCase()}` : null;
};

const asksOwner = (t: OpenTask) => /^needs khaneil\b/i.test(t.title) || /^decide on\b/i.test(t.title);

const daysOld = (t: OpenTask, nowMs: number) => Math.floor((nowMs - Date.parse(t.createdAt)) / 86_400_000);

/** Sorts every open task into one lane. Tasks that are finished or cancelled are left out. */
export function triageTasks(tasks: readonly OpenTask[], nowMs: number): Triage[] {
  const open = tasks.filter((t) => !["completed", "cancelled", "failed"].includes(t.status));
  const newest = new Map<string, OpenTask>();
  for (const t of open) {
    const f = familyOf(t);
    if (f && (!newest.has(f) || Date.parse(t.createdAt) > Date.parse(newest.get(f)!.createdAt))) newest.set(f, t);
  }
  const out = open.map((t): Triage => {
    const base = { taskId: t.id, play: null, automations: [] as readonly string[] };
    if (asksOwner(t)) return { ...base, lane: "needs_owner", owner: OWNER, reason: "The task asks for Khaneil's decision by name." };
    const h = HANDOFF.exec(t.dedupeKey ?? "");
    if (h) {
      const [, agentId, play] = h;
      const automations = automationsFor(agentId, play);
      return {
        taskId: t.id,
        lane: "agent",
        owner: agentId,
        play: `${agentId}/${play}`,
        automations,
        reason: automations.length
          ? `Handed over by ${t.createdBy}. ${agentId} runs this play through ${automations.join(", ")}; nothing starts it from the queue yet.`
          : `Handed over by ${t.createdBy}. ${agentId} owns this play, but no automation runs it yet, so it waits for a person.`,
      };
    }
    const f = familyOf(t);
    const latest = f ? newest.get(f) : undefined;
    if (latest && latest.id !== t.id) return { ...base, lane: "superseded", owner: null, reason: `A newer task from ${t.createdBy} covers the same thing ("${latest.title}").`, replacedBy: { id: latest.id, title: latest.title } };
    const age = daysOld(t, nowMs);
    if (age >= AGING_DAYS) return { ...base, lane: "aging", owner: null, reason: `Open for ${age} days with no owner. Check whether it still matters.` };
    return { ...base, lane: "unowned", owner: null, reason: `Filed by ${t.createdBy}. No rule names who should do it.` };
  });
  const rank = (x: Triage) => TRIAGE_LANES.indexOf(x.lane);
  return out.sort((a, b) => rank(a) - rank(b));
}

export function triageCounts(rows: readonly Triage[]): Record<TriageLane, number> {
  const out = Object.fromEntries(TRIAGE_LANES.map((l) => [l, 0])) as Record<TriageLane, number>;
  for (const r of rows) out[r.lane] += 1;
  return out;
}
