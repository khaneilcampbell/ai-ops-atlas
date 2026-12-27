// Andre's read-only Atlas tools (the agentic standard, Khaneil 2026-12-22: "I want my agents to run like my
// pipeline"). Andre picks which of these to read, one per step, sees the counts, and decides what to read
// next or when he has enough to answer. Each tool is a slice of the records the site already reads for the
// operations crew (api.ts opsRecords), cut to counts and states by opsAggregate, so nothing new is exposed.
//
// The site runs every tool itself. The worker only names the tools Andre picked; it never sends an
// observation, so it can't feed Andre data the site didn't read. On each step the site reads the records
// again and rebuilds every earlier observation from them.

import type { Db } from "../data/db";

export interface OpsTool { description: string; read: (records: Record<string, unknown>) => unknown }

/** Names are fixed here and in the crew_agent_step answer shape (geminiSchemas.ts); a test ties them. */
export const OPS_TOOLS: Readonly<Record<string, OpsTool>> = {
  site_health: { description: "The site's integration checks (database, n8n, mail, keys) by state only, plus workflow failure counts.", read: (r) => ({ health: r.health }) },
  database_health: { description: "Database health: tables, row freshness and ledger checks, by count and state.", read: (r) => ({ data: r.data }) },
  mission_board: { description: "Missions by state, and open mission tasks by state with how many of each.", read: (r) => ({ missions: r.missions, open_tasks: r.open_tasks }) },
  cloud_worker: { description: "The Oracle cloud worker: online or not, heartbeat age, memory and CPU, queued and claimed jobs.", read: (r) => ({ runtime: r.runtime }) },
  recent_failures: { description: "The last 7 days: failed mission tasks by kind of work, and cloud jobs by state.", read: (r) => ({ recent: r.recent }) },
};

export const OPS_TOOL_NAMES = Object.keys(OPS_TOOLS);

/** Andre's investigation: at most this many model calls, one retry included. */
export const OPS_MAX_STEPS = 5;

/** Fixed retry notes: the worker names a problem, the site supplies the words, so the worker can't write prompts. */
export const OPS_FEEDBACK: Readonly<Record<string, string>> = {
  no_tools: "Your last answer read no tool. Read at least one tool before you answer.",
  evidence: "Your last answer cited blocks you didn't read. Cite only the blocks of tools you read.",
  findings: "Your last answer had no usable findings. Give at least one finding with a severity and its evidence.",
  shape: "Your last answer didn't match the review shape. Answer again with overall, findings, unknowns and confidence.",
};

const word = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32) || "other";

/** The recent_failures tool's records: counts only, work kinds made into state words. */
export async function recentFailures(db: Db): Promise<unknown> {
  const [tasks, jobs] = await Promise.all([
    db.query<{ work: string; n: number }>("SELECT work, count(*)::int AS n FROM atlas.mission_tasks WHERE state = 'failed' AND updated_at > now() - interval '7 days' GROUP BY work").catch(() => null),
    db.query<{ state: string; n: number }>("SELECT state, count(*)::int AS n FROM atlas.runtime_jobs WHERE created_at > now() - interval '7 days' GROUP BY state").catch(() => null),
  ]);
  const byWork: Record<string, number> = {};
  for (const t of tasks ?? []) byWork[word(t.work)] = (byWork[word(t.work)] ?? 0) + t.n;
  const byState: Record<string, number> = {};
  for (const j of jobs ?? []) byState[word(j.state)] = j.n;
  return { failed_tasks_7d: tasks ? byWork : "unreadable", failed_tasks_7d_total: (tasks ?? []).reduce((a, t) => a + t.n, 0), cloud_jobs_7d: jobs ? byState : "unreadable" };
}

/** Checks the steps the worker says Andre took. Pure: tests call it directly. */
export function parseSteps(call: unknown, steps: unknown, feedback: unknown): { ok: true; steps: string[]; feedback: string[] } | { ok: false; message: string } {
  if (typeof call !== "number" || !Number.isInteger(call) || call < 1 || call > OPS_MAX_STEPS) return { ok: false, message: `ops_review is call 1 to ${OPS_MAX_STEPS}.` };
  const s = steps === undefined ? [] : steps;
  if (!Array.isArray(s) || s.some((x) => typeof x !== "string" || !(x in OPS_TOOLS))) return { ok: false, message: `steps is a list of tool names: ${OPS_TOOL_NAMES.join(", ")}.` };
  if (s.length > call - 1) return { ok: false, message: `Call ${call} can follow at most ${call - 1} tool step(s).` };
  const f = feedback === undefined ? [] : feedback;
  if (!Array.isArray(f) || f.length > 2 || f.some((x) => typeof x !== "string" || !(x in OPS_FEEDBACK))) return { ok: false, message: `feedback is up to two of ${Object.keys(OPS_FEEDBACK).join(", ")}.` };
  return { ok: true, steps: s as string[], feedback: f as string[] };
}

/** The instructions for one investigation step: the goal, the tools, how many steps are left. */
export function stepInstructions(call: number, steps: readonly string[], feedback: readonly string[]): string {
  const read = steps.map((t, i) => `C${i + 1} = ${t}`).join(", ");
  const last = call >= OPS_MAX_STEPS;
  return [
    "Act as Atlas's operations analyst investigating Atlas's operational health. Work step by step: each step, either read one tool or give your final review.",
    `Tools (read-only counts and states): ${OPS_TOOL_NAMES.map((n) => `${n}: ${OPS_TOOLS[n].description}`).join(" ")}`,
    read ? `You have read: ${read}. Their counts are the data blocks.` : "You have read nothing yet, so start with the tool most likely to show a problem.",
    `This is step ${call} of ${OPS_MAX_STEPS}.${last ? " It is your last: set action to final now." : " Read another tool when the counts so far raise a question they can't answer; reading the same tool again shows the same counts."}`,
    "For action final, give the review in final: at most eight findings (F1...) with severity, what the counts show, a concrete improvement and the ids of the blocks behind it, and what the counts can't show under unknowns. Never guess numbers that aren't in the blocks.",
    ...feedback.map((k) => OPS_FEEDBACK[k]),
  ].join("\n");
}
