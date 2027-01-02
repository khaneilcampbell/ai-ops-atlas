import type { Db } from "../data/db";
import type { D1 } from "../live";
import { closeStaleReservations } from "../intelligence/gateway";
import { closeOrphanSteps, type Deps } from "../missions/engine";
import { GAP_LANES, type Playbook } from "../../src/executive/findingsLedger";

// Yusuf's record clean-ups (self-repair plan step 2; Khaneil picked "Draft PRs and record clean-ups",
// 2026-12-31 03:28Z). Each playbook fixes records only, never code, settings, keys, spend or goal owners,
// and only for a gap Yusuf's assessment reported that maps to one of the four named clean-ups. Each change leaves a written reason
// on the record it changed, so nothing is hidden, and nothing is deleted. The next assessment is the
// proof: a cleared finding is one it no longer reports (src/executive/findingsLedger.ts).

export const CLEANUP_ACTOR = "agent-operations-lead";
/** At most this many records move per playbook per run, so one bad rule can't sweep the database. */
export const CLEANUP_LIMIT = 50;

type Gh = (path: string) => Promise<{ status: number; body: unknown }>;
export interface CleanupDeps {
  db: Db;
  live?: D1;
  gh?: Gh;
  /** The mission engine, for steps of closed missions (it writes their timeline). */
  engine?: Deps;
}

export interface CleanupResult {
  playbook: Playbook;
  state: "done" | "nothing_to_do" | "skipped" | "failed";
  changed: number;
  detail: string;
}

type Row = Record<string, unknown>;
const arr = (v: unknown): Row[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === "object") as Row[]) : []);

/**
 * Stale incidents: an incident still open (detected or escalated) whose workflow has since passed on its branch,
 * on a later run of the same commit or a newer one. GitHub is read with the site's GET-only key. The incident
 * becomes resolved with the passing run in its decision, and the owner task Atlas opened for Khaneil is closed
 * with the same reason.
 */
export async function closeStaleIncidents(db: Db, gh: Gh, limit = CLEANUP_LIMIT): Promise<{ changed: number; detail: string }> {
  const open = await db.query<{ id: string; repo: string; workflow_name: string; workflow_path: string | null; branch: string; run_id: string | number; owner_task_id: string | null }>(
    `SELECT id, repo, workflow_name, workflow_path, branch, run_id, owner_task_id FROM atlas.eng_incidents
      WHERE status IN ('detected', 'escalated') AND source <> 'fixture' ORDER BY created_at LIMIT $1`,
    [limit],
  );
  if (!open.length) return { changed: 0, detail: "No open incidents." };
  const latest = new Map<string, Row | null>();
  const notes: string[] = [];
  let changed = 0;
  for (const inc of open) {
    const k = `${inc.repo}|${inc.branch}`;
    if (!latest.has(k)) {
      const r = await gh(`/repos/${inc.repo}/actions/runs?branch=${encodeURIComponent(inc.branch)}&status=completed&per_page=50`);
      latest.set(k, r.status === 200 ? ((r.body as Row) ?? null) : null);
      if (r.status !== 200) notes.push(`GitHub answered ${r.status} for ${inc.repo}`);
    }
    const runs = arr(latest.get(k)?.workflow_runs).filter((w) => (inc.workflow_path ? w.path === inc.workflow_path : w.name === inc.workflow_name));
    // Newest completed run of the same workflow, by run id (GitHub lists newest first).
    const last = runs.sort((a, b) => Number(b.id) - Number(a.id))[0];
    if (!last || Number(last.id) <= Number(inc.run_id) || last.conclusion !== "success") continue;
    const why = `Closed by Yusuf's clean-up: ${inc.workflow_name} passed on ${inc.branch} in run ${String(last.id)} (${String(last.head_sha ?? "").slice(0, 7)}), after the failure this incident recorded.`;
    const res = await db.query<{ id: string }>(
      "UPDATE atlas.eng_incidents SET status = 'resolved', resolved_at = now(), decision = left(coalesce(decision || ' | ', '') || $2, 1000) WHERE id = $1 AND status IN ('detected', 'escalated') RETURNING id",
      [inc.id, why],
    );
    if (!res.length) continue;
    changed += 1;
    if (inc.owner_task_id)
      await db.query(
        "UPDATE atlas.tasks SET status = 'cancelled', description = left(coalesce(description || E'\\n\\n', '') || $2, 4000), updated_by = $3 WHERE id = $1 AND status IN ('queued', 'blocked', 'awaiting_approval')",
        [inc.owner_task_id, why, CLEANUP_ACTOR],
      );
  }
  return { changed, detail: `${changed} of ${open.length} open incident(s) had passed since.${notes.length ? ` ${notes.join("; ")}.` : ""}` };
}

/**
 * The playbooks this run's gaps call for: only gaps in the cleanup lane, and only the four clean-ups Khaneil
 * named on the card. A gap's own `approval` is about fixing its cause (code, a setting) and stays with
 * Khaneil; the record clean-up it maps to is already approved, so it doesn't wait on that label. (Before
 * 2027-01-01 this also required approval "none", which no cleanup-lane gap has, so no clean-up ever ran.)
 */
export function playbooksFor(gaps: readonly { id: string; approval?: string }[]): Playbook[] {
  const out = new Set<Playbook>();
  for (const g of gaps) {
    const route = GAP_LANES[g.id];
    if (route?.lane === "cleanup" && route.playbook) out.add(route.playbook);
  }
  return [...out];
}

/** Runs each playbook once, each in its own try, so one failure never stops the others or the assessment. */
export async function runCleanups(deps: CleanupDeps, playbooks: readonly Playbook[], now = Date.now()): Promise<CleanupResult[]> {
  const out: CleanupResult[] = [];
  for (const p of playbooks) {
    try {
      if (p === "stuck-reservations") {
        if (!deps.live) {
          out.push({ playbook: p, state: "skipped", changed: 0, detail: "The model-call log isn't connected on this site." });
          continue;
        }
        const n = await closeStaleReservations(deps.live, now);
        out.push({ playbook: p, state: n ? "done" : "nothing_to_do", changed: n, detail: `${n} reservation(s) older than 30 minutes closed as failed, estimate kept as cost.` });
      } else if (p === "closed-mission-steps") {
        if (!deps.engine) {
          out.push({ playbook: p, state: "skipped", changed: 0, detail: "The mission engine isn't connected here." });
          continue;
        }
        const moved = await closeOrphanSteps(deps.engine, CLEANUP_ACTOR, CLEANUP_LIMIT);
        const codes = [...new Set(moved.map((m) => m.missionCode))];
        out.push({ playbook: p, state: moved.length ? "done" : "nothing_to_do", changed: moved.length, detail: moved.length ? `${moved.length} step(s) cancelled on ${codes.join(", ")}.` : "No open steps on finished missions." });
      } else if (p === "stale-incidents") {
        if (!deps.gh) {
          out.push({ playbook: p, state: "skipped", changed: 0, detail: "GitHub isn't connected on this site, so a pass can't be proven." });
          continue;
        }
        const r = await closeStaleIncidents(deps.db, deps.gh);
        out.push({ playbook: p, state: r.changed ? "done" : "nothing_to_do", ...r });
      } else {
        out.push({ playbook: p, state: "skipped", changed: 0, detail: "No rule finds these records yet." });
      }
    } catch (e) {
      out.push({ playbook: p, state: "failed", changed: 0, detail: String((e as Error)?.message ?? e).slice(0, 200) });
    }
  }
  return out;
}
